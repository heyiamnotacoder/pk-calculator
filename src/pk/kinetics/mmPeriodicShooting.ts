import {
  horizonMaxStep,
  MmScheduleIntegrator,
  runSchedule,
  type MmEngineConfig,
  type MmScheduleBreakpoint,
} from './mmRegimenEngine';

/**
 * Steady-State Interval periodic shooting for 1-Compartment Michaelis–Menten (ADR-0006).
 *
 * A periodic steady state exists only while the elimination capacity exceeds the mean input rate,
 * v_m > S / tau (V_max > F·D / tau). The pre-dose gut amount is periodic in closed form,
 * G(0⁻) = S q / (1 - q) with q = exp(-k_a tau), so the shooting unknown is the scalar trough
 * C(0⁻) = C(tau⁻), found by damped Newton on F(c) = Φ(c) - c with Φ'(c) = z(tau) from the
 * variational equation.
 */

/** Relative periodic tolerance |C(tau) - C(0)| / max(C(0), eps) a solution must meet. */
export const MM_PERIODIC_TOLERANCE = 1e-7;
/** Newton keeps iterating towards this tighter target while it still makes progress. */
const MM_PERIODIC_NEWTON_TARGET = 1e-11;
const MM_PERIODIC_MAX_ITERATIONS = 60;
const MM_PERIODIC_MAX_HALVINGS = 30;
/**
 * Numerical margin on the non-saturation constraint: a candidate is saturated unless
 * v_m tau / S >= 1 + margin.
 */
export const MM_SATURATION_MARGIN = 1e-3;

/** S / (v_m tau) = F·D / (tau·V_max): the fraction of elimination capacity the regimen uses. */
export function mmSteadyStateSaturationRatio(scale: number, vm: number, tau: number): number {
  return scale / (vm * tau);
}

/** True when no periodic steady state exists within the numerical margin (V_max ≤ F·D/tau). */
export function isMmSteadyStateSaturated(scale: number, vm: number, tau: number): boolean {
  return !(mmSteadyStateSaturationRatio(scale, vm, tau) < 1 / (1 + MM_SATURATION_MARGIN));
}

export interface PeriodicGutTrough {
  readonly value: number;
  readonly dScale: number;
  readonly dKa: number;
}

/** Closed-form periodic pre-dose gut level G(0⁻) = S q / (1 - q) and its S and k_a derivatives. */
export function periodicGutTrough(scale: number, ka: number, tau: number): PeriodicGutTrough {
  if (!(ka > 0)) {
    return { value: 0, dScale: 0, dKa: 0 };
  }
  const q = Math.exp(-ka * tau);
  const oneMinusQ = -Math.expm1(-ka * tau);
  const ratio = q / oneMinusQ;
  return {
    value: scale * ratio,
    dScale: ratio,
    dKa: (-scale * tau * q) / (oneMinusQ * oneMinusQ),
  };
}

export type MmPeriodicSolution =
  | {
      readonly status: 'periodic';
      readonly troughConcentration: number;
      readonly troughGut: number;
      readonly iterations: number;
      readonly relativeResidual: number;
    }
  | { readonly status: 'saturated'; readonly saturationRatio: number }
  | {
      readonly status: 'non-convergent';
      readonly iterations: number;
      readonly relativeResidual: number;
    };

/** One period map c ↦ (C(tau⁻), z(tau)) from the pre-dose state (G(0⁻), c). */
function periodMap(
  config: MmEngineConfig,
  breakpoints: readonly MmScheduleBreakpoint[],
  tau: number,
  gutTrough: number,
  c: number,
): { readonly end: number; readonly slope: number } {
  const integrator = new MmScheduleIntegrator(
    config,
    [gutTrough, c, 1],
    0,
    horizonMaxStep(tau),
    breakpoints.length,
  );
  runSchedule({ integrator, breakpoints, times: [], onSample: () => {}, endTime: tau });
  const state = integrator.currentState;
  return { end: state[1]!, slope: state[integrator.engineLayout.z]! };
}

export function solveMmPeriodicSteadyState(args: {
  readonly scale: number;
  readonly vm: number;
  readonly km: number;
  readonly ka: number;
  readonly impulseTarget: MmEngineConfig['impulseTarget'];
  readonly breakpoints: readonly MmScheduleBreakpoint[];
  readonly tau: number;
}): MmPeriodicSolution {
  const { scale, vm, km, ka, impulseTarget, breakpoints, tau } = args;
  if (isMmSteadyStateSaturated(scale, vm, tau)) {
    return { status: 'saturated', saturationRatio: mmSteadyStateSaturationRatio(scale, vm, tau) };
  }
  const config: MmEngineConfig = {
    scale,
    vm,
    km,
    ka,
    impulseTarget,
    withSensitivities: false,
    withKa: false,
    trackInitialSensitivity: true,
  };
  const gutTrough = periodicGutTrough(scale, ka, tau).value;
  const eps = 1e-12 * Math.max(scale, km);
  const relResidual = (c: number, residual: number) => Math.abs(residual) / Math.max(c, eps);

  let c = 0;
  let map = periodMap(config, breakpoints, tau, gutTrough, c);
  let residual = map.end - c;
  let iterations = 0;
  while (iterations < MM_PERIODIC_MAX_ITERATIONS) {
    if (!Number.isFinite(residual) || !Number.isFinite(map.slope)) {
      return { status: 'non-convergent', iterations, relativeResidual: Number.POSITIVE_INFINITY };
    }
    if (relResidual(c, residual) < MM_PERIODIC_NEWTON_TARGET) {
      break;
    }
    const denominator = 1 - map.slope;
    if (!(denominator > 0)) {
      return { status: 'non-convergent', iterations, relativeResidual: relResidual(c, residual) };
    }
    iterations += 1;
    let step = residual / denominator;
    let accepted = false;
    for (let halving = 0; halving <= MM_PERIODIC_MAX_HALVINGS; halving += 1) {
      const next = Math.max(0, c + step);
      const nextMap = periodMap(config, breakpoints, tau, gutTrough, next);
      const nextResidual = nextMap.end - next;
      if (Number.isFinite(nextResidual) && Math.abs(nextResidual) < Math.abs(residual)) {
        c = next;
        map = nextMap;
        residual = nextResidual;
        accepted = true;
        break;
      }
      step *= 0.5;
    }
    if (!accepted) {
      break;
    }
  }

  const relativeResidual = relResidual(c, residual);
  if (!(relativeResidual < MM_PERIODIC_TOLERANCE)) {
    return { status: 'non-convergent', iterations, relativeResidual };
  }
  return {
    status: 'periodic',
    troughConcentration: c,
    troughGut: gutTrough,
    iterations,
    relativeResidual,
  };
}

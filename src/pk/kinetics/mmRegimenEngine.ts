import {
  controlledStepSize,
  MAX_TOTAL_RK4_STEPS,
  mmEliminationPartials,
  mmEliminationRate,
  rk4StepVector,
  ZERO_CONC_FLOOR_FACTOR,
} from '../fitting/rk4Solver';
import { isStrictlyAfterDose } from '../profile/dosingHistory';

/**
 * Piecewise RK4 engine for 1-Compartment Michaelis–Menten under any dosing schedule (ADR-0006).
 *
 * State: gut A_g/V_d (G, zero for IV routes) and plasma C, optionally followed by the forward
 * sensitivities dG/dθ and dC/dθ for θ = [S, v_m, K_m(, k_a)] (S = reference dose / V_d), and by
 * z = dC/dC(t_0), the initial-condition sensitivity periodic shooting needs.
 *
 *   dG/dt = -k_a G
 *   dC/dt =  k_a G + r(t) S - v_m C / (K_m + C)
 *
 * Doses enter as Schedule Breakpoints: an instantaneous addition (a multiple of S, into C for an
 * IV Bolus or into G for an Extravascular dose) and the zero-order infusion rate r (multiple of S
 * per hour) that holds until the next breakpoint.
 */
export interface MmScheduleBreakpoint {
  readonly time: number;
  readonly impulse: number;
  readonly rateAfter: number;
}

export type MmImpulseTarget = 'plasma' | 'gut';

export interface MmEngineConfig {
  readonly scale: number;
  readonly vm: number;
  readonly km: number;
  /** 0 for IV routes. */
  readonly ka: number;
  readonly impulseTarget: MmImpulseTarget;
  /** Track dG/dθ, dC/dθ for θ = [S, v_m, K_m] (+ k_a when `withKa`). */
  readonly withSensitivities: boolean;
  readonly withKa: boolean;
  /** Track z = dC/dC(t_0). */
  readonly trackInitialSensitivity: boolean;
}

export interface MmEngineLayout {
  readonly paramCount: number;
  readonly dim: number;
  readonly dG: (i: number) => number;
  readonly dC: (i: number) => number;
  readonly z: number;
}

/**
 * A gut amount below this fraction of the plasma level is dropped: its remaining contribution to
 * C is below 1e-12 relative, far inside the ADR-0006 proof tolerance.
 */
const GUT_DEPLETION_FRACTION = 1e-12;

/** Per-step relative error budget for the absorption input (RK4 error ≈ (h k_a)^4 / 2880 · k_a G h / C). */
const GUT_STEP_ERROR_BUDGET = 1e-10;
/** RK4 stays stable on dG/dt = -k_a G for h·k_a < 2.78; stay safely inside. */
const MAX_GUT_STEP_KA = 2.5;
const MIN_GUT_STEP_KA = 0.05;

/**
 * Step bound from the absorption input: h·k_a = 0.05 while the gut dominates, widening (up to the
 * RK4 stability limit) as G becomes negligible next to C, so a nearly empty gut stops dictating
 * the step size between doses.
 */
function gutStepLimit(g: number, c: number, ka: number, zeroFloor: number): number {
  if (!(g > 0) || !(ka > 0)) return Number.POSITIVE_INFINITY;
  const ratio = c > zeroFloor ? (2880 * GUT_STEP_ERROR_BUDGET * c) / g : 0;
  const hKa = Math.min(MAX_GUT_STEP_KA, Math.max(MIN_GUT_STEP_KA, ratio ** 0.2));
  return hKa / ka;
}

export const SENS_SCALE = 0;
export const SENS_VM = 1;
export const SENS_KM = 2;
export const SENS_KA = 3;

export function buildEngineLayout(config: MmEngineConfig): MmEngineLayout {
  const paramCount = config.withSensitivities ? (config.withKa ? 4 : 3) : 0;
  const z = 2 + 2 * paramCount;
  return {
    paramCount,
    dim: z + (config.trackInitialSensitivity ? 1 : 0),
    dG: (i) => 2 + i,
    dC: (i) => 2 + paramCount + i,
    z,
  };
}

export interface MmRecordSample {
  readonly state: readonly number[];
  /** dC/dt from the left (pre-breakpoint), for the time-shift (t_lag) sensitivity. */
  readonly dCdt: number;
}

function buildRhs(config: MmEngineConfig, layout: MmEngineLayout, rate: number) {
  const { scale, vm, km, ka } = config;
  const { paramCount, dG, dC, z } = layout;
  return (y: readonly number[]): readonly number[] => {
    const g = y[0]!;
    const c = y[1]!;
    const out = new Array<number>(layout.dim);
    out[0] = -ka * g;
    out[1] = ka * g + rate * scale - mmEliminationRate(c, vm, km);
    if (paramCount > 0 || config.trackInitialSensitivity) {
      const { dFdC, dFdVm, dFdKm } = mmEliminationPartials(c, vm, km);
      for (let i = 0; i < paramCount; i += 1) {
        const sg = y[dG(i)]!;
        const kaTerm = i === SENS_KA ? g : 0;
        out[dG(i)] = -ka * sg - kaTerm;
        out[dC(i)] =
          ka * sg +
          kaTerm +
          (i === SENS_SCALE ? rate : 0) +
          dFdC * y[dC(i)]! +
          (i === SENS_VM ? dFdVm : 0) +
          (i === SENS_KM ? dFdKm : 0);
      }
      if (config.trackInitialSensitivity) {
        out[z] = dFdC * y[z]!;
      }
    }
    return out;
  };
}

/** Mutable integration cursor shared by the history and steady-state drivers. */
export class MmScheduleIntegrator {
  private readonly layout: MmEngineLayout;
  private readonly zeroFloor: number;
  private readonly stepBudget: number;
  private steps = 0;
  private rate = 0;
  private time: number;
  private state: number[];

  constructor(
    private readonly config: MmEngineConfig,
    initialState: readonly number[],
    startTime: number,
    private readonly maxStep: number,
    breakpointCount: number,
  ) {
    this.layout = buildEngineLayout(config);
    this.state = [...initialState];
    this.time = startTime;
    this.zeroFloor = ZERO_CONC_FLOOR_FACTOR * Math.max(config.scale, config.km, 1);
    this.stepBudget = MAX_TOTAL_RK4_STEPS + 2_000 * breakpointCount;
  }

  get currentTime(): number {
    return this.time;
  }

  get currentState(): readonly number[] {
    return this.state;
  }

  get engineLayout(): MmEngineLayout {
    return this.layout;
  }

  /** Apply a breakpoint at the current time: add its impulse, switch to its infusion rate. */
  applyBreakpoint(bp: MmScheduleBreakpoint): void {
    if (bp.impulse !== 0) {
      const target = this.config.impulseTarget === 'gut' ? 0 : 1;
      this.state[target] = this.state[target]! + bp.impulse * this.config.scale;
      if (this.layout.paramCount > 0) {
        const sensIndex =
          this.config.impulseTarget === 'gut'
            ? this.layout.dG(SENS_SCALE)
            : this.layout.dC(SENS_SCALE);
        this.state[sensIndex] = this.state[sensIndex]! + bp.impulse;
      }
    }
    this.rate = bp.rateAfter;
  }

  /** Integrate with the current infusion rate up to `tEnd`. */
  advanceTo(tEnd: number): void {
    if (!(tEnd > this.time)) {
      return;
    }
    const { vm, km, ka } = this.config;
    const rhs = buildRhs(this.config, this.layout, this.rate);
    const segMax = Math.min(this.maxStep, Math.max((tEnd - this.time) / 4, 1e-9));
    let t = this.time;
    let y = this.state;
    while (t < tEnd - 1e-15) {
      if (!Number.isFinite(y[0]!) || !Number.isFinite(y[1]!)) {
        y = y.map(() => Number.NaN);
        break;
      }
      if (y[0]! > 0 && y[0]! <= GUT_DEPLETION_FRACTION * Math.max(y[1]!, this.zeroFloor)) {
        y = this.depleteGut(y);
      }
      if (this.rate === 0 && y[0]! <= this.zeroFloor && y[1]! <= this.zeroFloor) {
        y = y.map(() => 0);
        break;
      }
      if (this.steps >= this.stepBudget) {
        // Never take a giant unstable step: signal non-finite so the optimizer rejects it.
        y = y.map(() => Number.NaN);
        break;
      }
      const h = Math.min(
        controlledStepSize(tEnd - t, segMax, y[1]!, vm, km, 0),
        gutStepLimit(y[0]!, y[1]!, ka, this.zeroFloor),
      );
      y = rk4StepVector(y, h, rhs, 2);
      t += h;
      this.steps += 1;
    }
    this.state = y;
    this.time = tEnd;
  }

  /** Drop a negligible gut remainder (and its sensitivities) so steps stop being k_a-limited. */
  private depleteGut(y: readonly number[]): number[] {
    const next = [...y];
    next[0] = 0;
    for (let i = 0; i < this.layout.paramCount; i += 1) {
      next[this.layout.dG(i)] = 0;
    }
    return next;
  }

  sample(): MmRecordSample {
    const g = this.state[0]!;
    const c = this.state[1]!;
    const dCdt =
      this.config.ka * g + this.rate * this.config.scale - mmEliminationRate(c, this.config.vm, this.config.km);
    return { state: [...this.state], dCdt };
  }
}

/**
 * Drive the integrator through sorted breakpoints and observation times. A breakpoint is applied
 * only once an observation lies strictly after it, so an Observation at a dose timestamp is the
 * pre-dose trough C(t_dose⁻). When `endTime` is given, remaining breakpoints strictly before it
 * are applied and the state is advanced to it.
 */
export function runSchedule(args: {
  readonly integrator: MmScheduleIntegrator;
  readonly breakpoints: readonly MmScheduleBreakpoint[];
  readonly times: readonly number[];
  readonly onSample: (index: number, sample: MmRecordSample) => void;
  readonly endTime?: number;
}): void {
  const { integrator, breakpoints, times, onSample, endTime } = args;
  const order = times.map((_, i) => i).sort((a, b) => times[a]! - times[b]!);
  let b = 0;
  const applyUntil = (time: number) => {
    while (b < breakpoints.length && isStrictlyAfterDose(time, breakpoints[b]!.time)) {
      integrator.advanceTo(breakpoints[b]!.time);
      integrator.applyBreakpoint(breakpoints[b]!);
      b += 1;
    }
  };
  for (const index of order) {
    const time = times[index]!;
    applyUntil(time);
    integrator.advanceTo(time);
    onSample(index, integrator.sample());
  }
  if (endTime !== undefined) {
    applyUntil(endTime);
    integrator.advanceTo(endTime);
  }
}

/** A step bound fine enough to resolve the horizon (as in the single-dose solvers). */
export function horizonMaxStep(horizon: number): number {
  return Math.max(horizon / 64, 1e-6);
}

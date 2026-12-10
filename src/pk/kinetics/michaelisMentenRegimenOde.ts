import { type MmSensitivityResult } from '../fitting/rk4Solver';
import { areTimesEqual } from '../profile/dosingHistory';
import { type AdministrationRoute } from '../core/types';
import { type LinearDosingRegimen, type RegimenDose } from './dosingRegimen';
import {
  solveMichaelisMentenExtravascular,
  solveMichaelisMentenExtravascularWithSensitivities,
} from './michaelisMentenExtravascularOde';
import {
  solveMichaelisMentenIvBolus,
  solveMichaelisMentenIvBolusWithSensitivities,
  solveMichaelisMentenIvInfusion,
  solveMichaelisMentenIvInfusionWithSensitivities,
} from './michaelisMentenIvOde';
import {
  periodicGutTrough,
  solveMmPeriodicSteadyState,
  type MmPeriodicSolution,
} from './mmPeriodicShooting';
import {
  buildEngineLayout,
  horizonMaxStep,
  MmScheduleIntegrator,
  runSchedule,
  SENS_KA,
  SENS_SCALE,
  type MmEngineConfig,
  type MmRecordSample,
  type MmScheduleBreakpoint,
} from './mmRegimenEngine';

/**
 * A 1-Compartment Michaelis–Menten model under a dosing regimen (ADR-0006). `scale` is the
 * reference dose over V_d (C_0 for an IV Bolus, S_0 = (F·)D/V_d otherwise): Dose 1 for a Dosing
 * History (later doses scale by D_j / D_1), the maintenance dose D for a Steady-State Interval.
 * Sensitivities are ordered [S, v_m, K_m(, k_a)(, t_lag)].
 */
export interface MmRegimenModel {
  readonly route: AdministrationRoute;
  readonly scale: number;
  readonly vm: number;
  readonly km: number;
  /** Extravascular only. */
  readonly ka?: number;
  /** Extravascular only; when defined a t_lag sensitivity column is returned. */
  readonly tLag?: number;
  /** IV Infusion only: T_inf for doses that record none. */
  readonly infusionDuration?: number;
  readonly regimen: LinearDosingRegimen;
}

function isValidModel(model: MmRegimenModel): boolean {
  const { route, scale, vm, km, ka, tLag, infusionDuration } = model;
  if (!(scale > 0) || !(vm > 0) || !(km > 0)) return false;
  if (route === 'extravascular') {
    return ka !== undefined && ka > 0 && (tLag === undefined || (Number.isFinite(tLag) && tLag >= 0));
  }
  if (route === 'iv-infusion') return infusionDuration !== undefined && infusionDuration > 0;
  return true;
}

function sensitivityWidth(model: MmRegimenModel): number {
  return (model.route === 'extravascular' ? 4 : 3) + (model.tLag !== undefined ? 1 : 0);
}

/** Merge breakpoints that share a timestamp (impulses add; the later rate wins). */
function mergeBreakpoints(sorted: readonly MmScheduleBreakpoint[]): MmScheduleBreakpoint[] {
  const merged: MmScheduleBreakpoint[] = [];
  for (const bp of sorted) {
    const last = merged[merged.length - 1];
    if (last && areTimesEqual(last.time, bp.time)) {
      merged[merged.length - 1] = {
        time: last.time,
        impulse: last.impulse + bp.impulse,
        rateAfter: bp.rateAfter,
      };
    } else {
      merged.push(bp);
    }
  }
  return merged;
}

/** Schedule Breakpoints of a Dosing History: bolus/gut impulses, or summed infusion rates. */
export function buildHistoryBreakpoints(
  route: AdministrationRoute,
  doses: readonly RegimenDose[],
  modelInfusionDuration: number | undefined,
): MmScheduleBreakpoint[] {
  const sortedDoses = [...doses].sort((a, b) => a.time - b.time);
  if (route !== 'iv-infusion') {
    return mergeBreakpoints(
      sortedDoses.map((dose) => ({ time: dose.time, impulse: dose.scale, rateAfter: 0 })),
    );
  }
  const edges = sortedDoses.flatMap((dose) => {
    const tInf = dose.infusionDuration ?? modelInfusionDuration ?? 0;
    if (!(tInf > 0)) return [];
    const rate = dose.scale / tInf;
    return [
      { time: dose.time, delta: rate },
      { time: dose.time + tInf, delta: -rate },
    ];
  });
  edges.sort((a, b) => a.time - b.time);
  let running = 0;
  const breakpoints: MmScheduleBreakpoint[] = [];
  for (const edge of edges) {
    running += edge.delta;
    const rateAfter = running > 1e-12 * Math.abs(edge.delta) ? running : 0;
    breakpoints.push({ time: edge.time, impulse: 0, rateAfter });
  }
  return mergeBreakpoints(breakpoints);
}

/**
 * Schedule Breakpoints of one Steady-State Interval [0, tau]: the dose at t = 0 and, for an IV
 * Infusion, the periodic rate (S/T_inf)·(n_full + 1[t < T_inf - n_full·tau]) that also covers
 * infusions longer than tau.
 */
export function buildSteadyStateBreakpoints(
  route: AdministrationRoute,
  tau: number,
  infusionDuration: number | undefined,
): MmScheduleBreakpoint[] {
  if (route !== 'iv-infusion') {
    return [{ time: 0, impulse: 1, rateAfter: 0 }];
  }
  const tInf = infusionDuration ?? 0;
  const nFull = Math.floor(tInf / tau + 1e-12);
  const rawRemainder = tInf - nFull * tau;
  const remainder = rawRemainder > 1e-12 * tau ? rawRemainder : 0;
  const breakpoints: MmScheduleBreakpoint[] = [
    { time: 0, impulse: 0, rateAfter: (nFull + (remainder > 0 ? 1 : 0)) / tInf },
  ];
  if (remainder > 0 && remainder < tau) {
    breakpoints.push({ time: remainder, impulse: 0, rateAfter: nFull / tInf });
  }
  return breakpoints;
}

/** Map an Observation time to its position in the periodic orbit, (0, tau]; t ≡ 0 is the trough. */
export function wrapSteadyStateTime(time: number, tLag: number, tau: number): number {
  const shifted = time - tLag;
  const wrapped = shifted - tau * Math.floor(shifted / tau);
  return areTimesEqual(wrapped, 0) || areTimesEqual(wrapped, tau) || wrapped <= 0 ? tau : wrapped;
}

function buildEngineConfig(model: MmRegimenModel, withSensitivities: boolean): MmEngineConfig {
  const isEv = model.route === 'extravascular';
  return {
    scale: model.scale,
    vm: model.vm,
    km: model.km,
    ka: isEv ? model.ka! : 0,
    impulseTarget: isEv ? 'gut' : 'plasma',
    withSensitivities,
    withKa: isEv,
    trackInitialSensitivity: false,
  };
}

function sampleRow(
  model: MmRegimenModel,
  sample: MmRecordSample,
  layout: ReturnType<typeof buildEngineLayout>,
  combine?: (i: number) => number,
): number[] {
  const row: number[] = [];
  for (let i = 0; i < layout.paramCount; i += 1) {
    row.push(sample.state[layout.dC(i)]! + (combine ? combine(i) * sample.state[layout.z]! : 0));
  }
  if (model.tLag !== undefined) {
    row.push(-sample.dCdt);
  }
  return row;
}

function solveHistory(
  model: MmRegimenModel,
  doses: readonly RegimenDose[],
  times: readonly number[],
  withSensitivities: boolean,
): MmSensitivityResult {
  const config = buildEngineConfig(model, withSensitivities);
  const layout = buildEngineLayout(config);
  const breakpoints = buildHistoryBreakpoints(model.route, doses, model.infusionDuration);
  const shifted = times.map((t) => t - (model.tLag ?? 0));
  const start = Math.min(breakpoints[0]?.time ?? 0, ...shifted);
  const horizon = Math.max(...shifted, start) - start;
  const integrator = new MmScheduleIntegrator(
    config,
    new Array<number>(layout.dim).fill(0),
    start,
    horizonMaxStep(horizon),
    breakpoints.length,
  );
  const concentrations = new Array<number>(times.length).fill(0);
  const sensitivities: number[][] = times.map(() => []);
  runSchedule({
    integrator,
    breakpoints,
    times: shifted,
    onSample: (index, sample) => {
      concentrations[index] = sample.state[1]!;
      if (withSensitivities) sensitivities[index] = sampleRow(model, sample, layout);
    },
  });
  return { concentrations, sensitivities };
}

/** Periodic steady state of a Steady-State Interval model (saturation-guarded Newton shooting). */
export function solveMichaelisMentenPeriodicState(model: MmRegimenModel): MmPeriodicSolution | null {
  if (model.regimen.kind !== 'steady-state' || !isValidModel(model)) return null;
  const config = buildEngineConfig(model, false);
  return solveMmPeriodicSteadyState({
    scale: model.scale,
    vm: model.vm,
    km: model.km,
    ka: config.ka,
    impulseTarget: config.impulseTarget,
    breakpoints: buildSteadyStateBreakpoints(model.route, model.regimen.tau, model.infusionDuration),
    tau: model.regimen.tau,
  });
}

function solveSteadyState(
  model: MmRegimenModel,
  tau: number,
  times: readonly number[],
  withSensitivities: boolean,
): MmSensitivityResult {
  const width = sensitivityWidth(model);
  const solution = solveMichaelisMentenPeriodicState(model);
  if (solution?.status !== 'periodic') {
    return {
      concentrations: times.map(() => Number.NaN),
      sensitivities: times.map(() => new Array<number>(width).fill(Number.NaN)),
    };
  }
  const config: MmEngineConfig = {
    ...buildEngineConfig(model, withSensitivities),
    trackInitialSensitivity: withSensitivities,
  };
  const layout = buildEngineLayout(config);
  const initial = new Array<number>(layout.dim).fill(0);
  initial[0] = solution.troughGut;
  initial[1] = solution.troughConcentration;
  if (withSensitivities) {
    initial[layout.z] = 1;
    if (model.route === 'extravascular') {
      const gut = periodicGutTrough(model.scale, model.ka!, tau);
      initial[layout.dG(SENS_SCALE)] = gut.dScale;
      initial[layout.dG(SENS_KA)] = gut.dKa;
    }
  }
  const breakpoints = buildSteadyStateBreakpoints(model.route, tau, model.infusionDuration);
  const integrator = new MmScheduleIntegrator(config, initial, 0, horizonMaxStep(tau), breakpoints.length);
  const wrapped = times.map((t) => wrapSteadyStateTime(t, model.tLag ?? 0, tau));
  const samples: MmRecordSample[] = new Array<MmRecordSample>(times.length);
  runSchedule({
    integrator,
    breakpoints,
    times: wrapped,
    onSample: (index, sample) => {
      samples[index] = sample;
    },
    endTime: tau,
  });
  const concentrations = samples.map((s) => s.state[1]!);
  if (!withSensitivities) {
    return { concentrations, sensitivities: times.map(() => []) };
  }
  // Implicit periodic condition c* = Φ(c*, θ): dc*/dθ = (∂Φ/∂θ) / (1 - ∂Φ/∂c).
  const end = integrator.currentState;
  const troughSlope = 1 - end[layout.z]!;
  const dTroughDTheta = (i: number) => end[layout.dC(i)]! / troughSlope;
  return {
    concentrations,
    sensitivities: samples.map((sample) => sampleRow(model, sample, layout, dTroughDTheta)),
  };
}

function solveSingleDose(
  model: MmRegimenModel,
  times: readonly number[],
  withSensitivities: boolean,
): MmSensitivityResult {
  const { scale, vm, km } = model;
  switch (model.route) {
    case 'iv-bolus':
      return withSensitivities
        ? solveMichaelisMentenIvBolusWithSensitivities({ c0: scale, vm, km }, times)
        : { concentrations: solveMichaelisMentenIvBolus({ c0: scale, vm, km }, times), sensitivities: [] };
    case 'iv-infusion': {
      const params = { doseOverVd: scale, vm, km, infusionDuration: model.infusionDuration ?? 0 };
      return withSensitivities
        ? solveMichaelisMentenIvInfusionWithSensitivities(params, times)
        : { concentrations: solveMichaelisMentenIvInfusion(params, times), sensitivities: [] };
    }
    case 'extravascular': {
      const params = { doseOverVd: scale, vm, km, ka: model.ka ?? 0, tLag: model.tLag };
      return withSensitivities
        ? solveMichaelisMentenExtravascularWithSensitivities(params, times)
        : { concentrations: solveMichaelisMentenExtravascular(params, times), sensitivities: [] };
    }
  }
}

function solveRegimen(
  model: MmRegimenModel,
  times: readonly number[],
  withSensitivities: boolean,
): MmSensitivityResult {
  if (model.regimen.kind === 'single') {
    return solveSingleDose(model, times, withSensitivities);
  }
  if (times.length === 0 || !isValidModel(model)) {
    const width = sensitivityWidth(model);
    return {
      concentrations: times.map(() => 0),
      sensitivities: times.map(() => new Array<number>(width).fill(0)),
    };
  }
  return model.regimen.kind === 'history'
    ? solveHistory(model, model.regimen.doses, times, withSensitivities)
    : solveSteadyState(model, model.regimen.tau, times, withSensitivities);
}

/**
 * Concentrations of a 1-Compartment Michaelis–Menten model under its regimen: the single-dose RK4
 * solvers, piecewise RK4 across Dosing Events, or the periodic steady state (NaN when saturated or
 * non-convergent, so no curve is drawn and the optimizer rejects the step).
 */
export function solveMichaelisMentenRegimen(
  model: MmRegimenModel,
  times: readonly number[],
): readonly number[] {
  return solveRegimen(model, times, false).concentrations;
}

/** As solveMichaelisMentenRegimen, with exact forward sensitivities [S, v_m, K_m(, k_a)(, t_lag)]. */
export function solveMichaelisMentenRegimenWithSensitivities(
  model: MmRegimenModel,
  times: readonly number[],
): MmSensitivityResult {
  return solveRegimen(model, times, true);
}

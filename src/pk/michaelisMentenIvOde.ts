import {
  advanceIvSensitivityInterval,
  advanceScalarInterval,
  buildSortedTimeOrder,
  MIN_INFUSION_STEPS,
  ZERO_CONC_FLOOR_FACTOR,
  type MmSensitivityResult,
} from './rk4Solver';

export interface MmIvBolusParams {
  readonly c0: number;
  readonly vm: number;
  readonly km: number;
}

export interface MmIvInfusionParams {
  readonly doseOverVd: number;
  readonly vm: number;
  readonly km: number;
  readonly infusionDuration: number;
}

/**
 * Deterministic controlled-step RK4 integrator for 1-Compartment Michaelis–Menten IV Bolus:
 * dC/dt = -vm * C / (km + C), C(0) = c0.
 */
export function solveMichaelisMentenIvBolus(
  params: MmIvBolusParams,
  times: readonly number[],
): readonly number[] {
  const { c0, vm, km } = params;
  const out = new Array<number>(times.length).fill(0);
  if (!(c0 > 0) || !(vm > 0) || !(km > 0) || times.length === 0) {
    return out;
  }

  const { sortedIndices, maxTime } = buildSortedTimeOrder(times);
  const maxStep = Math.max(maxTime / 64, 1e-6);
  const zeroFloor = ZERO_CONC_FLOOR_FACTOR * Math.max(c0, km, 1);
  const stepBudget = { count: 0 };

  let tCur = 0;
  let cCur = c0;
  for (const idx of sortedIndices) {
    const target = times[idx]!;
    if (target <= 0) {
      out[idx] = c0;
      continue;
    }
    if (target > tCur) {
      const segMax = Math.min(maxStep, Math.max((target - tCur) / 4, 1e-9));
      cCur = advanceScalarInterval({
        tStart: tCur,
        tEnd: target,
        cInit: cCur,
        vm,
        km,
        zeroOrderInputRate: 0,
        maxStep: segMax,
        zeroFloor,
        stepBudget,
      });
      tCur = target;
    }
    out[idx] = cCur;
  }
  return out;
}

/**
 * Single-pass RK4 solver for 1-Comp MM IV Bolus with exact forward sensitivities:
 * sensitivities[i] = [dC/dc0, dC/dvm, dC/dkm].
 */
export function solveMichaelisMentenIvBolusWithSensitivities(
  params: MmIvBolusParams,
  times: readonly number[],
): MmSensitivityResult {
  const { c0, vm, km } = params;
  const concentrations = new Array<number>(times.length).fill(0);
  const sensitivities: number[][] = Array.from({ length: times.length }, () => [0, 0, 0]);
  if (!(c0 > 0) || !(vm > 0) || !(km > 0) || times.length === 0) {
    return { concentrations, sensitivities };
  }

  const { sortedIndices, maxTime } = buildSortedTimeOrder(times);
  const maxStep = Math.max(maxTime / 64, 1e-6);
  const zeroFloor = ZERO_CONC_FLOOR_FACTOR * Math.max(c0, km, 1);
  const stepBudget = { count: 0 };

  let tCur = 0;
  let state = [c0, 1, 0, 0];
  for (const idx of sortedIndices) {
    const target = times[idx]!;
    if (target <= 0) {
      concentrations[idx] = c0;
      sensitivities[idx] = [1, 0, 0];
      continue;
    }
    if (target > tCur) {
      const segMax = Math.min(maxStep, Math.max((target - tCur) / 4, 1e-9));
      state = advanceIvSensitivityInterval({
        tStart: tCur,
        tEnd: target,
        stateInit: state,
        vm,
        km,
        zeroOrderInputRate: 0,
        inputScaleSens: 0,
        maxStep: segMax,
        zeroFloor,
        stepBudget,
      });
      tCur = target;
    }
    concentrations[idx] = state[0]!;
    sensitivities[idx] = [state[1]!, state[2]!, state[3]!];
  }
  return { concentrations, sensitivities };
}

/**
 * Deterministic controlled-step RK4 integrator for 1-Compartment Michaelis–Menten IV Infusion:
 * dC/dt = (doseOverVd / T_inf) * 1_{t <= T_inf} - vm * C / (km + C), C(0) = 0.
 * Explicitly splits integration at t = T_inf for zero discontinuity straddling error.
 */
export function solveMichaelisMentenIvInfusion(
  params: MmIvInfusionParams,
  times: readonly number[],
): readonly number[] {
  const { doseOverVd, vm, km, infusionDuration } = params;
  const out = new Array<number>(times.length).fill(0);
  if (!(doseOverVd > 0) || !(vm > 0) || !(km > 0) || !(infusionDuration > 0) || times.length === 0) {
    return out;
  }

  const { sortedIndices, maxTime } = buildSortedTimeOrder(times);
  const k0 = doseOverVd / infusionDuration;
  const maxInfStep = infusionDuration / MIN_INFUSION_STEPS;
  const maxPostStep = Math.max(maxTime / 64, 1e-6);
  const zeroFloor = ZERO_CONC_FLOOR_FACTOR * Math.max(doseOverVd, km, 1);
  const stepBudget = { count: 0 };

  let tCur = 0;
  let cCur = 0;

  for (const idx of sortedIndices) {
    const target = times[idx]!;
    if (target <= 0) {
      out[idx] = 0;
      continue;
    }
    if (tCur < infusionDuration && target > tCur) {
      const infEnd = Math.min(target, infusionDuration);
      const segMax = Math.min(maxInfStep, Math.max((infEnd - tCur) / 4, 1e-9));
      cCur = advanceScalarInterval({
        tStart: tCur,
        tEnd: infEnd,
        cInit: cCur,
        vm,
        km,
        zeroOrderInputRate: k0,
        maxStep: segMax,
        zeroFloor,
        stepBudget,
      });
      tCur = infEnd;
    }
    if (target > tCur) {
      const segMax = Math.min(maxPostStep, Math.max((target - tCur) / 4, 1e-9));
      cCur = advanceScalarInterval({
        tStart: tCur,
        tEnd: target,
        cInit: cCur,
        vm,
        km,
        zeroOrderInputRate: 0,
        maxStep: segMax,
        zeroFloor,
        stepBudget,
      });
      tCur = target;
    }
    out[idx] = cCur;
  }
  return out;
}

/**
 * Single-pass RK4 solver for 1-Comp MM IV Infusion with exact forward sensitivities:
 * sensitivities[i] = [dC/ddoseOverVd, dC/dvm, dC/dkm].
 */
export function solveMichaelisMentenIvInfusionWithSensitivities(
  params: MmIvInfusionParams,
  times: readonly number[],
): MmSensitivityResult {
  const { doseOverVd, vm, km, infusionDuration } = params;
  const concentrations = new Array<number>(times.length).fill(0);
  const sensitivities: number[][] = Array.from({ length: times.length }, () => [0, 0, 0]);
  if (!(doseOverVd > 0) || !(vm > 0) || !(km > 0) || !(infusionDuration > 0) || times.length === 0) {
    return { concentrations, sensitivities };
  }

  const { sortedIndices, maxTime } = buildSortedTimeOrder(times);
  const k0 = doseOverVd / infusionDuration;
  const invTInf = 1 / infusionDuration;
  const maxInfStep = infusionDuration / MIN_INFUSION_STEPS;
  const maxPostStep = Math.max(maxTime / 64, 1e-6);
  const zeroFloor = ZERO_CONC_FLOOR_FACTOR * Math.max(doseOverVd, km, 1);
  const stepBudget = { count: 0 };

  let tCur = 0;
  let state = [0, 0, 0, 0];

  for (const idx of sortedIndices) {
    const target = times[idx]!;
    if (target <= 0) {
      concentrations[idx] = 0;
      sensitivities[idx] = [0, 0, 0];
      continue;
    }
    if (tCur < infusionDuration && target > tCur) {
      const infEnd = Math.min(target, infusionDuration);
      const segMax = Math.min(maxInfStep, Math.max((infEnd - tCur) / 4, 1e-9));
      state = advanceIvSensitivityInterval({
        tStart: tCur,
        tEnd: infEnd,
        stateInit: state,
        vm,
        km,
        zeroOrderInputRate: k0,
        inputScaleSens: invTInf,
        maxStep: segMax,
        zeroFloor,
        stepBudget,
      });
      tCur = infEnd;
    }
    if (target > tCur) {
      const segMax = Math.min(maxPostStep, Math.max((target - tCur) / 4, 1e-9));
      state = advanceIvSensitivityInterval({
        tStart: tCur,
        tEnd: target,
        stateInit: state,
        vm,
        km,
        zeroOrderInputRate: 0,
        inputScaleSens: 0,
        maxStep: segMax,
        zeroFloor,
        stepBudget,
      });
      tCur = target;
    }
    concentrations[idx] = state[0]!;
    sensitivities[idx] = [state[1]!, state[2]!, state[3]!];
  }
  return { concentrations, sensitivities };
}

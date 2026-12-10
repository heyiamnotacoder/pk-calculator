import {
  buildSortedTimeOrder,
  controlledStepSize,
  MAX_TOTAL_RK4_STEPS,
  mmEliminationPartials,
  mmEliminationRate,
  rk4StepVector,
  ZERO_CONC_FLOOR_FACTOR,
  type MmSensitivityResult,
  type Rk4IntervalConfig,
} from '../fitting/rk4Solver';

export interface MmExtravascularParams {
  readonly doseOverVd: number;
  readonly vm: number;
  readonly km: number;
  readonly ka: number;
  readonly tLag?: number;
}

/** Shared controlled-step RK4 interval advancer for Extravascular 2-ODE scalar & sensitivity states. */
function advanceExtravascularInterval(args: {
  readonly tStart: number;
  readonly tEnd: number;
  readonly stateInit: readonly number[];
  readonly ka: number;
  readonly config: Rk4IntervalConfig;
  readonly rhs: (s: readonly number[]) => readonly number[];
  readonly onGutDepleted?: (s: number[]) => void;
}): number[] {
  const { tStart, tEnd, ka, config, rhs, onGutDepleted } = args;
  const { vm, km, maxStep, zeroFloor, stepBudget } = config;
  let t = tStart;
  let state = [...args.stateInit];

  while (t < tEnd - 1e-15) {
    if (!Number.isFinite(state[0]!) || !Number.isFinite(state[1]!)) {
      return state.map(() => Number.NaN);
    }
    if (state[0]! <= zeroFloor) {
      state[0] = 0;
      onGutDepleted?.(state);
      if (state[1]! <= zeroFloor) {
        return state.map(() => 0);
      }
    }
    if (stepBudget.count >= MAX_TOTAL_RK4_STEPS) {
      // Never violate the RK4 stability bound with a giant fallback step; signal non-finite so LM rejects.
      return state.map(() => Number.NaN);
    }
    const extraRate = state[0]! > 0 ? ka : 0;
    const h = controlledStepSize(tEnd - t, maxStep, state[1]!, vm, km, extraRate);
    state = rk4StepVector(state, h, rhs, 2);
    t += h;
    stepBudget.count += 1;
  }
  return state;
}

/**
 * Deterministic controlled-step two-ODE RK4 integrator for 1-Compartment Michaelis–Menten Extravascular:
 * dG/dt = -ka * G, G(0) = doseOverVd
 * dC/dt =  ka * G - vm * C / (km + C), C(0) = 0
 */
export function solveMichaelisMentenExtravascular(
  params: MmExtravascularParams,
  times: readonly number[],
): readonly number[] {
  const { doseOverVd, vm, km, ka } = params;
  const tLag = params.tLag ?? 0;
  const out = new Array<number>(times.length).fill(0);
  if (
    !(doseOverVd > 0) ||
    !(vm > 0) ||
    !(km > 0) ||
    !(ka > 0) ||
    !Number.isFinite(tLag) ||
    tLag < 0 ||
    times.length === 0
  ) {
    return out;
  }

  const shiftedTimes = times.map((t) => Math.max(0, t - tLag));
  const { sortedIndices, maxTime } = buildSortedTimeOrder(shiftedTimes);
  if (!(maxTime > 0)) {
    return out;
  }
  const maxStep = Math.max(maxTime / 64, 1e-6);
  const zeroFloor = ZERO_CONC_FLOOR_FACTOR * Math.max(doseOverVd, km, 1);
  const stepBudget = { count: 0 };

  const rhs = (s: readonly number[]): readonly number[] => [
    -ka * s[0]!,
    ka * s[0]! - mmEliminationRate(s[1]!, vm, km),
  ];

  let tCur = 0;
  let state = [doseOverVd, 0];

  for (const idx of sortedIndices) {
    const rawTime = times[idx]!;
    if (rawTime <= tLag) {
      out[idx] = 0;
      continue;
    }
    const target = rawTime - tLag;
    if (target > tCur) {
      const segMax = Math.min(maxStep, Math.max((target - tCur) / 4, 1e-9));
      state = advanceExtravascularInterval({
        tStart: tCur,
        tEnd: target,
        stateInit: state,
        ka,
        config: { vm, km, maxStep: segMax, zeroFloor, stepBudget },
        rhs,
      });
      tCur = target;
    }
    out[idx] = state[1]!;
  }
  return out;
}

/**
 * Single-pass two-ODE RK4 solver for 1-Comp MM Extravascular with exact forward sensitivities:
 * State vector: [G, C, dG/dka, dC/ddoseOverVd, dC/dvm, dC/dkm, dC/dka].
 * When params.tLag is defined, returns 5 sensitivities [dC/ddoseOverVd, dC/dvm, dC/dkm, dC/dka, dC/dtLag]
 * using the exact autonomous time-shift identity dC/d(t_lag) = -dC/dt for t > t_lag (0 for t <= t_lag).
 */
export function solveMichaelisMentenExtravascularWithSensitivities(
  params: MmExtravascularParams,
  times: readonly number[],
): MmSensitivityResult {
  const { doseOverVd, vm, km, ka } = params;
  const includeLag = params.tLag !== undefined;
  const tLag = params.tLag ?? 0;
  const sensDim = includeLag ? 5 : 4;
  const concentrations = new Array<number>(times.length).fill(0);
  const sensitivities: number[][] = Array.from({ length: times.length }, () =>
    new Array<number>(sensDim).fill(0),
  );
  if (
    !(doseOverVd > 0) ||
    !(vm > 0) ||
    !(km > 0) ||
    !(ka > 0) ||
    !Number.isFinite(tLag) ||
    tLag < 0 ||
    times.length === 0
  ) {
    return { concentrations, sensitivities };
  }

  const shiftedTimes = times.map((t) => Math.max(0, t - tLag));
  const { sortedIndices, maxTime } = buildSortedTimeOrder(shiftedTimes);
  if (!(maxTime > 0)) {
    return { concentrations, sensitivities };
  }
  const maxStep = Math.max(maxTime / 64, 1e-6);
  const zeroFloor = ZERO_CONC_FLOOR_FACTOR * Math.max(doseOverVd, km, 1);
  const invDoseOverVd = 1 / doseOverVd;
  const stepBudget = { count: 0 };

  const rhs = (s: readonly number[]): readonly number[] => {
    const g = s[0]!;
    const c = s[1]!;
    const sGKa = s[2]!;
    const { dFdC, dFdVm, dFdKm } = mmEliminationPartials(c, vm, km);
    const sGDv = g * invDoseOverVd;
    return [
      -ka * g,
      ka * g - mmEliminationRate(c, vm, km),
      -g - ka * sGKa,
      ka * sGDv + dFdC * s[3]!,
      dFdC * s[4]! + dFdVm,
      dFdC * s[5]! + dFdKm,
      g + ka * sGKa + dFdC * s[6]!,
    ];
  };

  let tCur = 0;
  let state = [doseOverVd, 0, 0, 0, 0, 0, 0];

  for (const idx of sortedIndices) {
    const rawTime = times[idx]!;
    if (rawTime <= tLag) {
      concentrations[idx] = 0;
      sensitivities[idx] = new Array<number>(sensDim).fill(0);
      continue;
    }
    const target = rawTime - tLag;
    if (target > tCur) {
      const segMax = Math.min(maxStep, Math.max((target - tCur) / 4, 1e-9));
      state = advanceExtravascularInterval({
        tStart: tCur,
        tEnd: target,
        stateInit: state,
        ka,
        config: { vm, km, maxStep: segMax, zeroFloor, stepBudget },
        rhs,
        onGutDepleted: (s) => {
          s[2] = 0;
        },
      });
      tCur = target;
    }
    concentrations[idx] = state[1]!;
    if (includeLag) {
      const dCdT = ka * state[0]! - mmEliminationRate(state[1]!, vm, km);
      sensitivities[idx] = [state[3]!, state[4]!, state[5]!, state[6]!, -dCdT];
    } else {
      sensitivities[idx] = [state[3]!, state[4]!, state[5]!, state[6]!];
    }
  }
  return { concentrations, sensitivities };
}

/** Deterministic peak hint for Extravascular MM trajectories (used for plot scaling). */
export function estimateMmExtravascularPeak(params: MmExtravascularParams): number | null {
  const { doseOverVd, vm, km, ka } = params;
  if (!(doseOverVd > 0) || !(vm > 0) || !(km > 0) || !(ka > 0)) {
    return null;
  }
  const kEff = vm / (km + doseOverVd);
  const tHorizon = Math.max(8 / ka, 2 / Math.max(kEff, 1e-4));
  const sampleCount = 48;
  const times = Array.from({ length: sampleCount }, (_, i) => ((i + 1) / sampleCount) * tHorizon);
  const values = solveMichaelisMentenExtravascular({ doseOverVd, vm, km, ka }, times);
  let maxVal = 0;
  for (const v of values) {
    if (v > maxVal) {
      maxVal = v;
    }
  }
  return maxVal > 0 && Number.isFinite(maxVal) ? maxVal : null;
}

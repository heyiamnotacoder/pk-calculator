export const RK4_STEP_SAFETY = 0.05;
export const MIN_INFUSION_STEPS = 16;
export const MAX_TOTAL_RK4_STEPS = 20_000;
export const ZERO_CONC_FLOOR_FACTOR = 1e-30;

export interface MmSensitivityResult {
  readonly concentrations: readonly number[];
  readonly sensitivities: readonly (readonly number[])[];
}

export interface Rk4IntervalConfig {
  readonly vm: number;
  readonly km: number;
  readonly maxStep: number;
  readonly zeroFloor: number;
  readonly stepBudget: { count: number };
}

export function mmEliminationRate(c: number, vm: number, km: number): number {
  const cPos = c > 0 ? c : 0;
  return (vm * cPos) / (km + cPos);
}

export function mmEliminationPartials(c: number, vm: number, km: number): {
  readonly dFdC: number;
  readonly dFdVm: number;
  readonly dFdKm: number;
} {
  const cPos = c > 0 ? c : 0;
  const denom = km + cPos;
  const denom2 = denom * denom;
  return {
    dFdC: (-vm * km) / denom2,
    dFdVm: -cPos / denom,
    dFdKm: (vm * cPos) / denom2,
  };
}

export function controlledStepSize(
  remaining: number,
  maxSegmentStep: number,
  c: number,
  vm: number,
  km: number,
  extraRate: number,
): number {
  const cPos = c > 0 ? c : 0;
  const elimRate = vm / (km + cPos);
  const dominantRate = Math.max(elimRate, extraRate, 1e-12);
  const hRate = RK4_STEP_SAFETY / dominantRate;
  return Math.min(remaining, maxSegmentStep, hRate);
}

export function rk4StepScalar(
  c: number,
  h: number,
  rhs: (cVal: number) => number,
): number {
  const k1 = rhs(c);
  const k2 = rhs(Math.max(0, c + 0.5 * h * k1));
  const k3 = rhs(Math.max(0, c + 0.5 * h * k2));
  const k4 = rhs(Math.max(0, c + h * k3));
  const next = c + (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
  return next > 0 ? next : 0;
}

export function rk4StepVector(
  state: readonly number[],
  h: number,
  rhs: (y: readonly number[]) => readonly number[],
  nonNegativeCount: number,
): number[] {
  const dim = state.length;
  const k1 = rhs(state);

  const y2 = new Array<number>(dim);
  for (let i = 0; i < dim; i += 1) {
    const val = state[i]! + 0.5 * h * k1[i]!;
    y2[i] = i < nonNegativeCount && val < 0 ? 0 : val;
  }
  const k2 = rhs(y2);

  const y3 = new Array<number>(dim);
  for (let i = 0; i < dim; i += 1) {
    const val = state[i]! + 0.5 * h * k2[i]!;
    y3[i] = i < nonNegativeCount && val < 0 ? 0 : val;
  }
  const k3 = rhs(y3);

  const y4 = new Array<number>(dim);
  for (let i = 0; i < dim; i += 1) {
    const val = state[i]! + h * k3[i]!;
    y4[i] = i < nonNegativeCount && val < 0 ? 0 : val;
  }
  const k4 = rhs(y4);

  const next = new Array<number>(dim);
  for (let i = 0; i < dim; i += 1) {
    const val = state[i]! + (h / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!);
    next[i] = i < nonNegativeCount && val < 0 ? 0 : val;
  }
  return next;
}

export function buildSortedTimeOrder(times: readonly number[]): {
  readonly sortedIndices: readonly number[];
  readonly maxTime: number;
} {
  const sortedIndices = times.map((_, idx) => idx).sort((a, b) => times[a]! - times[b]!);
  const maxTime =
    sortedIndices.length > 0 ? Math.max(0, times[sortedIndices[sortedIndices.length - 1]!]!) : 0;
  return { sortedIndices, maxTime };
}

function isAtInfusionEquilibrium(c: number, k0: number, vm: number, km: number): boolean {
  if (!(k0 > 0) || !(k0 < vm)) {
    return false;
  }
  const cEq = (k0 * km) / (vm - k0);
  return Math.abs(c - cEq) <= 1e-12 * Math.max(cEq, 1e-12);
}

export function advanceScalarInterval(args: {
  readonly tStart: number;
  readonly tEnd: number;
  readonly cInit: number;
  readonly zeroOrderInputRate: number;
  readonly config: Rk4IntervalConfig;
}): number {
  const { tStart, tEnd, zeroOrderInputRate, config } = args;
  const { vm, km, maxStep, zeroFloor, stepBudget } = config;
  let t = tStart;
  let c = args.cInit;
  const rhs = (cVal: number) => zeroOrderInputRate - mmEliminationRate(cVal, vm, km);

  while (t < tEnd - 1e-15) {
    if (!Number.isFinite(c)) {
      return Number.NaN;
    }
    if (zeroOrderInputRate === 0 && c <= zeroFloor) {
      return 0;
    }
    if (isAtInfusionEquilibrium(c, zeroOrderInputRate, vm, km)) {
      return (zeroOrderInputRate * km) / (vm - zeroOrderInputRate);
    }
    if (stepBudget.count >= MAX_TOTAL_RK4_STEPS) {
      // Never violate the RK4 stability bound with a giant fallback step; signal non-finite so LM rejects.
      return Number.NaN;
    }
    const h = controlledStepSize(tEnd - t, maxStep, c, vm, km, 0);
    c = rk4StepScalar(c, h, rhs);
    t += h;
    stepBudget.count += 1;
  }
  return c;
}

export function advanceIvSensitivityInterval(args: {
  readonly tStart: number;
  readonly tEnd: number;
  readonly stateInit: readonly number[];
  readonly zeroOrderInputRate: number;
  readonly inputScaleSens: number;
  readonly config: Rk4IntervalConfig;
}): number[] {
  const { tStart, tEnd, zeroOrderInputRate, inputScaleSens, config } = args;
  const { vm, km, maxStep, zeroFloor, stepBudget } = config;
  let t = tStart;
  let y = [...args.stateInit];

  const rhs = (s: readonly number[]): readonly number[] => {
    const c = s[0]!;
    const { dFdC, dFdVm, dFdKm } = mmEliminationPartials(c, vm, km);
    return [
      zeroOrderInputRate - mmEliminationRate(c, vm, km),
      inputScaleSens + dFdC * s[1]!,
      dFdC * s[2]! + dFdVm,
      dFdC * s[3]! + dFdKm,
    ];
  };

  while (t < tEnd - 1e-15) {
    if (!Number.isFinite(y[0]!)) {
      return [Number.NaN, Number.NaN, Number.NaN, Number.NaN];
    }
    if (zeroOrderInputRate === 0 && y[0]! <= zeroFloor) {
      return [0, 0, 0, 0];
    }
    if (isAtInfusionEquilibrium(y[0]!, zeroOrderInputRate, vm, km)) {
      const deriv = rhs(y);
      const maxDeriv = Math.max(
        Math.abs(deriv[1]!),
        Math.abs(deriv[2]!),
        Math.abs(deriv[3]!),
      );
      const maxState = Math.max(1, Math.abs(y[1]!), Math.abs(y[2]!), Math.abs(y[3]!));
      if (maxDeriv <= 1e-11 * maxState) {
        return y;
      }
    }
    if (stepBudget.count >= MAX_TOTAL_RK4_STEPS) {
      return [Number.NaN, Number.NaN, Number.NaN, Number.NaN];
    }
    const h = controlledStepSize(tEnd - t, maxStep, y[0]!, vm, km, 0);
    y = rk4StepVector(y, h, rhs, 1);
    t += h;
    stepBudget.count += 1;
  }
  return y;
}

/**
 * Controlled-step RK4 interval advancer for 1-Compartment Extravascular Michaelis–Menten two-ODE state [G, C]:
 *   dG/dt = -ka * G
 *   dC/dt =  ka * G - vm * C / (km + C)
 */
export function advanceExtravascularMmInterval(args: {
  readonly tStart: number;
  readonly tEnd: number;
  readonly stateInit: readonly [number, number];
  readonly ka: number;
  readonly config: Rk4IntervalConfig;
}): [number, number] {
  const { tStart, tEnd, ka, config } = args;
  const { vm, km, maxStep, zeroFloor, stepBudget } = config;
  let t = tStart;
  let state: number[] = [args.stateInit[0], args.stateInit[1]];

  const rhs = (s: readonly number[]): readonly number[] => [
    -ka * s[0]!,
    ka * s[0]! - mmEliminationRate(s[1]!, vm, km),
  ];

  while (t < tEnd - 1e-15) {
    if (!Number.isFinite(state[0]!) || !Number.isFinite(state[1]!)) {
      return [Number.NaN, Number.NaN];
    }
    if (state[0]! <= zeroFloor) {
      state[0] = 0;
      if (state[1]! <= zeroFloor) {
        return [0, 0];
      }
    }
    if (stepBudget.count >= MAX_TOTAL_RK4_STEPS) {
      return [Number.NaN, Number.NaN];
    }
    const extraRate = state[0]! > 0 ? ka : 0;
    const h = controlledStepSize(tEnd - t, maxStep, state[1]!, vm, km, extraRate);
    state = rk4StepVector(state, h, rhs, 2);
    t += h;
    stepBudget.count += 1;
  }

  return [state[0]!, state[1]!];
}

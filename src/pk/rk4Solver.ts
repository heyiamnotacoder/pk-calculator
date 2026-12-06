export const RK4_STEP_SAFETY = 0.05;
export const MIN_INFUSION_STEPS = 16;
export const MAX_TOTAL_RK4_STEPS = 20_000;
export const ZERO_CONC_FLOOR_FACTOR = 1e-30;

export interface MmSensitivityResult {
  readonly concentrations: readonly number[];
  readonly sensitivities: readonly (readonly number[])[];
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

export function advanceScalarInterval(args: {
  readonly tStart: number;
  readonly tEnd: number;
  readonly cInit: number;
  readonly vm: number;
  readonly km: number;
  readonly zeroOrderInputRate: number;
  readonly maxStep: number;
  readonly zeroFloor: number;
  readonly stepBudget: { count: number };
}): number {
  const { tStart, tEnd, vm, km, zeroOrderInputRate, maxStep, zeroFloor, stepBudget } = args;
  let t = tStart;
  let c = args.cInit;
  const rhs = (cVal: number) => zeroOrderInputRate - mmEliminationRate(cVal, vm, km);

  while (t < tEnd - 1e-15) {
    if (zeroOrderInputRate === 0 && c <= zeroFloor) {
      return 0;
    }
    const remaining = tEnd - t;
    if (stepBudget.count >= MAX_TOTAL_RK4_STEPS) {
      return rk4StepScalar(c, remaining, rhs);
    }
    const h = controlledStepSize(remaining, maxStep, c, vm, km, 0);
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
  readonly vm: number;
  readonly km: number;
  readonly zeroOrderInputRate: number;
  readonly inputScaleSens: number;
  readonly maxStep: number;
  readonly zeroFloor: number;
  readonly stepBudget: { count: number };
}): number[] {
  const {
    tStart,
    tEnd,
    vm,
    km,
    zeroOrderInputRate,
    inputScaleSens,
    maxStep,
    zeroFloor,
    stepBudget,
  } = args;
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
    if (zeroOrderInputRate === 0 && y[0]! <= zeroFloor) {
      return [0, 0, 0, 0];
    }
    const remaining = tEnd - t;
    if (stepBudget.count >= MAX_TOTAL_RK4_STEPS) {
      return rk4StepVector(y, remaining, rhs, 1);
    }
    const h = controlledStepSize(remaining, maxStep, y[0]!, vm, km, 0);
    y = rk4StepVector(y, h, rhs, 1);
    t += h;
    stepBudget.count += 1;
  }
  return y;
}

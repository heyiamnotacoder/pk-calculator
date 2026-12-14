/**
 * Pure single-dose linear pharmacokinetic basis functions and macro/micro algebra.
 * Shared by curveEvaluation, steadyStateMath, and all linear Structural Model fitters.
 */

/**
 * Unit zero-order infusion response per bolus-equivalent intercept A = D/V:
 * g(rate, t, T_inf) = ((1 - exp(-rate * min(t, T_inf))) / (rate * T_inf)) * exp(-rate * max(0, t - T_inf)).
 */
export function evaluateInfusionBasis(rate: number, time: number, tInf: number): number {
  if (time <= 0 || tInf <= 0) {
    return 0;
  }
  const tIn = Math.min(time, tInf);
  const tPost = Math.max(0, time - tInf);
  const x = rate * tIn;
  const u = x > 1e-7 ? -Math.expm1(-x) / rate : tIn * (1 - 0.5 * x + (x * x) / 6);
  return (u / tInf) * Math.exp(-rate * tPost);
}

/** Exact partial derivative d/d(rate) of evaluateInfusionBasis(rate, time, tInf). */
export function evaluateInfusionBasisDerivative(rate: number, time: number, tInf: number): number {
  if (time <= 0 || tInf <= 0) {
    return 0;
  }
  const tIn = Math.min(time, tInf);
  const tPost = Math.max(0, time - tInf);
  const x = rate * tIn;
  const expIn = Math.exp(-x);
  const expPost = Math.exp(-rate * tPost);
  let u: number;
  let duDr: number;
  if (x > 1e-5) {
    u = -Math.expm1(-x) / rate;
    duDr = (tIn * expIn - u) / rate;
  } else {
    u = tIn * (1 - 0.5 * x + (x * x) / 6 - (x * x * x) / 24);
    duDr = tIn * tIn * (-0.5 + x / 3 - (x * x) / 8);
  }
  return ((duDr - tPost * u) * expPost) / tInf;
}

/**
 * Dimensionless Bateman factor: (ka / (ka - ke)) * (exp(-ke * t) - exp(-ka * t)),
 * smoothly handling the confluent limit ka -> ke via Taylor expansion and factoring out
 * the slower exponential so expm1 never receives a positive argument (overflow-free for all ka, ke, t).
 */
export function evaluateBatemanFactor(ka: number, ke: number, time: number): number {
  if (time <= 0) {
    return 0;
  }
  const delta = ka - ke;
  const deltaT = delta * time;
  if (Math.abs(deltaT) < 1e-6) {
    const expKe = Math.exp(-ke * time);
    const h =
      time * expKe * (1 - 0.5 * deltaT + (deltaT * deltaT) / 6 - (deltaT * deltaT * deltaT) / 24);
    return ka * h;
  }
  if (delta > 0) {
    return (ka / delta) * Math.exp(-ke * time) * -Math.expm1(-deltaT);
  }
  return (ka / -delta) * Math.exp(-ka * time) * -Math.expm1(deltaT);
}

/**
 * Exact time derivative d/dt of evaluateBatemanFactor(ka, ke, time) for t > 0 (0 for t <= 0).
 * Used for analytical lag-time sensitivity dC/d(t_lag) = -dC/dt.
 */
export function evaluateBatemanTimeDerivative(ka: number, ke: number, time: number): number {
  if (time <= 0) {
    return 0;
  }
  const delta = ka - ke;
  const deltaT = delta * time;
  if (Math.abs(deltaT) < 1e-6) {
    const expKe = Math.exp(-ke * time);
    const g = 1 - 0.5 * deltaT + (deltaT * deltaT) / 6 - (deltaT * deltaT * deltaT) / 24;
    const gPrime = -0.5 + deltaT / 3 - (deltaT * deltaT) / 8;
    return ka * expKe * ((1 - ke * time) * g + deltaT * gPrime);
  }
  return (ka / delta) * (ka * Math.exp(-ka * time) - ke * Math.exp(-ke * time));
}

/**
 * Exact natural-parameter derivatives [dC/d(doseOverVd), dC/d(ka), dC/d(ke)] of the single-dose
 * 1-Compartment Extravascular concentration doseOverVd * Bateman(ka, ke, t) (0 for t <= 0).
 */
export function evaluateBatemanDerivatives(
  doseOverVd: number,
  ka: number,
  ke: number,
  time: number,
): readonly [number, number, number] {
  if (time <= 0) {
    return [0, 0, 0];
  }
  const factor = evaluateBatemanFactor(ka, ke, time);
  const delta = ka - ke;
  const maxRate = Math.max(ka, ke);

  if (Math.abs(delta) > 1e-5 * maxRate) {
    const expKe = Math.exp(-ke * time);
    const expKa = Math.exp(-ka * time);
    const diff = expKe - expKa;
    const invDelta = 1 / delta;
    const invDelta2 = invDelta * invDelta;

    const dCdKa = doseOverVd * (-ke * diff * invDelta2 + ka * time * expKa * invDelta);
    const dCdKe = doseOverVd * ka * (diff * invDelta2 - time * expKe * invDelta);
    return [factor, dCdKa, dCdKe];
  }

  const hKa = 1e-6 * Math.max(ka, 1e-4);
  const hKe = 1e-6 * Math.max(ke, 1e-4);
  const dCdKa =
    (doseOverVd *
      (evaluateBatemanFactor(ka + hKa, ke, time) - evaluateBatemanFactor(ka - hKa, ke, time))) /
    (2 * hKa);
  const dCdKe =
    (doseOverVd *
      (evaluateBatemanFactor(ka, ke + hKe, time) - evaluateBatemanFactor(ka, ke - hKe, time))) /
    (2 * hKe);
  return [factor, dCdKa, dCdKe];
}

export interface TwoCompExtravascularMicroParams {
  readonly doseOverVc: number;
  readonly k10: number;
  readonly k12: number;
  readonly k21: number;
  readonly ka: number;
}

export interface TwoCompExtravascularMacro {
  readonly alpha: number;
  readonly beta: number;
  readonly c1: number;
  readonly c2: number;
  readonly A: number | null;
  readonly B: number | null;
}

/**
 * Pure derivation of hybrid macro constants (alpha > beta, impulse weights c1, c2,
 * and triexponential amplitudes A, B) from 2-Compartment Extravascular micro-parameters.
 */
export function deriveTwoCompExtravascularMacro(
  params: TwoCompExtravascularMicroParams,
): TwoCompExtravascularMacro {
  const { doseOverVc, k10, k12, k21, ka } = params;
  const sum = k10 + k12 + k21;
  // Positive-definite discriminant avoids catastrophic cancellation: (k10 + k12 - k21)^2 + 4*k12*k21
  const diff = k10 + k12 - k21;
  const disc = Math.sqrt(diff * diff + 4 * k12 * k21);
  const alpha = 0.5 * (sum + disc);
  const beta = alpha > 0 ? (k10 * k21) / alpha : 0;
  const span = alpha - beta;
  const c1 = span > 0 ? (alpha - k21) / span : 0.5;
  const c2 = span > 0 ? (k21 - beta) / span : 0.5;

  const dAlpha = ka - alpha;
  const dBeta = ka - beta;
  const A =
    Math.abs(dAlpha) > 1e-9 * Math.max(ka, alpha, 1e-12)
      ? (doseOverVc * c1 * ka) / dAlpha
      : null;
  const B =
    Math.abs(dBeta) > 1e-9 * Math.max(ka, beta, 1e-12)
      ? (doseOverVc * c2 * ka) / dBeta
      : null;

  return { alpha, beta, c1, c2, A, B };
}

/**
 * Unit 2-Compartment Extravascular response (per doseOverVc = F*D / Vc),
 * smooth and non-negative across all regimes including confluent limits ka -> alpha or ka -> beta.
 */
export function evaluateTwoCompExtravascularUnit(
  k10: number,
  k12: number,
  k21: number,
  ka: number,
  time: number,
): number {
  if (time <= 0) {
    return 0;
  }
  const { alpha, beta, c1, c2 } = deriveTwoCompExtravascularMacro({
    doseOverVc: 1,
    k10,
    k12,
    k21,
    ka,
  });
  return c1 * evaluateBatemanFactor(ka, alpha, time) + c2 * evaluateBatemanFactor(ka, beta, time);
}

/** Exact time derivative d/dt of evaluateTwoCompExtravascularUnit for t > 0 (0 for t <= 0). */
export function evaluateTwoCompExtravascularTimeDerivative(
  k10: number,
  k12: number,
  k21: number,
  ka: number,
  time: number,
): number {
  if (time <= 0) {
    return 0;
  }
  const { alpha, beta, c1, c2 } = deriveTwoCompExtravascularMacro({
    doseOverVc: 1,
    k10,
    k12,
    k21,
    ka,
  });
  return (
    c1 * evaluateBatemanTimeDerivative(ka, alpha, time) +
    c2 * evaluateBatemanTimeDerivative(ka, beta, time)
  );
}

/**
 * Deterministic coarse grid + golden-section peak maximizer over [0, tUpper].
 * Shared by single-dose and steady-state 2-Compartment Extravascular peak hints.
 */
export function maximizePeakOnInterval(
  evalAt: (t: number) => number,
  tUpper: number,
  options?: {
    readonly gridSteps?: number;
    readonly iterations?: number;
    readonly quadraticGrid?: boolean;
  },
): number | null {
  if (!(tUpper > 0) || !Number.isFinite(tUpper)) {
    return null;
  }
  const gridSteps = options?.gridSteps ?? 64;
  const iterations = options?.iterations ?? 34;
  const quadraticGrid = options?.quadraticGrid ?? false;

  let bestT = 0;
  let bestC = quadraticGrid ? 0 : evalAt(0);
  for (let i = 1; i <= gridSteps; i += 1) {
    const frac = i / gridSteps;
    const t = tUpper * (quadraticGrid ? frac * frac : frac);
    const c = evalAt(t);
    if (c > bestC) {
      bestC = c;
      bestT = t;
    }
  }
  if (quadraticGrid && !(bestT > 0)) {
    return null;
  }

  let lo = quadraticGrid ? bestT * 0.25 : Math.max(0, bestT - tUpper / gridSteps);
  let hi = quadraticGrid
    ? Math.min(tUpper, bestT * 2.5)
    : Math.min(tUpper, bestT + tUpper / gridSteps);
  const phi = 0.5 * (Math.sqrt(5) - 1);
  let x1 = hi - phi * (hi - lo);
  let x2 = lo + phi * (hi - lo);
  let f1 = evalAt(x1);
  let f2 = evalAt(x2);

  for (let iter = 0; iter < iterations; iter += 1) {
    if (f1 < f2) {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + phi * (hi - lo);
      f2 = evalAt(x2);
    } else {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - phi * (hi - lo);
      f1 = evalAt(x1);
    }
  }

  const peak = Math.max(bestC, f1, f2);
  return Number.isFinite(peak) && peak > 0 ? peak : null;
}

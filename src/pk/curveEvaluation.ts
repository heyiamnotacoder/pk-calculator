import {
  estimateMmExtravascularPeak,
  solveMichaelisMentenExtravascular,
} from './michaelisMentenExtravascularOde';
import {
  solveMichaelisMentenIvBolus,
  solveMichaelisMentenIvInfusion,
} from './michaelisMentenIvOde';

export type ModelCurveParameters =
  | {
      readonly kind: 'iv-bolus';
      readonly A: number;
      readonly alpha: number;
      readonly B: number | null;
      readonly beta: number | null;
      readonly C?: number | null;
      readonly gamma?: number | null;
    }
  | {
      readonly kind: 'iv-infusion';
      readonly A: number;
      readonly alpha: number;
      readonly B: number | null;
      readonly beta: number | null;
      readonly C?: number | null;
      readonly gamma?: number | null;
      readonly infusionDuration: number;
    }
  | {
      readonly kind: 'extravascular-1comp';
      readonly doseOverVd: number;
      readonly ka: number;
      readonly ke: number;
      readonly tLag?: number;
    }
  | {
      readonly kind: 'extravascular-2comp';
      readonly doseOverVc: number;
      readonly k10: number;
      readonly k12: number;
      readonly k21: number;
      readonly ka: number;
      readonly tLag?: number;
    }
  | {
      readonly kind: 'mm-iv-bolus';
      readonly c0: number;
      readonly vm: number;
      readonly km: number;
    }
  | {
      readonly kind: 'mm-iv-infusion';
      readonly doseOverVd: number;
      readonly vm: number;
      readonly km: number;
      readonly infusionDuration: number;
    }
  | {
      readonly kind: 'mm-extravascular';
      readonly doseOverVd: number;
      readonly vm: number;
      readonly km: number;
      readonly ka: number;
      readonly tLag?: number;
    };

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

function estimateTwoCompExtravascularPeak(
  curve: Extract<ModelCurveParameters, { readonly kind: 'extravascular-2comp' }>,
): number | null {
  const unshiftedCurve = curve.tLag ? { ...curve, tLag: 0 } : curve;
  const { alpha, beta } = deriveTwoCompExtravascularMacro(unshiftedCurve);
  const slowRate = Math.min(unshiftedCurve.ka, beta);
  const fastRate = Math.max(unshiftedCurve.ka, alpha);
  if (!(slowRate > 0) || !(fastRate > 0) || !Number.isFinite(slowRate) || !Number.isFinite(fastRate)) {
    return null;
  }

  // Deterministic coarse grid + golden-section refinement around peak
  const tUpper = Math.min(1e6, Math.max(12 / slowRate, 24 / Math.min(unshiftedCurve.ka, alpha)));
  const gridSteps = 64;
  let bestT = 0;
  let bestC = 0;
  for (let i = 1; i <= gridSteps; i += 1) {
    const frac = i / gridSteps;
    const t = tUpper * frac * frac;
    const c = evaluateCurveParameters(unshiftedCurve, t);
    if (c > bestC) {
      bestC = c;
      bestT = t;
    }
  }
  if (!(bestT > 0)) {
    return null;
  }

  let lo = bestT * 0.25;
  let hi = Math.min(tUpper, bestT * 2.5);
  const phi = 0.5 * (Math.sqrt(5) - 1);
  let x1 = hi - phi * (hi - lo);
  let x2 = lo + phi * (hi - lo);
  let f1 = evaluateCurveParameters(unshiftedCurve, x1);
  let f2 = evaluateCurveParameters(unshiftedCurve, x2);

  for (let iter = 0; iter < 36; iter += 1) {
    if (f1 < f2) {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + phi * (hi - lo);
      f2 = evaluateCurveParameters(unshiftedCurve, x2);
    } else {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - phi * (hi - lo);
      f1 = evaluateCurveParameters(unshiftedCurve, x1);
    }
  }

  const peak = Math.max(bestC, f1, f2);
  return Number.isFinite(peak) && peak > 0 ? peak : null;
}

export function evaluateCurveParametersAtTimes(
  curve: ModelCurveParameters,
  times: readonly number[],
): readonly number[] {
  if (times.length === 0) {
    return [];
  }
  switch (curve.kind) {
    case 'mm-iv-bolus':
      return solveMichaelisMentenIvBolus(curve, times);
    case 'mm-iv-infusion':
      return solveMichaelisMentenIvInfusion(curve, times);
    case 'mm-extravascular':
      return solveMichaelisMentenExtravascular(curve, times);
    case 'iv-bolus':
    case 'iv-infusion':
    case 'extravascular-1comp':
    case 'extravascular-2comp':
      return times.map((t) => evaluateCurveParameters(curve, t));
  }
}

export function evaluateCurveParameters(curve: ModelCurveParameters, time: number): number {
  if (time < 0) {
    return 0;
  }
  switch (curve.kind) {
    case 'iv-bolus': {
      let val = curve.A * Math.exp(-curve.alpha * time);
      if (curve.B !== null && curve.beta !== null) {
        val += curve.B * Math.exp(-curve.beta * time);
      }
      if (
        curve.C !== undefined &&
        curve.C !== null &&
        curve.gamma !== undefined &&
        curve.gamma !== null
      ) {
        val += curve.C * Math.exp(-curve.gamma * time);
      }
      return val;
    }
    case 'iv-infusion': {
      let val = curve.A * evaluateInfusionBasis(curve.alpha, time, curve.infusionDuration);
      if (curve.B !== null && curve.beta !== null) {
        val += curve.B * evaluateInfusionBasis(curve.beta, time, curve.infusionDuration);
      }
      if (
        curve.C !== undefined &&
        curve.C !== null &&
        curve.gamma !== undefined &&
        curve.gamma !== null
      ) {
        val += curve.C * evaluateInfusionBasis(curve.gamma, time, curve.infusionDuration);
      }
      return val;
    }
    case 'extravascular-1comp': {
      const shiftedTime = time - (curve.tLag ?? 0);
      return shiftedTime <= 0
        ? 0
        : curve.doseOverVd * evaluateBatemanFactor(curve.ka, curve.ke, shiftedTime);
    }
    case 'extravascular-2comp': {
      const shiftedTime = time - (curve.tLag ?? 0);
      return shiftedTime <= 0
        ? 0
        : curve.doseOverVc *
            evaluateTwoCompExtravascularUnit(curve.k10, curve.k12, curve.k21, curve.ka, shiftedTime);
    }
    case 'mm-iv-bolus':
      return solveMichaelisMentenIvBolus(curve, [time])[0]!;
    case 'mm-iv-infusion':
      return solveMichaelisMentenIvInfusion(curve, [time])[0]!;
    case 'mm-extravascular':
      return solveMichaelisMentenExtravascular(curve, [time])[0]!;
  }
}

export function evaluateCurvePeakHint(curve: ModelCurveParameters): number | null {
  switch (curve.kind) {
    case 'iv-bolus':
      return evaluateCurveParameters(curve, 0);
    case 'iv-infusion':
      return evaluateCurveParameters(curve, curve.infusionDuration);
    case 'extravascular-1comp': {
      const delta = curve.ka - curve.ke;
      const tPeakRel =
        Math.abs(delta) > 1e-6
          ? Math.log(curve.ka / curve.ke) / delta
          : 1 / Math.max(curve.ke, 1e-6);
      const tPeak = tPeakRel + (curve.tLag ?? 0);
      return tPeakRel > 0 && Number.isFinite(tPeak) ? evaluateCurveParameters(curve, tPeak) : null;
    }
    case 'extravascular-2comp':
      return estimateTwoCompExtravascularPeak(curve);
    case 'mm-iv-bolus':
      return Number.isFinite(curve.c0) && curve.c0 > 0 ? curve.c0 : null;
    case 'mm-iv-infusion': {
      const peak = evaluateCurveParameters(curve, curve.infusionDuration);
      return Number.isFinite(peak) && peak > 0 ? peak : null;
    }
    case 'mm-extravascular':
      return estimateMmExtravascularPeak(curve);
  }
}

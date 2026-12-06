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
    }
  | {
      readonly kind: 'iv-infusion';
      readonly A: number;
      readonly alpha: number;
      readonly B: number | null;
      readonly beta: number | null;
      readonly infusionDuration: number;
    }
  | {
      readonly kind: 'extravascular-1comp';
      readonly doseOverVd: number;
      readonly ka: number;
      readonly ke: number;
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
 * smoothly handling the confluent limit ka -> ke via Taylor expansion.
 */
export function evaluateBatemanFactor(ka: number, ke: number, time: number): number {
  if (time <= 0) {
    return 0;
  }
  const delta = ka - ke;
  const expKe = Math.exp(-ke * time);
  const deltaT = delta * time;
  if (Math.abs(deltaT) < 1e-6) {
    const h =
      time * expKe * (1 - 0.5 * deltaT + (deltaT * deltaT) / 6 - (deltaT * deltaT * deltaT) / 24);
    return ka * h;
  }
  return (ka / delta) * expKe * -Math.expm1(-deltaT);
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
      return times.map((t) => evaluateCurveParameters(curve, t));
  }
}

export function evaluateCurveParameters(curve: ModelCurveParameters, time: number): number {
  if (time < 0) {
    return 0;
  }
  switch (curve.kind) {
    case 'iv-bolus': {
      const first = curve.A * Math.exp(-curve.alpha * time);
      if (curve.B !== null && curve.beta !== null) {
        return first + curve.B * Math.exp(-curve.beta * time);
      }
      return first;
    }
    case 'iv-infusion': {
      const first = curve.A * evaluateInfusionBasis(curve.alpha, time, curve.infusionDuration);
      if (curve.B !== null && curve.beta !== null) {
        return first + curve.B * evaluateInfusionBasis(curve.beta, time, curve.infusionDuration);
      }
      return first;
    }
    case 'extravascular-1comp':
      return curve.doseOverVd * evaluateBatemanFactor(curve.ka, curve.ke, time);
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
      const tPeak =
        Math.abs(delta) > 1e-6
          ? Math.log(curve.ka / curve.ke) / delta
          : 1 / Math.max(curve.ke, 1e-6);
      return tPeak > 0 && Number.isFinite(tPeak) ? evaluateCurveParameters(curve, tPeak) : null;
    }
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

import {
  deriveTwoCompExtravascularMacro,
  evaluateBatemanFactor,
  evaluateInfusionBasis,
  evaluateTwoCompExtravascularUnit,
} from './linearBasis';
import {
  estimateMmExtravascularPeak,
  solveMichaelisMentenExtravascular,
} from './michaelisMentenExtravascularOde';
import {
  solveMichaelisMentenIvBolus,
  solveMichaelisMentenIvInfusion,
} from './michaelisMentenIvOde';
import {
  estimateSteadyStateOneCompEvPeak,
  estimateSteadyStateTwoCompEvPeak,
  evaluateSteadyStateBatemanFactor,
  evaluateSteadyStateInfusionBasis,
  evaluateSteadyStateTwoCompExtravascularUnit,
  steadyStateAccumulationFactor,
  steadyStateExpBasis,
} from './steadyStateMath';

export {
  deriveTwoCompExtravascularMacro,
  evaluateBatemanFactor,
  evaluateBatemanTimeDerivative,
  evaluateInfusionBasis,
  evaluateInfusionBasisDerivative,
  evaluateTwoCompExtravascularTimeDerivative,
  evaluateTwoCompExtravascularUnit,
  type TwoCompExtravascularMacro,
  type TwoCompExtravascularMicroParams,
} from './linearBasis';

export type ModelCurveParameters =
  | {
      readonly kind: 'iv-bolus';
      readonly A: number;
      readonly alpha: number;
      readonly B: number | null;
      readonly beta: number | null;
      readonly C?: number | null;
      readonly gamma?: number | null;
      readonly steadyStateInterval?: number;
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
      readonly steadyStateInterval?: number;
    }
  | {
      readonly kind: 'extravascular-1comp';
      readonly doseOverVd: number;
      readonly ka: number;
      readonly ke: number;
      readonly tLag?: number;
      readonly steadyStateInterval?: number;
    }
  | {
      readonly kind: 'extravascular-2comp';
      readonly doseOverVc: number;
      readonly k10: number;
      readonly k12: number;
      readonly k21: number;
      readonly ka: number;
      readonly tLag?: number;
      readonly steadyStateInterval?: number;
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

function estimateTwoCompExtravascularPeak(
  curve: Extract<ModelCurveParameters, { readonly kind: 'extravascular-2comp' }>,
): number | null {
  if (curve.steadyStateInterval !== undefined && curve.steadyStateInterval > 0) {
    return estimateSteadyStateTwoCompEvPeak(curve, curve.steadyStateInterval);
  }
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
      const tau = curve.steadyStateInterval;
      if (tau !== undefined && tau > 0) {
        let val = curve.A * steadyStateExpBasis(curve.alpha, time, tau, true);
        if (curve.B !== null && curve.beta !== null) {
          val += curve.B * steadyStateExpBasis(curve.beta, time, tau, true);
        }
        if (
          curve.C !== undefined &&
          curve.C !== null &&
          curve.gamma !== undefined &&
          curve.gamma !== null
        ) {
          val += curve.C * steadyStateExpBasis(curve.gamma, time, tau, true);
        }
        return val;
      }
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
      const tau = curve.steadyStateInterval;
      if (tau !== undefined && tau > 0) {
        let val =
          curve.A *
          evaluateSteadyStateInfusionBasis(curve.alpha, time, curve.infusionDuration, tau);
        if (curve.B !== null && curve.beta !== null) {
          val +=
            curve.B *
            evaluateSteadyStateInfusionBasis(curve.beta, time, curve.infusionDuration, tau);
        }
        if (
          curve.C !== undefined &&
          curve.C !== null &&
          curve.gamma !== undefined &&
          curve.gamma !== null
        ) {
          val +=
            curve.C *
            evaluateSteadyStateInfusionBasis(curve.gamma, time, curve.infusionDuration, tau);
        }
        return val;
      }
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
      const tau = curve.steadyStateInterval;
      if (tau !== undefined && tau > 0) {
        return (
          curve.doseOverVd *
          evaluateSteadyStateBatemanFactor(curve.ka, curve.ke, time, tau, curve.tLag ?? 0)
        );
      }
      const shiftedTime = time - (curve.tLag ?? 0);
      return shiftedTime <= 0
        ? 0
        : curve.doseOverVd * evaluateBatemanFactor(curve.ka, curve.ke, shiftedTime);
    }
    case 'extravascular-2comp': {
      const tau = curve.steadyStateInterval;
      if (tau !== undefined && tau > 0) {
        return (
          curve.doseOverVc *
          evaluateSteadyStateTwoCompExtravascularUnit(
            curve.k10,
            curve.k12,
            curve.k21,
            curve.ka,
            time,
            tau,
            curve.tLag ?? 0,
          )
        );
      }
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
    case 'iv-bolus': {
      const tau = curve.steadyStateInterval;
      if (tau !== undefined && tau > 0) {
        let peak = curve.A * steadyStateAccumulationFactor(curve.alpha, tau);
        if (curve.B !== null && curve.beta !== null) {
          peak += curve.B * steadyStateAccumulationFactor(curve.beta, tau);
        }
        if (
          curve.C !== undefined &&
          curve.C !== null &&
          curve.gamma !== undefined &&
          curve.gamma !== null
        ) {
          peak += curve.C * steadyStateAccumulationFactor(curve.gamma, tau);
        }
        return peak;
      }
      return evaluateCurveParameters(curve, 0);
    }
    case 'iv-infusion': {
      const tau = curve.steadyStateInterval;
      const tPeak =
        tau !== undefined && tau > 0
          ? Math.min(curve.infusionDuration, tau)
          : curve.infusionDuration;
      return evaluateCurveParameters(curve, tPeak);
    }
    case 'extravascular-1comp': {
      const tau = curve.steadyStateInterval;
      if (tau !== undefined && tau > 0) {
        return estimateSteadyStateOneCompEvPeak(curve.doseOverVd, curve.ka, curve.ke, tau);
      }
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

import { deriveTwoCompExtravascularMacro, maximizePeakOnInterval } from '../kinetics/linearBasis';
import {
  estimateMmExtravascularPeak,
  solveMichaelisMentenExtravascular,
} from '../kinetics/michaelisMentenExtravascularOde';
import {
  solveMichaelisMentenIvBolus,
  solveMichaelisMentenIvInfusion,
} from '../kinetics/michaelisMentenIvOde';
import {
  estimateSteadyStateOneCompEvPeak,
  estimateSteadyStateTwoCompEvPeak,
  steadyStateAccumulationFactor,
} from '../kinetics/steadyStateMath';
import {
  evaluateRegimenBatemanFactor,
  evaluateRegimenBolusBasis,
  evaluateRegimenInfusionBasis,
  evaluateRegimenTwoCompExtravascularUnit,
  getRegimenSteadyStateInterval,
  SINGLE_DOSE_REGIMEN,
  type LinearDosingRegimen,
  getRegimenHistoryDoses,
  type RegimenDose,
} from '../kinetics/dosingRegimen';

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
} from '../kinetics/linearBasis';

export type ModelCurveParameters =
  | {
      readonly kind: 'iv-bolus';
      readonly A: number;
      readonly alpha: number;
      readonly B: number | null;
      readonly beta: number | null;
      readonly C?: number | null;
      readonly gamma?: number | null;
      readonly regimen: LinearDosingRegimen;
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
      readonly regimen: LinearDosingRegimen;
    }
  | {
      readonly kind: 'extravascular-1comp';
      readonly doseOverVd: number;
      readonly ka: number;
      readonly ke: number;
      readonly tLag?: number;
      readonly regimen: LinearDosingRegimen;
    }
  | {
      readonly kind: 'extravascular-2comp';
      readonly doseOverVc: number;
      readonly k10: number;
      readonly k12: number;
      readonly k21: number;
      readonly ka: number;
      readonly tLag?: number;
      readonly regimen: LinearDosingRegimen;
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

/** The dosing regimen a curve is evaluated under (Michaelis–Menten curves are single-dose). */
export function getCurveRegimen(curve: ModelCurveParameters): LinearDosingRegimen {
  return 'regimen' in curve ? curve.regimen : SINGLE_DOSE_REGIMEN;
}

type MacroCurve = Extract<ModelCurveParameters, { readonly kind: 'iv-bolus' | 'iv-infusion' }>;

/** Sum A*basis(alpha) + B*basis(beta) + C*basis(gamma) over the curve's present exponential phases. */
function sumMacroTerms(curve: MacroCurve, basis: (rate: number) => number): number {
  let val = curve.A * basis(curve.alpha);
  if (curve.B !== null && curve.beta !== null) {
    val += curve.B * basis(curve.beta);
  }
  if (curve.C !== undefined && curve.C !== null && curve.gamma !== undefined && curve.gamma !== null) {
    val += curve.C * basis(curve.gamma);
  }
  return val;
}

function estimateTwoCompExtravascularPeak(
  curve: Extract<ModelCurveParameters, { readonly kind: 'extravascular-2comp' }>,
): number | null {
  const tau = getRegimenSteadyStateInterval(curve.regimen);
  if (tau !== null) {
    return estimateSteadyStateTwoCompEvPeak(curve, tau);
  }
  const unshiftedCurve = curve.tLag ? { ...curve, tLag: 0 } : curve;
  const { alpha, beta } = deriveTwoCompExtravascularMacro(unshiftedCurve);
  const slowRate = Math.min(unshiftedCurve.ka, beta);
  const fastRate = Math.max(unshiftedCurve.ka, alpha);
  if (!(slowRate > 0) || !(fastRate > 0) || !Number.isFinite(slowRate) || !Number.isFinite(fastRate)) {
    return null;
  }

  const tUpper = Math.min(1e6, Math.max(12 / slowRate, 24 / Math.min(unshiftedCurve.ka, alpha)));
  return maximizePeakOnInterval((t) => evaluateCurveParameters(unshiftedCurve, t), tUpper, {
    gridSteps: 64,
    iterations: 36,
    quadraticGrid: true,
  });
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
      const regimen = curve.regimen;
      return sumMacroTerms(curve, (rate) => evaluateRegimenBolusBasis(rate, time, regimen));
    }
    case 'iv-infusion': {
      const regimen = curve.regimen;
      return sumMacroTerms(curve, (rate) =>
        evaluateRegimenInfusionBasis(rate, time, curve.infusionDuration, regimen),
      );
    }
    case 'extravascular-1comp':
      return (
        curve.doseOverVd *
        evaluateRegimenBatemanFactor(
          curve.ka,
          curve.ke,
          time,
          curve.regimen,
          curve.tLag ?? 0,
        )
      );
    case 'extravascular-2comp':
      return (
        curve.doseOverVc *
        evaluateRegimenTwoCompExtravascularUnit(
          curve.k10,
          curve.k12,
          curve.k21,
          curve.ka,
          time,
          curve.regimen,
          curve.tLag ?? 0,
        )
      );
    case 'mm-iv-bolus':
      return solveMichaelisMentenIvBolus(curve, [time])[0]!;
    case 'mm-iv-infusion':
      return solveMichaelisMentenIvInfusion(curve, [time])[0]!;
    case 'mm-extravascular':
      return solveMichaelisMentenExtravascular(curve, [time])[0]!;
  }
}

const HISTORY_PEAK_GRID_STEPS = 64;

/**
 * Largest superposed concentration over a Dosing History: each interval [t_j, t_{j+1}] (the last
 * one as wide as the widest gap) is scanned on a grid packed toward the dose, where bolus jumps,
 * infusion ends and absorption peaks sit.
 */
function estimateDosingHistoryPeak(
  curve: ModelCurveParameters,
  doses: readonly RegimenDose[],
): number | null {
  const widestGap = doses
    .slice(1)
    .reduce((gap, dose, i) => Math.max(gap, dose.time - doses[i]!.time), 0);
  let peak = 0;
  doses.forEach((dose, i) => {
    const width = (doses[i + 1]?.time ?? dose.time + widestGap) - dose.time;
    for (let k = 1; k <= HISTORY_PEAK_GRID_STEPS; k += 1) {
      const fraction = (k / HISTORY_PEAK_GRID_STEPS) ** 2;
      peak = Math.max(peak, evaluateCurveParameters(curve, dose.time + width * fraction));
    }
  });
  return Number.isFinite(peak) && peak > 0 ? peak : null;
}

export function evaluateCurvePeakHint(curve: ModelCurveParameters): number | null {
  const historyDoses = getRegimenHistoryDoses(getCurveRegimen(curve));
  if (historyDoses.length > 0) {
    return estimateDosingHistoryPeak(curve, historyDoses);
  }
  switch (curve.kind) {
    case 'iv-bolus': {
      const tau = getRegimenSteadyStateInterval(curve.regimen);
      if (tau !== null) {
        return sumMacroTerms(curve, (rate) => steadyStateAccumulationFactor(rate, tau));
      }
      return evaluateCurveParameters(curve, 0);
    }
    case 'iv-infusion': {
      const tau = getRegimenSteadyStateInterval(curve.regimen);
      const tPeak = tau !== null ? Math.min(curve.infusionDuration, tau) : curve.infusionDuration;
      return evaluateCurveParameters(curve, tPeak);
    }
    case 'extravascular-1comp': {
      const tau = getRegimenSteadyStateInterval(curve.regimen);
      if (tau !== null) {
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

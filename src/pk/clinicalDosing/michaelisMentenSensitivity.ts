import { type LinearDosingQuantity } from './clinicalDosingTypes';
import { isPositiveFinite } from './linearClinicalParams';
import { formatCompactCleanNumber } from './linearDosingHelpers';
import {
  type MmDosingWarning,
  type MmSensitivityMetrics,
  type ResolvedMmPkParameters,
} from './michaelisMentenDosingTypes';
import { type DoseUnit } from '../core/types';

export const MM_PROBE_DOSE_INCREASE_PERCENT = 10;
export const MM_MODERATE_SATURATION_THRESHOLD = 0.5;
export const MM_HIGH_SATURATION_THRESHOLD = 0.7;
export const MM_EXTREME_SATURATION_THRESHOLD = 0.85;
export const MM_EXTREME_PROBE_CONC_SWING_PERCENT = 100;
export const MM_DEFAULT_TARGET_BAND_FRACTION = 0.2;

/**
 * Exact closed-form analytical time (hours) to reach 90% of the concentration change
 * from initialCssBase to targetCssBase under constant-input 1-compartment Michaelis–Menten kinetics:
 *   t90% = [Vd * (Km + Css) / (Vmax * Km)] * [(Km + Css) * ln(10) - 0.90 * (Css - C0)]
 */
export function computeMmTimeTo90SteadyStateHours(args: {
  readonly vmaxBase: number;
  readonly kmBase: number;
  readonly vdBase: number;
  readonly targetCssBase: number;
  readonly initialCssBase?: number;
}): number {
  const { vmaxBase, kmBase, vdBase, targetCssBase, initialCssBase = 0 } = args;
  if (
    !isPositiveFinite(vmaxBase) ||
    !isPositiveFinite(kmBase) ||
    !isPositiveFinite(vdBase) ||
    !isPositiveFinite(targetCssBase)
  ) {
    return Number.NaN;
  }
  const c0 = Number.isFinite(initialCssBase) && initialCssBase > 0 ? initialCssBase : 0;
  if (Math.abs(targetCssBase - c0) <= 1e-12 * Math.max(targetCssBase, 1)) {
    return 0;
  }
  const kmPlusCss = kmBase + targetCssBase;
  const factor = (vdBase * kmPlusCss) / (vmaxBase * kmBase);
  const bracket = kmPlusCss * Math.LN10 - 0.9 * (targetCssBase - c0);
  return Math.max(0, factor * bracket);
}

/**
 * Round an exact prescribed daily dose to a practical bedside clinical increment
 * appropriate for the active dose unit and magnitude.
 */
export function roundPracticalDailyDose(exactDailyDisplay: number, doseUnit: DoseUnit): number {
  if (!isPositiveFinite(exactDailyDisplay)) {
    return exactDailyDisplay;
  }
  if (doseUnit === 'mg') {
    if (exactDailyDisplay >= 100) {
      return Math.round(exactDailyDisplay / 10) * 10;
    }
    if (exactDailyDisplay >= 20) {
      return Math.round(exactDailyDisplay / 5) * 5;
    }
    if (exactDailyDisplay >= 1) {
      return Math.round(exactDailyDisplay);
    }
  }
  if (doseUnit === 'µg' && exactDailyDisplay >= 50) {
    return Math.round(exactDailyDisplay / 10) * 10;
  }
  return Number(exactDailyDisplay.toPrecision(3));
}

function formatPercentMagnitude(value: number): string {
  const absVal = Math.abs(value);
  if (absVal >= 100) {
    return String(Math.round(absVal));
  }
  return Number(absVal.toFixed(1)).toString();
}

export function buildMmSensitivityMetrics(args: {
  readonly vmaxBase: number;
  readonly kmBase: number;
  readonly targetCssBase: number;
  readonly requiredDailyDoseBaseMg: number;
  readonly currentDailyDoseBaseMg: number | null;
  readonly currentCssBase: number | null;
}): MmSensitivityMetrics {
  const {
    vmaxBase,
    kmBase,
    targetCssBase,
    requiredDailyDoseBaseMg,
    currentDailyDoseBaseMg,
    currentCssBase,
  } = args;

  const saturationFraction = targetCssBase / (kmBase + targetCssBase);
  const saturationPercent = saturationFraction * 100;
  const localElasticity = 1 + targetCssBase / kmBase;

  const probeDoseIncreasePercent = MM_PROBE_DOSE_INCREASE_PERCENT;
  const requiredActiveRateBase = vmaxBase * saturationFraction;
  const probeActiveRateBase = requiredActiveRateBase * (1 + probeDoseIncreasePercent / 100);
  const probeExceedsVmax = probeActiveRateBase >= vmaxBase - 1e-12 * vmaxBase;

  let probeConcIncreasePercent: number | null = null;
  let probeSensitivityRatio: number | null = null;
  let probeSummary: string;

  if (probeExceedsVmax) {
    probeSummary = `A +${probeDoseIncreasePercent}% dose increase above target exceeds Vmax — steady state cannot be reached (unbounded zero-order accumulation / toxicity).`;
  } else {
    const probeCssBase = (kmBase * probeActiveRateBase) / (vmaxBase - probeActiveRateBase);
    probeConcIncreasePercent = ((probeCssBase - targetCssBase) / targetCssBase) * 100;
    probeSensitivityRatio = probeConcIncreasePercent / probeDoseIncreasePercent;
    probeSummary = `A ${probeDoseIncreasePercent}% dose increase above target produces a ${formatPercentMagnitude(probeConcIncreasePercent)}% concentration increase (${Number(probeSensitivityRatio.toFixed(2))}× disproportionate sensitivity).`;
  }

  let actualDoseChangePercent: number | null = null;
  let actualConcChangePercent: number | null = null;
  let actualSensitivityRatio: number | null = null;
  let actualSummary: string | null = null;

  if (
    currentDailyDoseBaseMg !== null &&
    currentCssBase !== null &&
    isPositiveFinite(currentDailyDoseBaseMg) &&
    isPositiveFinite(currentCssBase)
  ) {
    actualDoseChangePercent =
      ((requiredDailyDoseBaseMg - currentDailyDoseBaseMg) / currentDailyDoseBaseMg) * 100;
    actualConcChangePercent = ((targetCssBase - currentCssBase) / currentCssBase) * 100;
    if (Math.abs(actualDoseChangePercent) > 1e-6) {
      actualSensitivityRatio = actualConcChangePercent / actualDoseChangePercent;
      const doseDirection = actualDoseChangePercent > 0 ? 'increase' : 'decrease';
      const concDirection =
        actualConcChangePercent > 1e-6
          ? 'increase'
          : actualConcChangePercent < -1e-6
            ? 'decrease'
            : 'change';
      actualSummary = `A ${formatPercentMagnitude(actualDoseChangePercent)}% dose ${doseDirection} produces a ${formatPercentMagnitude(actualConcChangePercent)}% concentration ${concDirection} (${Number(actualSensitivityRatio.toFixed(2))}× ratio).`;
    }
  }

  return {
    saturationFraction,
    saturationPercent,
    localElasticity,
    probeDoseIncreasePercent,
    probeConcIncreasePercent,
    probeExceedsVmax,
    probeSensitivityRatio,
    probeSummary,
    actualDoseChangePercent,
    actualConcChangePercent,
    actualSensitivityRatio,
    actualSummary,
  };
}

export type MmSaturationRiskTier = 'normal' | 'moderate' | 'high' | 'extreme';

/** Pure single-source-of-truth saturation risk classifier shared by solver warnings and UI badges. */
export function getMmSaturationRiskTier(sensitivity: MmSensitivityMetrics): MmSaturationRiskTier {
  if (
    sensitivity.saturationFraction >= MM_EXTREME_SATURATION_THRESHOLD ||
    sensitivity.probeExceedsVmax ||
    (sensitivity.probeConcIncreasePercent !== null &&
      sensitivity.probeConcIncreasePercent >= MM_EXTREME_PROBE_CONC_SWING_PERCENT)
  ) {
    return 'extreme';
  }
  if (sensitivity.saturationFraction >= MM_HIGH_SATURATION_THRESHOLD) {
    return 'high';
  }
  if (sensitivity.saturationFraction >= MM_MODERATE_SATURATION_THRESHOLD) {
    return 'moderate';
  }
  return 'normal';
}

export function evaluateMmSaturationWarnings(args: {
  readonly sensitivity: MmSensitivityMetrics;
  readonly practicalDailyDisplay: number;
  readonly practicalPredictedCss: LinearDosingQuantity | null;
  readonly targetCssBase: number;
  readonly doseUnitLabel: string;
  readonly concUnitLabel: string;
}): MmDosingWarning[] {
  const {
    sensitivity,
    practicalDailyDisplay,
    practicalPredictedCss,
    targetCssBase,
    doseUnitLabel,
    concUnitLabel,
  } = args;
  const warnings: MmDosingWarning[] = [];
  const tier = getMmSaturationRiskTier(sensitivity);

  if (tier === 'extreme') {
    warnings.push({
      code: 'EXTREME_SATURATION',
      severity: 'error',
      message: `Critical saturation / toxicity risk: target dosing rate is ${sensitivity.saturationPercent.toFixed(1)}% of Vmax (elasticity ${sensitivity.localElasticity.toFixed(2)}×). ${sensitivity.probeSummary} Use minimal increments and intensive TDM.`,
    });
  } else if (tier === 'high') {
    warnings.push({
      code: 'APPROACHING_SATURATION',
      severity: 'warning',
      message: `Approaching elimination saturation (${sensitivity.saturationPercent.toFixed(1)}% of Vmax, elasticity ${sensitivity.localElasticity.toFixed(2)}×). ${sensitivity.probeSummary} Small dose or bioavailability changes will cause steep steady-state swings.`,
    });
  } else if (tier === 'moderate') {
    warnings.push({
      code: 'MODERATE_NONLINEARITY',
      severity: 'info',
      message: `Above Km (${sensitivity.saturationPercent.toFixed(1)}% of Vmax): clearance is partially saturated (elasticity ${sensitivity.localElasticity.toFixed(2)}×). Steady-state concentration rises faster than dose.`,
    });
  }

  if (practicalPredictedCss === null) {
    warnings.push({
      code: 'PRACTICAL_DOSE_OVERSHOOT',
      severity: 'error',
      message: `Rounding to ${formatCompactCleanNumber(practicalDailyDisplay)} ${doseUnitLabel}/day reaches or exceeds Vmax — do not round up; use a lower practical increment or split dosing.`,
    });
  } else if (practicalPredictedCss.base > targetCssBase * 1.25) {
    warnings.push({
      code: 'PRACTICAL_DOSE_OVERSHOOT',
      severity: 'warning',
      message: `Rounding to ${formatCompactCleanNumber(practicalDailyDisplay)} ${doseUnitLabel}/day raises predicted steady-state concentration to ${formatCompactCleanNumber(practicalPredictedCss.display)} ${concUnitLabel} (>25% above target) due to nonlinear saturation.`,
    });
  }

  return warnings;
}

export function buildMmAssumptions(params: ResolvedMmPkParameters): string[] {
  const assumptions = [
    'Capacity-limited 1-compartment Michaelis–Menten elimination: steady-state active dosing rate R = Vmax·Css / (Km + Css) cannot equal or exceed Vmax.',
    'Time-invariant Vmax and Km (no acute enzyme induction/inhibition, hepatic decompensation, or drug–drug interactions during titration).',
    'Steady-state levels and 2-point inputs assume verified full adherence, uniform formulation/salt factor (S), and complete attainment of steady state.',
  ];
  if (params.apparentParameters) {
    assumptions.push(
      'Linked from Apparent Parameters (Vmax/F, Vd/F); extravascular dose recommendations apply only to the same route and bioavailability F.',
    );
  }
  if (params.saltFactor < 1) {
    assumptions.push(
      `Prescribed doses are adjusted by Salt Factor S = ${formatCompactCleanNumber(params.saltFactor)} (active drug = S × F × prescribed dose).`,
    );
  }
  return assumptions;
}

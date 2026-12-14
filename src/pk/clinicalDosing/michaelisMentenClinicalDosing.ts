import { isPositiveFinite } from '../core/types';
import { CLINICAL_DOSING_DISCLAIMER } from './clinicalDosingTypes';
import { EMPTY_DERIVATION_TRACE } from '../core/derivationTraceTypes';
import {
  makeQuantity,
  toDailyDoseQuantity,
  toDoseRateQuantity,
} from './linearClinicalParams';
import {
  formatCompactCleanNumber,
  formatRegimenLabel,
  formatSignedDoseDelta,
} from './linearDosingHelpers';
import {
  type MmDosingWarning,
  type MmTargetDoseQuery,
  type MmTargetDoseSolution,
  type ResolvedMmPkParameters,
} from './michaelisMentenDosingTypes';
import {
  buildMmAssumptions,
  buildMmSensitivityMetrics,
  computeMmTimeTo90SteadyStateHours,
  evaluateMmSaturationWarnings,
  MM_DEFAULT_TARGET_BAND_FRACTION,
  roundPracticalDailyDose,
} from './michaelisMentenSensitivity';
import { buildMmTargetDoseDerivationTrace } from './mmDosingDerivationTrace';

function makeInvalidMmSolution(
  params: ResolvedMmPkParameters,
  query: MmTargetDoseQuery,
  errors: readonly string[],
  warnings: readonly MmDosingWarning[],
  assumptions: readonly string[],
): MmTargetDoseSolution {
  return {
    status: 'invalid',
    errors,
    warnings,
    assumptions,
    disclaimer: CLINICAL_DOSING_DISCLAIMER,
    regimenStyle: query.regimenStyle,
    vmaxHourly: null,
    vmaxDaily: null,
    km: null,
    vd: null,
    saltFactor: params.saltFactor,
    bioavailability: params.bioavailability,
    targetCss: null,
    requiredActiveRate: null,
    requiredActiveDailyRate: null,
    requiredPrescribedRate: null,
    requiredDailyDose: null,
    practicalDailyDose: null,
    practicalPredictedCss: null,
    interval: null,
    maintenanceDosePerInterval: null,
    formattedRegimen: null,
    currentDailyDose: null,
    currentCss: null,
    signedDeltaDailyDose: null,
    formattedSignedDelta: null,
    dosePercentChange: null,
    loadingDose: null,
    includeLoadingDose: query.includeLoadingDose,
    sensitivity: null,
    timeTo90PercentSteadyState: null,
    timeTo90PercentSteadyStateDays: null,
    targetBandLowDisplay: null,
    targetBandHighDisplay: null,
    targetBandIsDefault: true,
    derivationTrace: EMPTY_DERIVATION_TRACE,
  };
}

/**
 * Michaelis–Menten (Non-Linear Elimination) Target-to-Dose Query solver.
 * Computes exact active rate R = Vmax·Css / (Km + Css), prescribed daily dose accounting for S & F,
 * practical rounded daily dose with predicted Css, exact signed delta from current daily dose,
 * disproportionate-jump sensitivity ratio, saturation/toxicity alerts, and analytical t90%.
 */
export function solveMichaelisMentenTargetDose(
  params: ResolvedMmPkParameters,
  query: MmTargetDoseQuery,
): MmTargetDoseSolution {
  const du = params.displayUnits;
  const errors: string[] = [];
  const warnings: MmDosingWarning[] = [...params.notes];
  const assumptions = buildMmAssumptions(params);

  if (query.regimenStyle === 'continuous-infusion' && params.route === 'extravascular') {
    errors.push('Continuous IV infusion requires an IV Administration Route.');
  }

  if (!isPositiveFinite(query.targetCssDisplay)) {
    errors.push(
      `Enter a positive target steady-state concentration Css (${du.concentration.label}).`,
    );
  }

  let intervalHours: number | null = null;
  if (query.regimenStyle === 'intermittent') {
    if (!isPositiveFinite(query.intervalDisplay)) {
      errors.push(`Enter a positive dosing interval τ (${du.time.label}).`);
    } else {
      intervalHours = du.time.toBase(query.intervalDisplay);
      if (
        params.route === 'iv-infusion' &&
        params.infusionDurationBase !== null &&
        params.infusionDurationBase >= intervalHours
      ) {
        errors.push(
          `Dosing interval τ must be strictly greater than infusion duration T_inf (${formatCompactCleanNumber(du.time.fromBase(params.infusionDurationBase))} ${du.time.label}).`,
        );
      }
    }
  }

  const defaultPair = params.referencePairs ? params.referencePairs[1] : null;
  const hasExplicitCurrentDose =
    query.currentDailyDoseDisplay !== undefined && query.currentDailyDoseDisplay !== null;
  const hasExplicitCurrentCss =
    query.currentCssDisplay !== undefined && query.currentCssDisplay !== null;
  const useDefaultPair = !hasExplicitCurrentDose && !hasExplicitCurrentCss && defaultPair !== null;

  let currentDailyDoseDisplay: number | null = null;
  if (hasExplicitCurrentDose) {
    if (!isPositiveFinite(query.currentDailyDoseDisplay)) {
      errors.push(`Current daily dose must be positive (${du.dose.label}/day).`);
    } else {
      currentDailyDoseDisplay = query.currentDailyDoseDisplay;
    }
  } else if (useDefaultPair) {
    currentDailyDoseDisplay = defaultPair.dailyDoseDisplay;
  }

  let currentCssDisplay: number | null = null;
  if (hasExplicitCurrentCss) {
    if (!isPositiveFinite(query.currentCssDisplay)) {
      errors.push(`Current steady-state concentration must be positive (${du.concentration.label}).`);
    } else {
      currentCssDisplay = query.currentCssDisplay;
    }
  } else if (useDefaultPair) {
    currentCssDisplay = defaultPair.cssDisplay;
  }

  const hasLow = query.targetBandLowDisplay !== undefined && query.targetBandLowDisplay !== null;
  const hasHigh = query.targetBandHighDisplay !== undefined && query.targetBandHighDisplay !== null;
  let customBandLow: number | null = null;
  let customBandHigh: number | null = null;

  if (hasLow || hasHigh) {
    if (
      !isPositiveFinite(query.targetBandLowDisplay) ||
      !isPositiveFinite(query.targetBandHighDisplay)
    ) {
      errors.push(
        `Specify both positive lower and upper target band bounds (${du.concentration.label}), or leave both blank for the default ±20% band.`,
      );
    } else if (query.targetBandLowDisplay >= query.targetBandHighDisplay) {
      errors.push('Target band upper bound must be strictly greater than the lower bound.');
    } else {
      customBandLow = query.targetBandLowDisplay;
      customBandHigh = query.targetBandHighDisplay;
    }
  }

  if (errors.length > 0) {
    return makeInvalidMmSolution(params, query, errors, warnings, assumptions);
  }

  const targetCssDisplay = query.targetCssDisplay!;
  const targetCssBase = du.concentration.toBase(targetCssDisplay);
  const effectiveF = query.regimenStyle === 'continuous-infusion' ? 1 : params.bioavailability;
  const sf = params.saltFactor * effectiveF;

  const requiredActiveRateBase = (params.vmaxBase * targetCssBase) / (params.kmBase + targetCssBase);
  const requiredPrescribedRateBase = requiredActiveRateBase / sf;
  const requiredDailyDoseBaseMg = requiredPrescribedRateBase * 24;
  const requiredDailyDoseDisplay = du.dose.fromBase(requiredDailyDoseBaseMg);

  const practicalDailyDisplay = roundPracticalDailyDose(requiredDailyDoseDisplay, params.units.dose);
  const practicalDailyBaseMg = du.dose.toBase(practicalDailyDisplay);
  const practicalActiveRateBase = (sf * practicalDailyBaseMg) / 24;
  let practicalPredictedCssQty = null;
  if (practicalActiveRateBase < params.vmaxBase - 1e-12 * params.vmaxBase) {
    const predBase =
      (params.kmBase * practicalActiveRateBase) / (params.vmaxBase - practicalActiveRateBase);
    practicalPredictedCssQty = makeQuantity(
      predBase,
      du.concentration.fromBase(predBase),
      du.concentration.label,
    );
  }

  let intervalQty = null;
  let maintenanceDoseQty = null;
  let formattedRegimen: string;
  const prescribedRateQty = toDoseRateQuantity(requiredPrescribedRateBase, du);

  if (query.regimenStyle === 'continuous-infusion') {
    formattedRegimen = formatRegimenLabel(
      prescribedRateQty.display,
      prescribedRateQty.unit,
      null,
      du.time.label,
    );
  } else {
    const tauHours = intervalHours!;
    const mdBaseMg = requiredPrescribedRateBase * tauHours;
    intervalQty = makeQuantity(tauHours, du.time.fromBase(tauHours), du.time.label);
    maintenanceDoseQty = makeQuantity(mdBaseMg, du.dose.fromBase(mdBaseMg), du.dose.label);
    formattedRegimen = formatRegimenLabel(
      maintenanceDoseQty.display,
      du.dose.label,
      intervalQty.display,
      du.time.label,
    );
  }

  const currentDailyDoseBaseMg =
    currentDailyDoseDisplay !== null ? du.dose.toBase(currentDailyDoseDisplay) : null;
  const currentCssBase =
    currentCssDisplay !== null ? du.concentration.toBase(currentCssDisplay) : null;

  let currentDailyDoseQty = null;
  let signedDeltaQty = null;
  let formattedSignedDelta: string | null = null;
  let dosePercentChange: number | null = null;

  if (currentDailyDoseBaseMg !== null && currentDailyDoseDisplay !== null) {
    const deltaDailyBaseMg = requiredDailyDoseBaseMg - currentDailyDoseBaseMg;
    const deltaDailyDisplay = requiredDailyDoseDisplay - currentDailyDoseDisplay;
    currentDailyDoseQty = makeQuantity(
      currentDailyDoseBaseMg,
      currentDailyDoseDisplay,
      `${du.dose.label}/day`,
    );
    signedDeltaQty = makeQuantity(deltaDailyBaseMg, deltaDailyDisplay, `${du.dose.label}/day`);
    formattedSignedDelta = formatSignedDoseDelta(
      deltaDailyDisplay,
      `${du.dose.label}/day`,
      null,
      du.time.label,
    );
    dosePercentChange = (deltaDailyBaseMg / currentDailyDoseBaseMg) * 100;
  }

  const sensitivity = buildMmSensitivityMetrics({
    vmaxBase: params.vmaxBase,
    kmBase: params.kmBase,
    targetCssBase,
    requiredDailyDoseBaseMg,
    currentDailyDoseBaseMg,
    currentCssBase,
  });

  warnings.push(
    ...evaluateMmSaturationWarnings({
      sensitivity,
      practicalDailyDisplay,
      practicalPredictedCss: practicalPredictedCssQty,
      targetCssBase,
      doseUnitLabel: du.dose.label,
      concUnitLabel: du.concentration.label,
    }),
  );

  let t90Qty = null;
  let t90Days: number | null = null;
  let loadingDoseQty = null;

  if (params.vdBase !== null && isPositiveFinite(params.vdBase)) {
    const initialC0 = currentCssBase ?? 0;
    const t90Hours = computeMmTimeTo90SteadyStateHours({
      vmaxBase: params.vmaxBase,
      kmBase: params.kmBase,
      vdBase: params.vdBase,
      targetCssBase,
      initialCssBase: initialC0,
    });
    if (Number.isFinite(t90Hours)) {
      t90Qty = makeQuantity(t90Hours, du.time.fromBase(t90Hours), du.time.label);
      t90Days = t90Hours / 24;
    }

    if (targetCssBase > initialC0) {
      const ldBaseMg = (params.vdBase * (targetCssBase - initialC0)) / sf;
      loadingDoseQty = makeQuantity(ldBaseMg, du.dose.fromBase(ldBaseMg), du.dose.label);
    }
  } else {
    warnings.push({
      code: 'MISSING_VD_FOR_SIMULATION',
      severity: 'info',
      message: `Enter Volume of Distribution Vd (${du.volume.label}) to estimate time to 90% steady state (t₉₀%), loading dose, and simulate nonlinear accumulation on the Regimen Preview Plot.`,
    });
  }

  const targetBandIsDefault = customBandLow === null || customBandHigh === null;
  const targetBandLowDisplay = targetBandIsDefault
    ? targetCssDisplay * (1 - MM_DEFAULT_TARGET_BAND_FRACTION)
    : customBandLow!;
  const targetBandHighDisplay = targetBandIsDefault
    ? targetCssDisplay * (1 + MM_DEFAULT_TARGET_BAND_FRACTION)
    : customBandHigh!;

  const baseSolution: Omit<MmTargetDoseSolution, 'derivationTrace'> = {
    status: 'ok',
    errors: [],
    warnings,
    assumptions,
    disclaimer: CLINICAL_DOSING_DISCLAIMER,
    regimenStyle: query.regimenStyle,
    vmaxHourly: makeQuantity(params.vmaxBase, du.vmax.fromBase(params.vmaxBase), du.vmax.label),
    vmaxDaily: toDailyDoseQuantity(params.vmaxBase, du),
    km: makeQuantity(params.kmBase, du.concentration.fromBase(params.kmBase), du.concentration.label),
    vd:
      params.vdBase !== null
        ? makeQuantity(params.vdBase, du.volume.fromBase(params.vdBase), du.volume.label)
        : null,
    saltFactor: params.saltFactor,
    bioavailability: effectiveF,
    targetCss: makeQuantity(targetCssBase, targetCssDisplay, du.concentration.label),
    requiredActiveRate: toDoseRateQuantity(requiredActiveRateBase, du),
    requiredActiveDailyRate: toDailyDoseQuantity(requiredActiveRateBase, du),
    requiredPrescribedRate: prescribedRateQty,
    requiredDailyDose: makeQuantity(
      requiredDailyDoseBaseMg,
      requiredDailyDoseDisplay,
      `${du.dose.label}/day`,
    ),
    practicalDailyDose: makeQuantity(
      practicalDailyBaseMg,
      practicalDailyDisplay,
      `${du.dose.label}/day`,
    ),
    practicalPredictedCss: practicalPredictedCssQty,
    interval: intervalQty,
    maintenanceDosePerInterval: maintenanceDoseQty,
    formattedRegimen,
    currentDailyDose: currentDailyDoseQty,
    currentCss:
      currentCssBase !== null && currentCssDisplay !== null
        ? makeQuantity(currentCssBase, currentCssDisplay, du.concentration.label)
        : null,
    signedDeltaDailyDose: signedDeltaQty,
    formattedSignedDelta,
    dosePercentChange,
    loadingDose: loadingDoseQty,
    includeLoadingDose: query.includeLoadingDose,
    sensitivity,
    timeTo90PercentSteadyState: t90Qty,
    timeTo90PercentSteadyStateDays: t90Days,
    targetBandLowDisplay,
    targetBandHighDisplay,
    targetBandIsDefault,
  };

  return {
    ...baseSolution,
    derivationTrace: buildMmTargetDoseDerivationTrace(params, baseSolution),
  };
}

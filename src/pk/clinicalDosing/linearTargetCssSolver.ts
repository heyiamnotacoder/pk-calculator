import { isPositiveFinite } from '../core/types';
import {
  CLINICAL_DOSING_DISCLAIMER,
  type LinearDosingWarning,
  type ResolvedLinearPkParameters,
  type TargetCssQuery,
  type TargetCssSolution,
} from './clinicalDosingTypes';
import { getTerminalApproximationPk } from './terminalApproximation';
import { EMPTY_DERIVATION_TRACE } from '../core/derivationTraceTypes';
import { buildTargetCssDerivationTrace } from './linearDosingDerivationTrace';
import {
  makeQuantity,
  toDailyDoseQuantity,
  toDoseRateQuantity,
} from './linearClinicalParams';
import {
  buildBaseLinearAssumptions,
  computeIntermittentSteadyStateExtrema,
  formatCompactCleanNumber,
  resolveEffectiveInfusionDurationHours,
} from './linearDosingHelpers';

/**
 * Mode 1: Target Steady-State Average Concentration (C_ss,avg).
 * Supports intermittent dosing (MD, LD, accumulation factor, 4-5 t1/2) and continuous IV infusion (R0, LD).
 */
export function solveTargetCssAvg(
  params: ResolvedLinearPkParameters,
  query: TargetCssQuery,
): TargetCssSolution {
  const du = params.displayUnits;
  const pk = getTerminalApproximationPk(params);
  const errors: string[] = [];
  const warnings: LinearDosingWarning[] = [...params.notes];
  const assumptions = buildBaseLinearAssumptions(params);

  const emptyInvalid = (errs: readonly string[]): TargetCssSolution => ({
    status: 'invalid',
    errors: errs,
    warnings,
    assumptions,
    disclaimer: CLINICAL_DOSING_DISCLAIMER,
    regimenStyle: query.regimenStyle,
    targetCss: null,
    interval: null,
    infusionDuration: null,
    maintenanceDose: null,
    infusionRate: null,
    dailyDose: null,
    loadingDose: null,
    includeLoadingDose: query.includeLoadingDose,
    accumulationFactor: null,
    predictedSteadyStatePeak: null,
    predictedSteadyStateTrough: null,
    timeToSteadyStateMin: null,
    timeToSteadyStateMax: null,
    derivationTrace: EMPTY_DERIVATION_TRACE,
  });

  if (!isPositiveFinite(query.targetCssDisplay)) {
    errors.push(`Enter a positive target Css,avg (${du.concentration.label}).`);
  }

  const targetCssBase = isPositiveFinite(query.targetCssDisplay)
    ? du.concentration.toBase(query.targetCssDisplay)
    : null;

  const tSsMinBase = 4 * pk.tHalfBase;
  const tSsMaxBase = 5 * pk.tHalfBase;

  if (query.regimenStyle === 'continuous-infusion') {
    if (params.route === 'extravascular') {
      errors.push('Continuous IV infusion requires an IV Administration Route.');
    }
    if (errors.length > 0 || targetCssBase === null) {
      return emptyInvalid(errors);
    }

    const r0Base = pk.clBase * targetCssBase;
    const ldBase = pk.vdBase * targetCssBase;

    const baseSolution: Omit<TargetCssSolution, 'derivationTrace'> = {
      status: 'ok',
      errors: [],
      warnings,
      assumptions: [
        ...assumptions,
        'Continuous IV infusion maintains constant steady-state concentration Css = R0 / CL; an optional IV bolus loading dose LD = Vd × Css achieves Css immediately.',
      ],
      disclaimer: CLINICAL_DOSING_DISCLAIMER,
      regimenStyle: 'continuous-infusion',
      targetCss: makeQuantity(targetCssBase, query.targetCssDisplay!, du.concentration.label),
      interval: null,
      infusionDuration: null,
      maintenanceDose: null,
      infusionRate: toDoseRateQuantity(r0Base, du),
      dailyDose: toDailyDoseQuantity(r0Base, du),
      loadingDose: makeQuantity(ldBase, du.dose.fromBase(ldBase), du.dose.label),
      includeLoadingDose: query.includeLoadingDose,
      accumulationFactor: null,
      predictedSteadyStatePeak: makeQuantity(
        targetCssBase,
        du.concentration.fromBase(targetCssBase),
        du.concentration.label,
      ),
      predictedSteadyStateTrough: makeQuantity(
        targetCssBase,
        du.concentration.fromBase(targetCssBase),
        du.concentration.label,
      ),
      timeToSteadyStateMin: makeQuantity(tSsMinBase, du.time.fromBase(tSsMinBase), du.time.label),
      timeToSteadyStateMax: makeQuantity(tSsMaxBase, du.time.fromBase(tSsMaxBase), du.time.label),
    };
    return {
      ...baseSolution,
      derivationTrace: buildTargetCssDerivationTrace(params, baseSolution),
    };
  }

  if (!isPositiveFinite(query.intervalDisplay)) {
    errors.push(`Enter a positive dosing interval τ (${du.time.label}).`);
  }

  const resolvedTinf = resolveEffectiveInfusionDurationHours(params, query.infusionDurationDisplay);
  if (resolvedTinf.error) {
    errors.push(resolvedTinf.error);
  }

  const intervalHours = isPositiveFinite(query.intervalDisplay)
    ? du.time.toBase(query.intervalDisplay)
    : null;

  if (
    intervalHours !== null &&
    resolvedTinf.hours !== null &&
    resolvedTinf.hours >= intervalHours
  ) {
    errors.push(
      `Infusion duration T_inf (${formatCompactCleanNumber(du.time.fromBase(resolvedTinf.hours))} ${du.time.label}) must be shorter than dosing interval τ (${formatCompactCleanNumber(query.intervalDisplay!)} ${du.time.label}).`,
    );
  }

  if (errors.length > 0 || targetCssBase === null || intervalHours === null) {
    return emptyInvalid(errors);
  }

  const mdBase = (pk.clBase * targetCssBase * intervalHours) / params.bioavailability;
  const avgRateBase = mdBase / intervalHours;
  const accumulationFactor = 1 / -Math.expm1(-pk.keBase * intervalHours);
  const ldBase = mdBase * accumulationFactor;

  const extrema = computeIntermittentSteadyStateExtrema(
    params,
    mdBase,
    intervalHours,
    resolvedTinf.hours,
  );

  if (extrema.troughBase > 0 && extrema.peakBase / extrema.troughBase > 10) {
    warnings.push({
      code: 'HIGH_FLUCTUATION',
      severity: 'warning',
      message: `Chosen interval τ (${formatCompactCleanNumber(query.intervalDisplay!)} ${du.time.label}) exceeds 3.3× t½, causing >10-fold peak-to-trough swing around Css,avg. Consider a shorter interval or Peak & Trough Window mode.`,
    });
  }

  const baseSolution: Omit<TargetCssSolution, 'derivationTrace'> = {
    status: 'ok',
    errors: [],
    warnings,
    assumptions,
    disclaimer: CLINICAL_DOSING_DISCLAIMER,
    regimenStyle: 'intermittent',
    targetCss: makeQuantity(targetCssBase, query.targetCssDisplay!, du.concentration.label),
    interval: makeQuantity(intervalHours, query.intervalDisplay!, du.time.label),
    infusionDuration:
      resolvedTinf.hours !== null
        ? makeQuantity(resolvedTinf.hours, du.time.fromBase(resolvedTinf.hours), du.time.label)
        : null,
    maintenanceDose: makeQuantity(mdBase, du.dose.fromBase(mdBase), du.dose.label),
    infusionRate: toDoseRateQuantity(avgRateBase, du),
    dailyDose: toDailyDoseQuantity(avgRateBase, du),
    loadingDose: makeQuantity(ldBase, du.dose.fromBase(ldBase), du.dose.label),
    includeLoadingDose: query.includeLoadingDose,
    accumulationFactor,
    predictedSteadyStatePeak: makeQuantity(
      extrema.peakBase,
      du.concentration.fromBase(extrema.peakBase),
      du.concentration.label,
    ),
    predictedSteadyStateTrough: makeQuantity(
      extrema.troughBase,
      du.concentration.fromBase(extrema.troughBase),
      du.concentration.label,
    ),
    timeToSteadyStateMin: makeQuantity(tSsMinBase, du.time.fromBase(tSsMinBase), du.time.label),
    timeToSteadyStateMax: makeQuantity(tSsMaxBase, du.time.fromBase(tSsMaxBase), du.time.label),
  };
  return {
    ...baseSolution,
    derivationTrace: buildTargetCssDerivationTrace(params, baseSolution),
  };
}

import {
  CLINICAL_DOSING_DISCLAIMER,
  type LinearDosingWarning,
  type ResolvedLinearPkParameters,
  type TargetPeakTroughQuery,
  type TargetPeakTroughSolution,
} from './clinicalDosingTypes';
import { getTerminalApproximationPk } from './terminalApproximation';
import { buildPeakTroughDerivationTrace } from './linearDosingDerivationTrace';
import { isPositiveFinite } from '../core/types';
import { makeQuantity } from './linearClinicalParams';
import {
  buildBaseLinearAssumptions,
  computeBolusOrInfusionUnitExtrema,
  computeIntermittentSteadyStateExtrema,
  formatCompactCleanNumber,
  resolveEffectiveInfusionDurationHours,
  suggestPracticalDosingIntervalHours,
} from './linearDosingHelpers';

/**
 * Mode 2: Target Peak & Trough Window (C_peak, C_trough).
 * Computes maximum feasible interval tau_max, practical clinical interval, feasible [MD_min, MD_max],
 * peak-anchored Maintenance Dose (MD), and Loading Dose (LD), flagging infeasible windows cleanly.
 */
export function solveTargetPeakTrough(
  params: ResolvedLinearPkParameters,
  query: TargetPeakTroughQuery,
): TargetPeakTroughSolution {
  const du = params.displayUnits;
  const pk = getTerminalApproximationPk(params);
  const errors: string[] = [];
  const warnings: LinearDosingWarning[] = [...params.notes];
  const assumptions = [
    ...buildBaseLinearAssumptions(params),
    'Peak & trough interval bounds (τ_max) use 1-compartment intermittent linear equations (Sawchuk–Zaske for intermittent IV infusion).',
  ];

  const tSsMinBase = 4 * pk.tHalfBase;
  const tSsMaxBase = 5 * pk.tHalfBase;

  const makeIncomplete = (
    status: 'invalid' | 'infeasible',
    overrides: Partial<Omit<TargetPeakTroughSolution, 'derivationTrace'>> = {},
  ): TargetPeakTroughSolution => {
    const base: Omit<TargetPeakTroughSolution, 'derivationTrace'> = {
      status,
      errors,
      warnings,
      assumptions,
      disclaimer: CLINICAL_DOSING_DISCLAIMER,
      targetPeak: null,
      targetTrough: null,
      tauMax: null,
      suggestedInterval: null,
      selectedInterval: null,
      usingSuggestedInterval: query.intervalDisplay === undefined || query.intervalDisplay === null,
      infusionDuration: null,
      maintenanceDose: null,
      maintenanceDoseMin: null,
      maintenanceDoseMax: null,
      loadingDose: null,
      includeLoadingDose: query.includeLoadingDose,
      predictedSteadyStatePeak: null,
      predictedSteadyStateTrough: null,
      predictedSteadyStateAvg: null,
      timeToSteadyStateMin: makeQuantity(tSsMinBase, du.time.fromBase(tSsMinBase), du.time.label),
      timeToSteadyStateMax: makeQuantity(tSsMaxBase, du.time.fromBase(tSsMaxBase), du.time.label),
      ...overrides,
    };
    return {
      ...base,
      derivationTrace: buildPeakTroughDerivationTrace(params, base),
    };
  };

  if (!isPositiveFinite(query.targetPeakDisplay)) {
    errors.push(`Enter a positive target peak concentration C_peak (${du.concentration.label}).`);
  }
  if (!isPositiveFinite(query.targetTroughDisplay)) {
    errors.push(
      `Enter a positive target trough concentration C_trough (${du.concentration.label}).`,
    );
  }

  const resolvedTinf = resolveEffectiveInfusionDurationHours(params, query.infusionDurationDisplay);
  if (resolvedTinf.error) {
    errors.push(resolvedTinf.error);
  }

  if (errors.length > 0) {
    return makeIncomplete('invalid');
  }

  const peakBase = du.concentration.toBase(query.targetPeakDisplay!);
  const troughBase = du.concentration.toBase(query.targetTroughDisplay!);
  const peakQty = makeQuantity(peakBase, query.targetPeakDisplay!, du.concentration.label);
  const troughQty = makeQuantity(troughBase, query.targetTroughDisplay!, du.concentration.label);
  const tInfHours = resolvedTinf.hours ?? 0;
  const tInfQty =
    resolvedTinf.hours !== null
      ? makeQuantity(resolvedTinf.hours, du.time.fromBase(resolvedTinf.hours), du.time.label)
      : null;

  if (peakBase <= troughBase) {
    warnings.push({
      code: 'INFEASIBLE_WINDOW',
      severity: 'error',
      message: `Target peak (${formatCompactCleanNumber(query.targetPeakDisplay!)} ${du.concentration.label}) must be strictly greater than target trough (${formatCompactCleanNumber(query.targetTroughDisplay!)} ${du.concentration.label}).`,
    });
    return makeIncomplete('infeasible', {
      targetPeak: peakQty,
      targetTrough: troughQty,
      infusionDuration: tInfQty,
    });
  }

  const tauMaxHours = Math.log(peakBase / troughBase) / pk.keBase + tInfHours;
  const tauMaxQty = makeQuantity(tauMaxHours, du.time.fromBase(tauMaxHours), du.time.label);
  const suggestedHours = suggestPracticalDosingIntervalHours(tauMaxHours, tInfHours);
  const suggestedQty =
    suggestedHours !== null
      ? makeQuantity(suggestedHours, du.time.fromBase(suggestedHours), du.time.label)
      : null;

  const hasCustomInterval = query.intervalDisplay !== undefined && query.intervalDisplay !== null;
  if (hasCustomInterval && !isPositiveFinite(query.intervalDisplay)) {
    errors.push(`Dosing interval τ must be positive (${du.time.label}).`);
    return makeIncomplete('invalid', {
      targetPeak: peakQty,
      targetTrough: troughQty,
      tauMax: tauMaxQty,
      suggestedInterval: suggestedQty,
      infusionDuration: tInfQty,
    });
  }

  if (!hasCustomInterval && suggestedHours === null) {
    warnings.push({
      code: 'IMPRACTICAL_INTERVAL',
      severity: 'error',
      message: `Maximum feasible interval τ_max (${formatCompactCleanNumber(tauMaxQty.display)} ${du.time.label}) is shorter than practical intermittent dosing (q1h${tInfHours > 0 ? ' or T_inf' : ''}). Consider continuous IV infusion or widening the therapeutic window.`,
    });
    return makeIncomplete('infeasible', {
      targetPeak: peakQty,
      targetTrough: troughQty,
      tauMax: tauMaxQty,
      suggestedInterval: null,
      infusionDuration: tInfQty,
    });
  }

  const selectedIntervalHours = hasCustomInterval
    ? du.time.toBase(query.intervalDisplay)
    : suggestedHours!;
  const selectedIntervalQty = makeQuantity(
    selectedIntervalHours,
    du.time.fromBase(selectedIntervalHours),
    du.time.label,
  );

  if (tInfHours > 0 && selectedIntervalHours <= tInfHours + 1e-9) {
    warnings.push({
      code: 'INFEASIBLE_WINDOW',
      severity: 'error',
      message: `Selected interval τ (${formatCompactCleanNumber(selectedIntervalQty.display)} ${du.time.label}) must exceed infusion duration T_inf (${formatCompactCleanNumber(tInfQty!.display)} ${du.time.label}).`,
    });
    return makeIncomplete('infeasible', {
      targetPeak: peakQty,
      targetTrough: troughQty,
      tauMax: tauMaxQty,
      suggestedInterval: suggestedQty,
      selectedInterval: selectedIntervalQty,
      infusionDuration: tInfQty,
    });
  }

  if (selectedIntervalHours > tauMaxHours + 1e-9) {
    const suggestionHint = suggestedQty
      ? ` Choose τ ≤ ${formatCompactCleanNumber(tauMaxQty.display)} ${du.time.label} (e.g., practical q${formatCompactCleanNumber(suggestedQty.display)}${du.time.label}).`
      : ' Consider continuous IV infusion or a wider window.';
    warnings.push({
      code: 'INFEASIBLE_WINDOW',
      severity: 'error',
      message: `Infeasible window: chosen interval τ (${formatCompactCleanNumber(selectedIntervalQty.display)} ${du.time.label}) exceeds τ_max (${formatCompactCleanNumber(tauMaxQty.display)} ${du.time.label}). Any dose keeping peak ≤ C_peak will drop below C_trough before τ.${suggestionHint}`,
    });
    return makeIncomplete('infeasible', {
      targetPeak: peakQty,
      targetTrough: troughQty,
      tauMax: tauMaxQty,
      suggestedInterval: suggestedQty,
      selectedInterval: selectedIntervalQty,
      infusionDuration: tInfQty,
    });
  }

  if (params.route === 'extravascular' && params.kaBase !== null) {
    warnings.push({
      code: 'ORAL_ABSORPTION_BLUNTING',
      severity: 'info',
      message:
        'First-order extravascular absorption (ka) blunts peak-to-trough fluctuation relative to the instantaneous-absorption bound; check the predicted oral peak/trough and Regimen Preview Plot.',
    });
  }

  const oneMinusExpKeTau = -Math.expm1(-pk.keBase * selectedIntervalHours);
  const { peakPerMg: fPeakPerMg, troughPerMg: fTroughPerMg } = computeBolusOrInfusionUnitExtrema(
    params,
    selectedIntervalHours,
    tInfHours > 0 ? tInfHours : null,
  );

  const mdMaxBase = peakBase / fPeakPerMg;
  const mdMinBase = troughBase / fTroughPerMg;
  const mdBase = mdMaxBase;
  const ldBase = mdBase / oneMinusExpKeTau;

  const extrema = computeIntermittentSteadyStateExtrema(
    params,
    mdBase,
    selectedIntervalHours,
    tInfHours > 0 ? tInfHours : null,
  );

  const baseSolution: Omit<TargetPeakTroughSolution, 'derivationTrace'> = {
    status: 'ok',
    errors: [],
    warnings,
    assumptions,
    disclaimer: CLINICAL_DOSING_DISCLAIMER,
    targetPeak: peakQty,
    targetTrough: troughQty,
    tauMax: tauMaxQty,
    suggestedInterval: suggestedQty,
    selectedInterval: selectedIntervalQty,
    usingSuggestedInterval: !hasCustomInterval,
    infusionDuration: tInfQty,
    maintenanceDose: makeQuantity(mdBase, du.dose.fromBase(mdBase), du.dose.label),
    maintenanceDoseMin: makeQuantity(mdMinBase, du.dose.fromBase(mdMinBase), du.dose.label),
    maintenanceDoseMax: makeQuantity(mdMaxBase, du.dose.fromBase(mdMaxBase), du.dose.label),
    loadingDose: makeQuantity(ldBase, du.dose.fromBase(ldBase), du.dose.label),
    includeLoadingDose: query.includeLoadingDose,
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
    predictedSteadyStateAvg: makeQuantity(
      extrema.avgBase,
      du.concentration.fromBase(extrema.avgBase),
      du.concentration.label,
    ),
    timeToSteadyStateMin: makeQuantity(tSsMinBase, du.time.fromBase(tSsMinBase), du.time.label),
    timeToSteadyStateMax: makeQuantity(tSsMaxBase, du.time.fromBase(tSsMaxBase), du.time.label),
  };
  return {
    ...baseSolution,
    derivationTrace: buildPeakTroughDerivationTrace(params, baseSolution),
  };
}

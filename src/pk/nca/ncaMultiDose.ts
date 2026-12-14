import { evaluateNcaInterval } from './ncaIntervalEvaluator';
import { buildRawIntervalSpecs, summarizeIntervals } from './ncaIntervalPartition';
import { buildMultiDoseNcaDerivationTrace } from './ncaMultiDoseTrace';
import {
  makeNcaMetric,
  STEADY_STATE_HALF_LIFE_THRESHOLD,
  type ComputeNcaOptions,
  type NcaAccumulationMetrics,
  type NcaMetrics,
  type NcaMultiDoseContext,
  type NcaResult,
  type NcaSteadyStateStatus,
  type NcaWarning,
} from './ncaTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import {
  resolveValidBioavailability,
  type NormalizedProfile,
  type TrapezoidalRule,
} from '../core/types';

export function computeMultiDoseNca(
  normalized: NormalizedProfile,
  rule: TrapezoidalRule,
  options?: ComputeNcaOptions,
): NcaResult {
  const { displayUnits, dosingMode, dosingEvents } = normalized;
  const specs = buildRawIntervalSpecs(normalized);
  const { intervals, defaultIntervalIndex } = summarizeIntervals(normalized, specs);

  const requestedIndex = options?.intervalIndex;
  const activeIntervalIndex =
    dosingMode === 'dosing-history' &&
    requestedIndex !== undefined &&
    requestedIndex !== null &&
    Number.isInteger(requestedIndex) &&
    requestedIndex >= 0 &&
    requestedIndex < specs.length
      ? requestedIndex
      : defaultIntervalIndex;

  const activeSpec = specs[activeIntervalIndex]!;
  const activeSummary = intervals[activeIntervalIndex]!;
  const primaryDose = activeSpec.event;
  const effectiveRoute = primaryDose.route ?? options?.inferredRoute;
  const extravascularRoute = effectiveRoute === 'extravascular';
  const bioavailability = resolveValidBioavailability(primaryDose.bioavailability);
  const apparentParameters = extravascularRoute && bioavailability === null;
  const effectiveDoseMg =
    primaryDose.amountMg * (extravascularRoute ? (bioavailability ?? 1) : 1);

  const firstDoseTimeBase = dosingEvents[0]!.timeHours;
  const elapsedTimeSinceFirstDoseBase = Math.max(0, activeSpec.startTimeBase - firstDoseTimeBase);
  const elapsedTimeSinceFirstDoseDisplay = displayUnits.time.fromBase(elapsedTimeSinceFirstDoseBase);

  const allowPeriodicityInitially =
    dosingMode === 'steady-state-interval' ||
    (activeSpec.index > 0 && Boolean(options?.confirmSteadyState));
  let evaluated = evaluateNcaInterval({
    normalized,
    spec: activeSpec,
    rule,
    effectiveRoute,
    allowSteadyStatePeriodicityAnchor: allowPeriodicityInitially,
  });

  const elapsedHalfLives =
    evaluated.halfLifeBase !== null && evaluated.halfLifeBase > 0
      ? elapsedTimeSinceFirstDoseBase / evaluated.halfLifeBase
      : null;

  let steadyStateStatus: NcaSteadyStateStatus = 'unconfirmed';
  if (dosingMode === 'steady-state-interval') {
    steadyStateStatus = 'declared-mode';
  } else if (activeSpec.index > 0 && options?.confirmSteadyState) {
    steadyStateStatus = 'user-confirmed';
  } else if (
    activeSpec.index > 0 &&
    elapsedHalfLives !== null &&
    elapsedHalfLives >= STEADY_STATE_HALF_LIFE_THRESHOLD - 1e-9
  ) {
    steadyStateStatus = 'elapsed-5-half-lives';
  }
  const steadyStateConfirmed = steadyStateStatus !== 'unconfirmed';

  const missingIntervalStartAnchor =
    evaluated.segments.length > 0 &&
    evaluated.segments[0]!.tStartBase > activeSpec.startTimeBase;
  if (
    steadyStateConfirmed &&
    !allowPeriodicityInitially &&
    activeSpec.index > 0 &&
    missingIntervalStartAnchor
  ) {
    evaluated = evaluateNcaInterval({
      normalized,
      spec: activeSpec,
      rule,
      effectiveRoute,
      allowSteadyStatePeriodicityAnchor: true,
    });
  }

  const warnings: NcaWarning[] = [...evaluated.warnings];
  if (!steadyStateConfirmed) {
    const reason =
      activeSpec.index === 0
        ? `Dose 1 (${activeSummary.label}) is a non-steady-state interval; D / AUC₀→τ is not equal to CLss.`
        : elapsedHalfLives !== null
          ? `Elapsed time before ${activeSummary.label} (${formatDisplayNumber(elapsedTimeSinceFirstDoseDisplay)} ${displayUnits.time.label} ≈ ${elapsedHalfLives.toFixed(1)} t½) is below the ≥ 5 t½ steady-state threshold.`
          : `Steady state cannot be verified automatically for ${activeSummary.label} (elapsed time ≥ 5 t½ unconfirmed).`;
    warnings.push({
      code: 'STEADY_STATE_UNCONFIRMED_CLSS',
      severity: 'warning',
      message: `${reason} ${apparentParameters ? 'CLss/F' : 'CLss'} is withheld unless steady state is confirmed.`,
    });
  }

  const aucTauBase = evaluated.aucTauBase;
  const cAvgBase =
    aucTauBase !== null && activeSpec.tauBase > 0 ? aucTauBase / activeSpec.tauBase : null;
  const ptfBase =
    evaluated.cMaxBase !== null &&
    evaluated.cMinBase !== null &&
    cAvgBase !== null &&
    cAvgBase > 0
      ? ((evaluated.cMaxBase - evaluated.cMinBase) / cAvgBase) * 100
      : null;
  const swingBase =
    evaluated.cMaxBase !== null && evaluated.cMinBase !== null && evaluated.cMinBase > 0
      ? ((evaluated.cMaxBase - evaluated.cMinBase) / evaluated.cMinBase) * 100
      : null;

  const clSsBase =
    steadyStateConfirmed && aucTauBase !== null && aucTauBase > 0
      ? effectiveDoseMg / aucTauBase
      : null;
  const vzSsBase =
    clSsBase !== null && evaluated.lambdaZBase !== null && evaluated.lambdaZBase > 0
      ? clSsBase / evaluated.lambdaZBase
      : null;

  let accumulation: NcaAccumulationMetrics | null = null;
  if (dosingMode === 'dosing-history' && activeSpec.index > 0 && intervals[0]!.sampled) {
    const dose1Eval = evaluateNcaInterval({
      normalized,
      spec: specs[0]!,
      rule,
      effectiveRoute,
      allowSteadyStatePeriodicityAnchor: false,
    });
    const racAucBase =
      aucTauBase !== null &&
      aucTauBase > 0 &&
      dose1Eval.aucTauBase !== null &&
      dose1Eval.aucTauBase > 0
        ? aucTauBase / dose1Eval.aucTauBase
        : null;
    const racCMaxBase =
      evaluated.cMaxBase !== null &&
      evaluated.cMaxBase > 0 &&
      dose1Eval.cMaxBase !== null &&
      dose1Eval.cMaxBase > 0
        ? evaluated.cMaxBase / dose1Eval.cMaxBase
        : null;

    if (racAucBase !== null || racCMaxBase !== null) {
      const dose1Amount = specs[0]!.event.amountMg;
      const doseMismatch =
        Math.abs(activeSpec.event.amountMg - dose1Amount) > 1e-9 * Math.max(1, dose1Amount);
      accumulation = {
        referenceIntervalIndex: 0,
        targetIntervalIndex: activeSpec.index,
        referenceAucTauBase: dose1Eval.aucTauBase,
        referenceAucTauDisplay:
          dose1Eval.aucTauBase !== null ? displayUnits.auc.fromBase(dose1Eval.aucTauBase) : null,
        referenceCMaxBase: dose1Eval.cMaxBase,
        referenceCMaxDisplay:
          dose1Eval.cMaxBase !== null
            ? displayUnits.concentration.fromBase(dose1Eval.cMaxBase)
            : null,
        racAuc: makeNcaMetric(racAucBase, (v) => v, ''),
        racCMax: makeNcaMetric(racCMaxBase, (v) => v, ''),
        doseMismatch,
      };
    }
  }

  const metrics: NcaMetrics = {
    cMax: makeNcaMetric(evaluated.cMaxBase, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    tMax: makeNcaMetric(evaluated.tMaxRelBase, displayUnits.time.fromBase, displayUnits.time.label),
    cLast: makeNcaMetric(evaluated.cLastBase, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    tLast: makeNcaMetric(evaluated.tLastRelBase, displayUnits.time.fromBase, displayUnits.time.label),
    aucLast: makeNcaMetric(evaluated.aucLastBase, displayUnits.auc.fromBase, displayUnits.auc.label),
    aucInf: makeNcaMetric(null, displayUnits.auc.fromBase, displayUnits.auc.label),
    percentAucExtrap: makeNcaMetric(null, (v) => v, '%'),
    aumcLast: makeNcaMetric(evaluated.aumcLastBase, displayUnits.aumc.fromBase, displayUnits.aumc.label),
    aumcInf: makeNcaMetric(null, displayUnits.aumc.fromBase, displayUnits.aumc.label),
    mrt: makeNcaMetric(null, displayUnits.time.fromBase, displayUnits.time.label),
    lambdaZ: makeNcaMetric(evaluated.lambdaZBase, displayUnits.rateConstant.fromBase, displayUnits.rateConstant.label),
    halfLife: makeNcaMetric(evaluated.halfLifeBase, displayUnits.halfLife.fromBase, displayUnits.halfLife.label),
    cl: makeNcaMetric(clSsBase, displayUnits.clearance.fromBase, displayUnits.clearance.label),
    vz: makeNcaMetric(vzSsBase, displayUnits.volume.fromBase, displayUnits.volume.label),
    vss: makeNcaMetric(null, displayUnits.volume.fromBase, displayUnits.volume.label),
    aucTau: makeNcaMetric(aucTauBase, displayUnits.auc.fromBase, displayUnits.auc.label),
    aumcTau: makeNcaMetric(evaluated.aumcTauBase, displayUnits.aumc.fromBase, displayUnits.aumc.label),
    cMin: makeNcaMetric(evaluated.cMinBase, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    cTrough: makeNcaMetric(evaluated.cTroughBase, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    cAvg: makeNcaMetric(cAvgBase, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    ptf: makeNcaMetric(ptfBase, (v) => v, '%'),
    swing: makeNcaMetric(swingBase, (v) => v, '%'),
    clSs: makeNcaMetric(clSsBase, displayUnits.clearance.fromBase, displayUnits.clearance.label),
    vzSs: makeNcaMetric(vzSsBase, displayUnits.volume.fromBase, displayUnits.volume.label),
    racAuc: accumulation?.racAuc ?? makeNcaMetric(null, (v) => v, ''),
    racCMax: accumulation?.racCMax ?? makeNcaMetric(null, (v) => v, ''),
  };

  const c0BackExtrapolatedDisplay =
    evaluated.c0BackExtrapolatedBase !== null
      ? displayUnits.concentration.fromBase(evaluated.c0BackExtrapolatedBase)
      : null;
  const cTauDisplay =
    evaluated.cTauBase !== null ? displayUnits.concentration.fromBase(evaluated.cTauBase) : null;
  const steadyStatePeriodicityAnchorDisplay =
    evaluated.steadyStatePeriodicityAnchorBase !== null
      ? displayUnits.concentration.fromBase(evaluated.steadyStatePeriodicityAnchorBase)
      : null;

  const sampledIntervals = intervals.filter((iv) => iv.sampled);
  const multiDose: NcaMultiDoseContext = {
    mode: dosingMode === 'steady-state-interval' ? 'steady-state-interval' : 'dosing-history',
    intervals,
    sampledIntervals: sampledIntervals.length > 0 ? sampledIntervals : [activeSummary],
    activeIntervalIndex,
    defaultIntervalIndex,
    activeInterval: activeSummary,
    tauBoundaryMethod: evaluated.tauBoundaryMethod,
    cTauBase: evaluated.cTauBase,
    cTauDisplay,
    troughSource: evaluated.troughSource,
    steadyStateStatus,
    steadyStateConfirmed,
    elapsedTimeSinceFirstDoseBase,
    elapsedTimeSinceFirstDoseDisplay,
    elapsedHalfLives,
    steadyStateThresholdHalfLives: STEADY_STATE_HALF_LIFE_THRESHOLD,
    accumulation,
    activeIntervalObservationIds: evaluated.activeWindowPoints.map((pt) => pt.id),
    activeIntervalTimeRangeDisplay: [activeSummary.startTimeDisplay, activeSummary.endTimeDisplay],
  };

  const derivationTrace = buildMultiDoseNcaDerivationTrace({
    blqPolicy: normalized.blqPolicy,
    trapezoidalRule: rule,
    effectiveRoute,
    multiDose,
    displayUnits,
    rawDoseMg: primaryDose.amountMg,
    effectiveDoseMg,
    bioavailability,
    apparentParameters,
    extravascularRoute,
    c0BackExtrapolatedDisplay,
    firstTwoActiveForC0: evaluated.firstTwoActiveForC0,
    zeroAnchorInserted: evaluated.zeroAnchorInserted,
    steadyStatePeriodicityAnchorDisplay,
    terminalPhase: evaluated.terminalPhase,
    segments: evaluated.segments,
    metrics,
  });

  return {
    analysisMode: multiDose.mode,
    multiDose,
    trapezoidalRule: rule,
    apparentParameters,
    extravascularRoute,
    infusionMrtAdjusted: false,
    c0BackExtrapolatedBase: evaluated.c0BackExtrapolatedBase,
    c0BackExtrapolatedDisplay,
    zeroAnchorInserted: evaluated.zeroAnchorInserted,
    terminalPhase: evaluated.terminalPhase,
    segments: evaluated.segments,
    metrics,
    warnings,
    derivationTrace,
  };
}

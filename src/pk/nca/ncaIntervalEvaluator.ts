import { areTimesEqual } from '../profile/dosingHistory';
import {
  collectIntervalObservations,
  computeIntervalExtrema,
  resolveIntervalTrough,
  type RawIntervalSpec,
} from './ncaIntervalPartition';
import {
  backExtrapolateIvBolusC0,
  extrapolateConcentrationToTime,
  integrateTrapezoidalSegment,
  interpolateConcentrationAtTime,
} from './ncaTrapezoidal';
import {
  type NcaTauBoundaryMethod,
  type NcaTroughSource,
  type NcaWarning,
  type TrapezoidalSegment,
} from './ncaTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import { toQuantifiablePoint, type QuantifiablePoint } from '../profile/observation';
import { selectTerminalPhase, type TerminalPhaseResult } from './terminalPhase';
import {
  type AdministrationRoute,
  type NormalizedProfile,
  type TrapezoidalRule,
} from '../core/types';

export interface EvaluatedInterval {
  readonly spec: RawIntervalSpec;
  readonly activeWindowPoints: readonly QuantifiablePoint[];
  readonly cMaxBase: number | null;
  readonly tMaxAbsBase: number | null;
  readonly tMaxRelBase: number | null;
  readonly cMinBase: number | null;
  readonly cLastBase: number | null;
  readonly tLastRelBase: number | null;
  readonly cTroughBase: number | null;
  readonly troughSource: NcaTroughSource;
  readonly c0BackExtrapolatedBase: number | null;
  readonly firstTwoActiveForC0: readonly [
    { readonly tDisplay: number; readonly cDisplay: number },
    { readonly tDisplay: number; readonly cDisplay: number } | null,
  ] | null;
  readonly zeroAnchorInserted: boolean;
  readonly steadyStatePeriodicityAnchorBase: number | null;
  readonly tauBoundaryMethod: NcaTauBoundaryMethod;
  readonly cTauBase: number | null;
  readonly terminalPhase: TerminalPhaseResult;
  readonly lambdaZBase: number | null;
  readonly halfLifeBase: number | null;
  readonly segments: readonly TrapezoidalSegment[];
  readonly aucLastBase: number | null;
  readonly aumcLastBase: number | null;
  readonly aucTauBase: number | null;
  readonly aumcTauBase: number | null;
  readonly warnings: readonly NcaWarning[];
}

export function evaluateNcaInterval(args: {
  readonly normalized: NormalizedProfile;
  readonly spec: RawIntervalSpec;
  readonly rule: TrapezoidalRule;
  readonly effectiveRoute: AdministrationRoute | undefined;
  readonly allowSteadyStatePeriodicityAnchor: boolean;
}): EvaluatedInterval {
  const { normalized, spec, rule, effectiveRoute, allowSteadyStatePeriodicityAnchor } = args;
  const { displayUnits, dosingMode } = normalized;
  const partition = collectIntervalObservations(normalized, spec);
  const extrema = computeIntervalExtrema(partition, spec, dosingMode, effectiveRoute);

  const terminalPoints: QuantifiablePoint[] = [
    ...extrema.activeWindowPoints,
    ...partition.washoutActiveObs.map(toQuantifiablePoint),
  ];
  const { terminalPhase, warnings: termWarnings } = selectTerminalPhase(
    terminalPoints,
    extrema.tMaxAbsBase ?? spec.startTimeBase,
    displayUnits,
  );
  const warnings: NcaWarning[] = [...termWarnings];

  const lambdaZBase =
    terminalPhase.status === 'valid' && terminalPhase.slopeBase !== null
      ? -terminalPhase.slopeBase
      : null;
  const halfLifeBase = lambdaZBase !== null ? Math.LN2 / lambdaZBase : null;

  // Build trapezoidal sequence strictly over [startTimeBase, endTimeBase]
  const trapPoints: Array<{ readonly timeHours: number; readonly concentrationBase: number }> = [];
  if (
    partition.startTroughObs &&
    dosingMode === 'dosing-history' &&
    spec.index > 0 &&
    effectiveRoute !== 'iv-bolus'
  ) {
    trapPoints.push({
      timeHours: partition.startTroughObs.timeHours,
      concentrationBase: partition.startTroughObs.concentrationBase as number,
    });
  }
  for (const obs of partition.windowBlqAndActiveObs) {
    if (
      effectiveRoute === 'iv-bolus' &&
      areTimesEqual(obs.timeHours, spec.startTimeBase) &&
      extrema.isStartPreDoseTrough
    ) {
      continue;
    }
    const conc = obs.blqDisposition === 'blq-zero-for-auc' ? 0 : (obs.concentrationBase as number);
    trapPoints.push({ timeHours: obs.timeHours, concentrationBase: conc });
  }

  const hasExplicitOmittedStart = normalized.observations.some(
    (obs) =>
      areTimesEqual(obs.timeHours, spec.startTimeBase) &&
      !partition.startTroughBlqZero &&
      (obs.blqDisposition === 'blq-omitted' || obs.blqDisposition === 'excluded'),
  );

  let c0BackExtrapolatedBase: number | null = null;
  let firstTwoActiveForC0: EvaluatedInterval['firstTwoActiveForC0'] = null;
  let zeroAnchorInserted = false;
  let steadyStatePeriodicityAnchorBase: number | null = null;

  const startsAfterOrigin =
    trapPoints.length > 0 &&
    trapPoints[0]!.timeHours > spec.startTimeBase &&
    !areTimesEqual(trapPoints[0]!.timeHours, spec.startTimeBase);

  if (startsAfterOrigin && !hasExplicitOmittedStart) {
    const firstPostDose = extrema.strictlyPostDoseActive[0];
    const hasPreTmaxBlqZero = trapPoints[0]!.concentrationBase === 0;
    const isIvBolusShape =
      effectiveRoute === 'iv-bolus' ||
      (effectiveRoute === undefined &&
        !hasPreTmaxBlqZero &&
        partition.startTroughObs === null &&
        !partition.startTroughBlqZero &&
        firstPostDose !== undefined &&
        extrema.tMaxAbsBase !== null &&
        areTimesEqual(extrema.tMaxAbsBase, firstPostDose.timeHours));

    if (isIvBolusShape && firstPostDose) {
      const p2 = extrema.strictlyPostDoseActive[1];
      c0BackExtrapolatedBase = backExtrapolateIvBolusC0(firstPostDose, p2, spec.startTimeBase);
      firstTwoActiveForC0 = [
        {
          tDisplay: displayUnits.time.fromBase(firstPostDose.timeHours),
          cDisplay: displayUnits.concentration.fromBase(firstPostDose.concentrationBase),
        },
        p2
          ? {
              tDisplay: displayUnits.time.fromBase(p2.timeHours),
              cDisplay: displayUnits.concentration.fromBase(p2.concentrationBase),
            }
          : null,
      ];
      trapPoints.unshift({
        timeHours: spec.startTimeBase,
        concentrationBase: c0BackExtrapolatedBase,
      });
    } else if (
      (dosingMode === 'dosing-history' && spec.index === 0) ||
      partition.startTroughBlqZero
    ) {
      zeroAnchorInserted = true;
      trapPoints.unshift({ timeHours: spec.startTimeBase, concentrationBase: 0 });
    }
  }

  let tauBoundaryMethod: NcaTauBoundaryMethod = 'unavailable';
  let cTauBase: number | null = null;
  let appendedTauClosingSegment = false;

  const lastTrap = trapPoints.length > 0 ? trapPoints[trapPoints.length - 1]! : null;
  if (lastTrap && areTimesEqual(lastTrap.timeHours, spec.endTimeBase)) {
    tauBoundaryMethod = 'observed';
    cTauBase = lastTrap.concentrationBase;
  } else if (lastTrap && partition.washoutActiveObs.length > 0) {
    const nextWashout = partition.washoutActiveObs[0]!;
    cTauBase = interpolateConcentrationAtTime(
      lastTrap.timeHours,
      lastTrap.concentrationBase,
      nextWashout.timeHours,
      nextWashout.concentrationBase as number,
      spec.endTimeBase,
      rule,
    );
    trapPoints.push({ timeHours: spec.endTimeBase, concentrationBase: cTauBase });
    tauBoundaryMethod = 'interpolated';
    appendedTauClosingSegment = true;
  } else if (lastTrap && lastTrap.timeHours < spec.endTimeBase) {
    if (lambdaZBase !== null && lambdaZBase > 0 && lastTrap.concentrationBase > 0) {
      cTauBase = extrapolateConcentrationToTime(
        lastTrap.timeHours,
        lastTrap.concentrationBase,
        spec.endTimeBase,
        lambdaZBase,
      );
      trapPoints.push({ timeHours: spec.endTimeBase, concentrationBase: cTauBase });
      tauBoundaryMethod = 'extrapolated';
      appendedTauClosingSegment = true;
    } else {
      tauBoundaryMethod = 'unavailable';
      const tLastDisp =
        extrema.tLastRelBase !== null
          ? formatDisplayNumber(displayUnits.time.fromBase(extrema.tLastRelBase))
          : '—';
      const tauDisp = formatDisplayNumber(displayUnits.time.fromBase(spec.tauBase));
      warnings.push({
        code: 'TAU_EXTRAPOLATION_LAMBDA_Z_UNAVAILABLE',
        severity: 'warning',
        message: `Last quantifiable Observation in ${spec.label} (Tlast = ${tLastDisp} < τ = ${tauDisp} ${displayUnits.time.label}) requires λz extrapolation to exact τ, but Terminal Phase λz is unavailable; AUC₀→τ, Cavg, %PTF, and CLss cannot be computed.`,
      });
    }
  }

  // Non-bolus start boundary when t = t_start is still missing:
  // 1) Confirmed steady state: periodicity C(t_start) = C(t_end)
  // 2) Non-steady-state later interval with prior-interval observation & λz: extrapolate C(t_start^-)
  // 3) Otherwise warn explicitly instead of silently understating AUC0->tau
  const stillStartsAfterOrigin =
    trapPoints.length > 0 &&
    trapPoints[0]!.timeHours > spec.startTimeBase &&
    !areTimesEqual(trapPoints[0]!.timeHours, spec.startTimeBase);

  if (stillStartsAfterOrigin && !hasExplicitOmittedStart) {
    if (allowSteadyStatePeriodicityAnchor && cTauBase !== null && cTauBase > 0) {
      steadyStatePeriodicityAnchorBase = cTauBase;
      trapPoints.unshift({ timeHours: spec.startTimeBase, concentrationBase: cTauBase });
    } else if (
      dosingMode === 'dosing-history' &&
      spec.index > 0 &&
      partition.previousIntervalLastActive &&
      partition.previousIntervalLastActive.concentrationBase !== null &&
      lambdaZBase !== null &&
      lambdaZBase > 0
    ) {
      const extrapolatedStart = extrapolateConcentrationToTime(
        partition.previousIntervalLastActive.timeHours,
        partition.previousIntervalLastActive.concentrationBase,
        spec.startTimeBase,
        lambdaZBase,
      );
      trapPoints.unshift({ timeHours: spec.startTimeBase, concentrationBase: extrapolatedStart });
    } else if (dosingMode === 'dosing-history' && spec.index > 0) {
      const tStartDisp = formatDisplayNumber(displayUnits.time.fromBase(spec.startTimeBase));
      const tFirstDisp = formatDisplayNumber(displayUnits.time.fromBase(trapPoints[0]!.timeHours));
      warnings.push({
        code: 'MISSING_INTERVAL_START_TROUGH',
        severity: 'warning',
        message: `No pre-dose trough Observation recorded at ${spec.label} start (t = ${tStartDisp} ${displayUnits.time.label}); trapezoidal integration starts at t = ${tFirstDisp} ${displayUnits.time.label} and may understate AUC₀→τ unless steady state is confirmed or a pre-dose trough is added.`,
      });
    }
  }

  const segments: TrapezoidalSegment[] = [];
  let aucTotalBase = 0;
  let aumcTotalBase = 0;
  let aucLastBase = 0;
  let aumcLastBase = 0;

  for (let i = 0; i < trapPoints.length - 1; i += 1) {
    const p1 = trapPoints[i]!;
    const p2 = trapPoints[i + 1]!;
    const segment = integrateTrapezoidalSegment(
      p1.timeHours,
      p1.concentrationBase,
      p2.timeHours,
      p2.concentrationBase,
      rule,
      displayUnits,
      spec.startTimeBase,
    );
    segments.push(segment);
    aucTotalBase += segment.aucBase;
    aumcTotalBase += segment.aumcBase;
    const isClosingExtrapOrInterp = appendedTauClosingSegment && i === trapPoints.length - 2;
    if (!isClosingExtrapOrInterp) {
      aucLastBase += segment.aucBase;
      aumcLastBase += segment.aumcBase;
    }
  }

  const hasValidAucTau = tauBoundaryMethod !== 'unavailable' && segments.length > 0;
  const aucTauBase = hasValidAucTau ? aucTotalBase : null;
  const aumcTauBase = hasValidAucTau ? aumcTotalBase : null;
  const { cTroughBase, troughSource } = resolveIntervalTrough(
    partition,
    tauBoundaryMethod,
    cTauBase,
  );

  return {
    spec,
    activeWindowPoints: extrema.activeWindowPoints,
    cMaxBase: extrema.cMaxBase,
    tMaxAbsBase: extrema.tMaxAbsBase,
    tMaxRelBase: extrema.tMaxRelBase,
    cMinBase: extrema.cMinBase,
    cLastBase: extrema.cLastBase,
    tLastRelBase: extrema.tLastRelBase,
    cTroughBase,
    troughSource,
    c0BackExtrapolatedBase,
    firstTwoActiveForC0,
    zeroAnchorInserted,
    steadyStatePeriodicityAnchorBase,
    tauBoundaryMethod,
    cTauBase,
    terminalPhase,
    lambdaZBase,
    halfLifeBase,
    segments,
    aucLastBase: segments.length > 0 ? aucLastBase : null,
    aumcLastBase: segments.length > 0 ? aumcLastBase : null,
    aucTauBase,
    aumcTauBase,
    warnings,
  };
}

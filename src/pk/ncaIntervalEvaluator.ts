import { areTimesEqual } from './dosingHistory';
import {
  collectIntervalObservations,
  toQuantifiablePoint,
  type RawIntervalSpec,
} from './ncaIntervalPartition';
import {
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
import { formatDisplayNumber } from './numericFormat';
import { type QuantifiablePoint } from './observation';
import { selectTerminalPhase, type TerminalPhaseResult } from './terminalPhase';
import {
  type AdministrationRoute,
  type NormalizedProfile,
  type TrapezoidalRule,
} from './types';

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
  const {
    startTroughObs,
    postDoseInWindowObs,
    endTroughObs,
    washoutActiveObs,
    windowBlqAndActiveObs,
  } = collectIntervalObservations(normalized, spec);

  const windowPointMap = new Map<string, QuantifiablePoint>();
  if (startTroughObs) {
    windowPointMap.set(startTroughObs.id, toQuantifiablePoint(startTroughObs));
  }
  for (const obs of postDoseInWindowObs) {
    windowPointMap.set(obs.id, toQuantifiablePoint(obs));
  }
  const activeWindowPoints = [...windowPointMap.values()].sort(
    (a, b) => a.timeHours - b.timeHours,
  );

  const strictlyPostDoseActive = activeWindowPoints.filter(
    (pt) => pt.timeHours > spec.startTimeBase && !areTimesEqual(pt.timeHours, spec.startTimeBase),
  );
  const startPointActive =
    activeWindowPoints.find((pt) => areTimesEqual(pt.timeHours, spec.startTimeBase)) ?? null;
  const isStartPreDoseTrough =
    startPointActive !== null &&
    (dosingMode === 'steady-state-interval' || spec.index > 0) &&
    strictlyPostDoseActive.length > 0 &&
    (effectiveRoute === 'iv-bolus' ||
      strictlyPostDoseActive.some(
        (pt) => pt.concentrationBase > startPointActive.concentrationBase,
      ));

  const cMaxCandidates =
    isStartPreDoseTrough && strictlyPostDoseActive.length > 0
      ? strictlyPostDoseActive
      : activeWindowPoints;

  let cMaxBase: number | null = null;
  let tMaxAbsBase: number | null = null;
  for (const pt of cMaxCandidates) {
    if (cMaxBase === null || pt.concentrationBase > cMaxBase) {
      cMaxBase = pt.concentrationBase;
      tMaxAbsBase = pt.timeHours;
    }
  }
  const tMaxRelBase = tMaxAbsBase !== null ? tMaxAbsBase - spec.startTimeBase : null;

  let cMinBase: number | null = null;
  for (const pt of activeWindowPoints) {
    if (cMinBase === null || pt.concentrationBase < cMinBase) {
      cMinBase = pt.concentrationBase;
    }
  }

  const lastWindowPoint =
    activeWindowPoints.length > 0 ? activeWindowPoints[activeWindowPoints.length - 1]! : null;
  const cLastBase = lastWindowPoint?.concentrationBase ?? null;
  const tLastAbsBase = lastWindowPoint?.timeHours ?? null;
  const tLastRelBase = tLastAbsBase !== null ? tLastAbsBase - spec.startTimeBase : null;

  const terminalPoints: QuantifiablePoint[] = [
    ...activeWindowPoints,
    ...washoutActiveObs.map(toQuantifiablePoint),
  ];
  const { terminalPhase, warnings: termWarnings } = selectTerminalPhase(
    terminalPoints,
    tMaxAbsBase ?? spec.startTimeBase,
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
    startTroughObs &&
    dosingMode === 'dosing-history' &&
    spec.index > 0 &&
    effectiveRoute !== 'iv-bolus'
  ) {
    trapPoints.push({
      timeHours: startTroughObs.timeHours,
      concentrationBase: startTroughObs.concentrationBase as number,
    });
  }
  for (const obs of windowBlqAndActiveObs) {
    if (
      effectiveRoute === 'iv-bolus' &&
      areTimesEqual(obs.timeHours, spec.startTimeBase) &&
      isStartPreDoseTrough
    ) {
      continue;
    }
    const conc = obs.blqDisposition === 'blq-zero-for-auc' ? 0 : (obs.concentrationBase as number);
    trapPoints.push({ timeHours: obs.timeHours, concentrationBase: conc });
  }

  const hasExplicitOmittedStart = normalized.observations.some(
    (obs) =>
      areTimesEqual(obs.timeHours, spec.startTimeBase) &&
      (obs.blqDisposition === 'blq-omitted' || obs.blqDisposition === 'excluded'),
  );

  let c0BackExtrapolatedBase: number | null = null;
  let firstTwoActiveForC0: EvaluatedInterval['firstTwoActiveForC0'] = null;
  let zeroAnchorInserted = false;
  let steadyStatePeriodicityAnchorBase: number | null = null;

  const startsAfterIntervalOrigin =
    trapPoints.length > 0 &&
    trapPoints[0]!.timeHours > spec.startTimeBase &&
    !areTimesEqual(trapPoints[0]!.timeHours, spec.startTimeBase);

  if (startsAfterIntervalOrigin && !hasExplicitOmittedStart) {
    const firstPostDose = strictlyPostDoseActive[0];
    const hasPreTmaxBlqZero = trapPoints[0]!.concentrationBase === 0;
    const isIvBolusShape =
      effectiveRoute === 'iv-bolus' ||
      (effectiveRoute === undefined &&
        !hasPreTmaxBlqZero &&
        startTroughObs === null &&
        firstPostDose !== undefined &&
        tMaxAbsBase !== null &&
        areTimesEqual(tMaxAbsBase, firstPostDose.timeHours));

    if (isIvBolusShape && firstPostDose) {
      const p1 = firstPostDose;
      const p2 = strictlyPostDoseActive[1];
      const dt1 = p1.timeHours - spec.startTimeBase;
      if (p2 && p2.timeHours > p1.timeHours && p2.concentrationBase < p1.concentrationBase) {
        const slope0 = (p2.lnConcBase - p1.lnConcBase) / (p2.timeHours - p1.timeHours);
        c0BackExtrapolatedBase = Math.exp(p1.lnConcBase - slope0 * dt1);
      } else {
        c0BackExtrapolatedBase = p1.concentrationBase;
      }
      firstTwoActiveForC0 = [
        {
          tDisplay: displayUnits.time.fromBase(p1.timeHours),
          cDisplay: displayUnits.concentration.fromBase(p1.concentrationBase),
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
    } else if (dosingMode === 'dosing-history' && spec.index === 0) {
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
  } else if (lastTrap && washoutActiveObs.length > 0) {
    const nextWashout = washoutActiveObs[0]!;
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
        tLastRelBase !== null ? formatDisplayNumber(displayUnits.time.fromBase(tLastRelBase)) : '—';
      const tauDisp = formatDisplayNumber(displayUnits.time.fromBase(spec.tauBase));
      warnings.push({
        code: 'TAU_EXTRAPOLATION_LAMBDA_Z_UNAVAILABLE',
        severity: 'warning',
        message: `Last quantifiable Observation in ${spec.label} (Tlast = ${tLastDisp} < τ = ${tauDisp} ${displayUnits.time.label}) requires λz extrapolation to exact τ, but Terminal Phase λz is unavailable; AUC₀→τ, Cavg, %PTF, and CLss cannot be computed.`,
      });
    }
  }

  const stillStartsAfterOrigin =
    trapPoints.length > 0 &&
    trapPoints[0]!.timeHours > spec.startTimeBase &&
    !areTimesEqual(trapPoints[0]!.timeHours, spec.startTimeBase);
  if (
    stillStartsAfterOrigin &&
    !hasExplicitOmittedStart &&
    allowSteadyStatePeriodicityAnchor &&
    cTauBase !== null &&
    cTauBase > 0
  ) {
    steadyStatePeriodicityAnchorBase = cTauBase;
    trapPoints.unshift({ timeHours: spec.startTimeBase, concentrationBase: cTauBase });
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

  let cTroughBase: number | null = null;
  let troughSource: NcaTroughSource = 'unavailable';
  if (endTroughObs && endTroughObs.concentrationBase !== null) {
    cTroughBase = endTroughObs.concentrationBase;
    troughSource = 'observed-end';
  } else if (startTroughObs && startTroughObs.concentrationBase !== null) {
    cTroughBase = startTroughObs.concentrationBase;
    troughSource = 'observed-start';
  } else if (tauBoundaryMethod === 'interpolated' && cTauBase !== null) {
    cTroughBase = cTauBase;
    troughSource = 'interpolated-end';
  } else if (tauBoundaryMethod === 'extrapolated' && cTauBase !== null) {
    cTroughBase = cTauBase;
    troughSource = 'extrapolated-end';
  }

  return {
    spec,
    activeWindowPoints,
    cMaxBase,
    tMaxAbsBase,
    tMaxRelBase,
    cMinBase,
    cLastBase,
    tLastRelBase,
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

import {
  getCandidateLagTimeBase,
  MIN_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  type ModelCandidateResult,
} from '../compartmental/compartmentalTypes';
import { compareCandidates } from './modelSelection';
import { formatDisplayNumber } from '../core/numericFormat';
import { type PeakSummary } from '../profile/trajectoryPeak';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
  resolveValidSteadyStateInterval,
  type DerivedDisplayUnits,
  type LagTimeMode,
  type NormalizedObservation,
} from '../core/types';

export type LagTimeTriggerReason =
  | 'leading-post-dose-blq'
  | 'delayed-rising-onset'
  | 'manual-include'
  | 'manual-exclude'
  | 'no-onset-delay-evidence'
  | 'not-applicable';

export interface LagTimeEvaluationSummary {
  readonly mode: LagTimeMode;
  readonly candidatesActivated: boolean;
  readonly onsetDelayDetected: boolean;
  readonly triggerReason: LagTimeTriggerReason;
  readonly leadingBlqCount: number;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly lastLeadingBlqTimeDisplay: number | null;
  readonly firstQuantTimeBase: number | null;
  readonly firstQuantTimeDisplay: number | null;
  /** Effective upper lag-time reference bound: t_first,quant (single-dose) or min(Tmax, tau) (steady state). */
  readonly upperBoundBase?: number | null;
  readonly upperBoundDisplay?: number | null;
  readonly rationale: string;
}

export interface LeadingPostDoseBlqInfo {
  readonly count: number;
  readonly lastBlqTimeBase: number | null;
}

/**
 * Inspect normalized observations for positive-time post-dose BLQ/zero Observations
 * occurring strictly after the dose time and strictly before the first quantifiable point.
 * Pre-dose BLQ/zero Observations at t = t_dose (e.g., t = 0) are intentionally excluded.
 */
export function findLeadingPostDoseBlqInfo(
  observations: readonly NormalizedObservation[],
  doseTimeHours: number,
  tFirstQuantBase: number,
): LeadingPostDoseBlqInfo {
  if (!Number.isFinite(tFirstQuantBase) || tFirstQuantBase <= doseTimeHours) {
    return { count: 0, lastBlqTimeBase: null };
  }

  let count = 0;
  let lastBlqTimeBase: number | null = null;

  for (const obs of observations) {
    if (obs.flags.excluded) {
      continue;
    }
    if (obs.timeHours <= doseTimeHours + 1e-12 || obs.timeHours >= tFirstQuantBase - 1e-12) {
      continue;
    }
    const isBlqOrZero =
      obs.flags.blq ||
      obs.blqDisposition === 'blq-zero-for-auc' ||
      obs.blqDisposition === 'blq-omitted' ||
      (obs.concentrationBase !== null && obs.concentrationBase <= 0);
    if (isBlqOrZero) {
      count += 1;
      if (lastBlqTimeBase === null || obs.timeHours > lastBlqTimeBase) {
        lastBlqTimeBase = obs.timeHours;
      }
    }
  }

  return { count, lastBlqTimeBase };
}

/** Minimum t_lag / T_max ratio required to auto-trigger +t_lag without post-dose BLQ observations. */
const MIN_DELAYED_ONSET_TMAX_FRACTION = 0.2;

function computeWeightedRelativeRms(
  candidate: ModelCandidateResult,
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
): number {
  if (candidate.status !== 'fitted' || !candidate.metrics) {
    return Number.POSITIVE_INFINITY;
  }
  let sumWY2 = 0;
  for (let i = 0; i < activePoints.length; i += 1) {
    const wy = sqrtWeights[i]! * activePoints[i]!.concentrationBase;
    sumWY2 += wy * wy;
  }
  return sumWY2 > 0 ? Math.sqrt(candidate.metrics.weightedSse / sumWY2) : 0;
}

/**
 * Determine whether baseline no-lag Extravascular fits leave enough residual error
 * to warrant probing a delayed rising onset without leading positive-time BLQs.
 */
export function selectDelayedOnsetProbeBaseline(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly peak: PeakSummary;
  readonly sqrtWeights: readonly number[];
  readonly baselineCandidates: readonly ModelCandidateResult[];
  readonly steadyStateIntervalHours?: number | null;
}): ModelCandidateResult | null {
  const {
    activePoints,
    peak,
    sqrtWeights,
    baselineCandidates,
    steadyStateIntervalHours = null,
  } = args;
  const isSteadyState = resolveValidSteadyStateInterval(steadyStateIntervalHours) !== null;
  const hasPositiveWindow = isSteadyState ? peak.tMaxBase > 0 : peak.tFirstBase > 0;
  if (
    activePoints.length < MIN_EXTRAVASCULAR_TLAG_OBSERVATIONS ||
    peak.peakIndex < 1 ||
    !hasPositiveWindow
  ) {
    return null;
  }
  const fittedBaseline = baselineCandidates.filter((c) => c.status === 'fitted' && c.metrics);
  if (fittedBaseline.length === 0) {
    return null;
  }
  // If any baseline t_lag = 0 model already fits within 1% weighted RMS, suppress +t_lag cleanly.
  const minRelRms = Math.min(
    ...fittedBaseline.map((c) => computeWeightedRelativeRms(c, activePoints, sqrtWeights)),
  );
  if (minRelRms < 0.01) {
    return null;
  }
  // Rank baseline candidates by AICc/parsimony (preferring identifiable candidates) so small-sample
  // profiles do not pick an over-parameterized 2-Comp baseline with an inflated +t_lag AICc penalty.
  const sorted = [...fittedBaseline].sort(compareCandidates);
  return sorted.find((c) => c.identifiable) ?? sorted[0]!;
}

/**
 * Verify whether the +t_lag counterpart of the best baseline Extravascular model demonstrates
 * genuine delayed-rising-onset evidence (substantive t_lag >= 20% of T_max and clear AICc/SSE gain),
 * avoiding false activation on minor immediate-release tablet dissolution jitter or noise.
 */
export function hasDelayedRisingOnsetEvidence(args: {
  readonly probeCandidate: ModelCandidateResult;
  readonly matchedBaseline: ModelCandidateResult;
  readonly peak: PeakSummary;
  readonly steadyStateIntervalHours?: number | null;
}): boolean {
  const { probeCandidate, matchedBaseline, peak, steadyStateIntervalHours = null } = args;

  if (
    probeCandidate.status !== 'fitted' ||
    !probeCandidate.metrics ||
    matchedBaseline.status !== 'fitted' ||
    !matchedBaseline.metrics
  ) {
    return false;
  }

  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);
  const tLag = getCandidateLagTimeBase(probeCandidate);
  const tBoundRef = tau !== null ? Math.min(peak.tMaxBase, tau) : peak.tFirstBase;
  if (
    tLag === null ||
    !(tBoundRef > 0) ||
    !(peak.tMaxBase > 0) ||
    tLag < 0.05 * tBoundRef ||
    tLag > 0.995 * tBoundRef ||
    tLag < MIN_DELAYED_ONSET_TMAX_FRACTION * peak.tMaxBase
  ) {
    return false;
  }

  const sseReduced = probeCandidate.metrics.weightedSse <= matchedBaseline.metrics.weightedSse * 0.5;
  const aiccImproved =
    probeCandidate.metrics.aicc !== null && matchedBaseline.metrics.aicc !== null
      ? probeCandidate.metrics.aicc <= matchedBaseline.metrics.aicc - 2.0
      : sseReduced;

  return sseReduced && aiccImproved;
}

export function buildNotApplicableLagSummary(mode: LagTimeMode): LagTimeEvaluationSummary {
  return {
    mode,
    candidatesActivated: false,
    onsetDelayDetected: false,
    triggerReason: 'not-applicable',
    leadingBlqCount: 0,
    lastLeadingBlqTimeBase: null,
    lastLeadingBlqTimeDisplay: null,
    firstQuantTimeBase: null,
    firstQuantTimeDisplay: null,
    upperBoundBase: null,
    upperBoundDisplay: null,
    rationale: 'Absorption Lag Time (t_lag) applies only to Extravascular Structural Models.',
  };
}

export function buildExtravascularLagSummary(args: {
  readonly mode: LagTimeMode;
  readonly leadingBlq: LeadingPostDoseBlqInfo;
  readonly delayedRisingDetected: boolean;
  readonly tFirstQuantBase: number;
  readonly tMaxBase?: number;
  readonly steadyStateIntervalHours?: number | null;
  readonly displayUnits: DerivedDisplayUnits;
}): LagTimeEvaluationSummary {
  const {
    mode,
    leadingBlq,
    delayedRisingDetected,
    tFirstQuantBase,
    tMaxBase,
    steadyStateIntervalHours = null,
    displayUnits,
  } = args;
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);
  const tUnit = displayUnits.time.label;
  const firstQuantTimeDisplay = displayUnits.time.fromBase(tFirstQuantBase);
  const upperBoundBase =
    tau !== null ? Math.min(tMaxBase ?? tFirstQuantBase, tau) : tFirstQuantBase;
  const upperBoundDisplay = displayUnits.time.fromBase(upperBoundBase);
  const lastLeadingBlqTimeDisplay =
    leadingBlq.lastBlqTimeBase !== null
      ? displayUnits.time.fromBase(leadingBlq.lastBlqTimeBase)
      : null;

  const hasLeadingBlq = leadingBlq.count > 0;
  const onsetDelayDetected = hasLeadingBlq || delayedRisingDetected;
  const firstQuantStr = `${formatDisplayNumber(firstQuantTimeDisplay)} ${tUnit}`;
  const upperBoundStr = `${formatDisplayNumber(upperBoundDisplay)} ${tUnit}`;
  const boundRefLabel = tau !== null ? 'min(Tmax, τ)' : 't_first,quant';

  if (mode === 'include') {
    const evidenceSuffix = hasLeadingBlq
      ? ` (${leadingBlq.count} post-dose BLQ/zero Observation${leadingBlq.count === 1 ? '' : 's'} before t_first,quant = ${firstQuantStr})`
      : delayedRisingDetected
        ? ' (delayed rising onset also detected)'
        : '';
    const ssSuffix = tau !== null ? ' with wrapped prior-dose carryover on [0, τ]' : '';
    return {
      mode,
      candidatesActivated: true,
      onsetDelayDetected,
      triggerReason: 'manual-include',
      leadingBlqCount: leadingBlq.count,
      lastLeadingBlqTimeBase: leadingBlq.lastBlqTimeBase,
      lastLeadingBlqTimeDisplay,
      firstQuantTimeBase: tFirstQuantBase,
      firstQuantTimeDisplay,
      upperBoundBase,
      upperBoundDisplay,
      rationale: `Manual override (Include): +t_lag Extravascular candidates forced active with 0 ≤ t_lag < ${upperBoundStr}${ssSuffix}${evidenceSuffix}.`,
    };
  }

  if (mode === 'exclude') {
    return {
      mode,
      candidatesActivated: false,
      onsetDelayDetected,
      triggerReason: 'manual-exclude',
      leadingBlqCount: leadingBlq.count,
      lastLeadingBlqTimeBase: leadingBlq.lastBlqTimeBase,
      lastLeadingBlqTimeDisplay,
      firstQuantTimeBase: tFirstQuantBase,
      firstQuantTimeDisplay,
      upperBoundBase,
      upperBoundDisplay,
      rationale:
        'Manual override (Exclude): +t_lag Extravascular candidates suppressed (forcing t_lag = 0 baseline).',
    };
  }

  if (hasLeadingBlq) {
    const lastBlqStr =
      lastLeadingBlqTimeDisplay !== null
        ? `${formatDisplayNumber(lastLeadingBlqTimeDisplay)} ${tUnit}`
        : firstQuantStr;
    return {
      mode,
      candidatesActivated: true,
      onsetDelayDetected: true,
      triggerReason: 'leading-post-dose-blq',
      leadingBlqCount: leadingBlq.count,
      lastLeadingBlqTimeBase: leadingBlq.lastBlqTimeBase,
      lastLeadingBlqTimeDisplay,
      firstQuantTimeBase: tFirstQuantBase,
      firstQuantTimeDisplay,
      upperBoundBase,
      upperBoundDisplay,
      rationale: `Auto-activated +t_lag candidates: detected ${leadingBlq.count} positive-time post-dose BLQ/zero Observation${leadingBlq.count === 1 ? '' : 's'} (latest at ${lastBlqStr}) prior to first quantifiable concentration at t_first,quant = ${firstQuantStr}.`,
    };
  }

  if (delayedRisingDetected) {
    return {
      mode,
      candidatesActivated: true,
      onsetDelayDetected: true,
      triggerReason: 'delayed-rising-onset',
      leadingBlqCount: 0,
      lastLeadingBlqTimeBase: null,
      lastLeadingBlqTimeDisplay: null,
      firstQuantTimeBase: tFirstQuantBase,
      firstQuantTimeDisplay,
      upperBoundBase,
      upperBoundDisplay,
      rationale:
        tau !== null
          ? `Auto-activated +t_lag candidates: delayed steady-state absorption onset / pre-peak carryover nadir detected within 0 ≤ t_lag < ${upperBoundStr} (${boundRefLabel}) where a positive t_lag seed substantially improves weighted fit.`
          : `Auto-activated +t_lag candidates: delayed rising onset detected prior to t_first,quant = ${firstQuantStr} where a positive t_lag seed substantially improves weighted fit.`,
    };
  }

  return {
    mode,
    candidatesActivated: false,
    onsetDelayDetected: false,
    triggerReason: 'no-onset-delay-evidence',
    leadingBlqCount: 0,
    lastLeadingBlqTimeBase: null,
    lastLeadingBlqTimeDisplay: null,
    firstQuantTimeBase: tFirstQuantBase,
    firstQuantTimeDisplay,
    upperBoundBase,
    upperBoundDisplay,
    rationale:
      tau !== null
        ? `Auto-suppressed +t_lag candidates (t_lag = 0 baseline): no steady-state delayed onset or carryover nadir evidence within 0 ≤ t_lag < ${upperBoundStr} (${boundRefLabel}).`
        : `Auto-suppressed +t_lag candidates (t_lag = 0 baseline): no post-dose BLQ/zero lag window or delayed rising onset evidence before t_first,quant = ${firstQuantStr}.`,
  };
}

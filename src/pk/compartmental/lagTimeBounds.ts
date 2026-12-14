import { type ModelWarning } from './compartmentalTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import { wrapSteadyStateLagTime } from '../kinetics/steadyStateMath';
import {
  findRegimenDoseIndexBefore,
  type LinearDosingRegimen,
  type RegimenDose,
} from '../kinetics/dosingRegimen';
import { summarizeTrajectoryPeak } from '../profile/trajectoryPeak';
import { type QuantifiablePoint, type TerminalPhaseResult } from '../nca/terminalPhase';
import { type DerivedDisplayUnits } from '../core/types';

/** Strict upper-bound margin ensuring t_lag < t_first,quant during optimization. */
export const LAG_TIME_UPPER_BOUND_FACTOR = 1 - 1e-4;
/** Lower boundary-collapse threshold (fraction of t_first,quant) below which t_lag is indistinguishable from 0. */
const LAG_TIME_ZERO_COLLAPSE_FRACTION = 1e-4;
/** Upper boundary-pinning threshold (fraction of t_first,quant) above which t_lag hits t_first,quant. */
const LAG_TIME_UPPER_PIN_FRACTION = 0.999;

/** Strict upper optimization bound for t_lag in [0, t_first,quant). */
export function getLagTimeUpperBound(tFirstQuantBase: number): number {
  if (!Number.isFinite(tFirstQuantBase) || tFirstQuantBase <= 0) {
    return 0;
  }
  return tFirstQuantBase * LAG_TIME_UPPER_BOUND_FACTOR;
}

/** Shift active quantifiable points left by tLagBase for shifted-origin seeding. */
export function shiftPointsByLag(
  activePoints: readonly QuantifiablePoint[],
  tLagBase: number,
): readonly QuantifiablePoint[] {
  if (!(tLagBase > 0)) {
    return activePoints;
  }
  return activePoints.map((pt) => ({
    ...pt,
    timeHours: Math.max(pt.timeHours - tLagBase, 1e-9),
  }));
}

/**
 * Shift a TerminalPhaseResult left by tLagBase so Stage-1 double Feathering on time-shifted
 * observations evaluates the exact shifted terminal intercept ln(C) = (a + slope * t_lag) + slope * tau.
 */
export function shiftTerminalPhaseByLag(
  terminalPhase: TerminalPhaseResult,
  tLagBase: number,
  displayUnits: DerivedDisplayUnits,
): TerminalPhaseResult {
  if (
    !(tLagBase > 0) ||
    terminalPhase.status !== 'valid' ||
    terminalPhase.slopeBase === null ||
    terminalPhase.interceptBase === null
  ) {
    return terminalPhase;
  }

  const tLagDisp = displayUnits.time.fromBase(tLagBase);
  const shiftedInterceptBase = terminalPhase.interceptBase + terminalPhase.slopeBase * tLagBase;
  const shiftedRangeBase: readonly [number, number] | null = terminalPhase.timeRangeBase
    ? [
        Math.max(terminalPhase.timeRangeBase[0] - tLagBase, 0),
        Math.max(terminalPhase.timeRangeBase[1] - tLagBase, 0),
      ]
    : null;
  const shiftedRangeDisplay: readonly [number, number] | null = terminalPhase.timeRangeDisplay
    ? [
        Math.max(terminalPhase.timeRangeDisplay[0] - tLagDisp, 0),
        Math.max(terminalPhase.timeRangeDisplay[1] - tLagDisp, 0),
      ]
    : null;
  const shiftedRegressionDisplay = terminalPhase.regressionDisplay
    ? {
        ...terminalPhase.regressionDisplay,
        interceptLn:
          terminalPhase.regressionDisplay.interceptLn -
          terminalPhase.regressionDisplay.lambdaZ * tLagDisp,
        tStart: Math.max(terminalPhase.regressionDisplay.tStart - tLagDisp, 0),
        tEnd: Math.max(terminalPhase.regressionDisplay.tEnd - tLagDisp, 0),
      }
    : null;

  return {
    ...terminalPhase,
    interceptBase: shiftedInterceptBase,
    timeRangeBase: shiftedRangeBase,
    timeRangeDisplay: shiftedRangeDisplay,
    regressionDisplay: shiftedRegressionDisplay,
  };
}

/**
 * Wrap steady-state observations by (t - t_lag) mod tau and sort by wrapped time,
 * transforming a lagged steady-state profile into an exact unlagged steady-state profile on [0, tau].
 * Keeps parallel sqrtWeights aligned with the re-ordered observations.
 */
export function wrapPointsWithWeightsBySteadyStateLag(
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
  tLagBase: number,
  tauBase: number,
): { readonly activePoints: readonly QuantifiablePoint[]; readonly sqrtWeights: readonly number[] } {
  if (!(tLagBase > 0) || !(tauBase > 0)) {
    return { activePoints, sqrtWeights };
  }
  const paired = activePoints
    .map((pt, index) => ({
      point: {
        ...pt,
        timeHours: wrapSteadyStateLagTime(pt.timeHours, tauBase, tLagBase),
      },
      sqrtWeight: sqrtWeights[index] ?? 1,
      index,
    }))
    .sort((a, b) => a.point.timeHours - b.point.timeHours || a.index - b.index);
  return {
    activePoints: paired.map((entry) => entry.point),
    sqrtWeights: paired.map((entry) => entry.sqrtWeight),
  };
}

/**
 * Wrap steady-state observations by (t - t_lag) mod tau and sort by wrapped time,
 * transforming a lagged steady-state profile into an exact unlagged steady-state profile on [0, tau].
 */
export function wrapPointsBySteadyStateLag(
  activePoints: readonly QuantifiablePoint[],
  tLagBase: number,
  tauBase: number,
): readonly QuantifiablePoint[] {
  return wrapPointsWithWeightsBySteadyStateLag(
    activePoints,
    activePoints.map(() => 1),
    tLagBase,
    tauBase,
  ).activePoints;
}

/**
 * Deterministic starting seeds for steady-state Absorption Lag Time in (0, tMax):
 * detects any pre-peak carryover nadir (where concentration declines during [0, t_lag] before rising)
 * and combines it with deterministic fractions of Tmax.
 */
export function buildSteadyStateLagTimeSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly tMaxBase: number;
  readonly tauBase: number;
  readonly hintTLagBase?: number | null;
  readonly maxSeeds?: number;
}): readonly number[] {
  const { activePoints, tMaxBase, tauBase, hintTLagBase = null, maxSeeds = 5 } = args;
  const boundRef = Math.min(tMaxBase, tauBase);
  const upper = getLagTimeUpperBound(boundRef);
  if (!(upper > 0)) {
    return [];
  }

  const minSeed = Math.max(1e-4 * boundRef, 1e-6);
  const maxSeed = upper * 0.985;
  const raw: number[] = [];

  const pushClamped = (val: number | null | undefined) => {
    if (val === null || val === undefined || !Number.isFinite(val)) {
      return;
    }
    const clamped = Math.min(maxSeed, Math.max(minSeed, val));
    if (raw.every((existing) => Math.abs(existing - clamped) > 1e-3 * boundRef)) {
      raw.push(clamped);
    }
  };

  if (hintTLagBase !== null && hintTLagBase > minSeed && hintTLagBase < upper) {
    pushClamped(hintTLagBase);
  }

  // Locate pre-peak nadir (minimum concentration before Tmax) where carryover ends and absorption starts
  const prePeak = activePoints.filter((pt) => pt.timeHours < boundRef - 1e-9);
  if (prePeak.length >= 2) {
    let nadirIdx = 0;
    for (let i = 1; i < prePeak.length; i += 1) {
      if (prePeak[i]!.concentrationBase < prePeak[nadirIdx]!.concentrationBase) {
        nadirIdx = i;
      }
    }
    const tNadir = prePeak[nadirIdx]!.timeHours;
    const tNext = prePeak[nadirIdx + 1]?.timeHours ?? boundRef;
    if (tNadir > 0) {
      pushClamped(tNadir);
      pushClamped(0.5 * (tNadir + tNext));
      pushClamped(tNadir * 0.75);
    }
  }

  pushClamped(0.35 * boundRef);
  pushClamped(0.6 * boundRef);
  pushClamped(0.15 * boundRef);
  pushClamped(0.8 * boundRef);

  return raw.slice(0, maxSeeds);
}

/**
 * Build deterministic starting seeds for t_lag strictly inside (0, t_first,quant).
 * Prioritizes optional hint (e.g., 1-Comp +t_lag fit) and post-dose BLQ window when available.
 */
export function buildLagTimeSeeds(args: {
  readonly tFirstQuantBase: number;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly hintTLagBase?: number | null;
  readonly maxSeeds?: number;
}): readonly number[] {
  const { tFirstQuantBase, lastLeadingBlqTimeBase, hintTLagBase = null, maxSeeds = 5 } = args;
  const upper = getLagTimeUpperBound(tFirstQuantBase);
  if (!(upper > 0)) {
    return [];
  }

  const minSeed = Math.max(1e-5 * tFirstQuantBase, 1e-8);
  const maxSeed = upper * 0.985;
  const raw: number[] = [];

  const pushClamped = (val: number | null | undefined) => {
    if (val === null || val === undefined || !Number.isFinite(val)) {
      return;
    }
    const clamped = Math.min(maxSeed, Math.max(minSeed, val));
    if (raw.every((existing) => Math.abs(existing - clamped) > 1e-3 * tFirstQuantBase)) {
      raw.push(clamped);
    }
  };

  if (hintTLagBase !== null && hintTLagBase > minSeed && hintTLagBase < upper) {
    pushClamped(hintTLagBase);
  }

  if (
    lastLeadingBlqTimeBase !== null &&
    lastLeadingBlqTimeBase > 0 &&
    lastLeadingBlqTimeBase < tFirstQuantBase
  ) {
    const gap = tFirstQuantBase - lastLeadingBlqTimeBase;
    pushClamped(lastLeadingBlqTimeBase + 0.5 * gap);
    pushClamped(lastLeadingBlqTimeBase + 0.15 * gap);
    pushClamped(lastLeadingBlqTimeBase * 0.85);
    pushClamped(lastLeadingBlqTimeBase + 0.82 * gap);
  }

  pushClamped(0.5 * tFirstQuantBase);
  pushClamped(0.8 * tFirstQuantBase);
  pushClamped(0.2 * tFirstQuantBase);

  return raw.slice(0, maxSeeds);
}

/** Check ADR-0007 boundary-collapse / pinning guardrails for fitted t_lag in [0, t_first,quant). */
export function detectLagTimeBoundaryWarning(
  tLagBase: number,
  tBoundRefBase: number,
  displayUnits: DerivedDisplayUnits,
  boundLabel = 't_first,quant',
): ModelWarning | null {
  if (!(tBoundRefBase > 0)) {
    return {
      code: 'LAG_TIME_BOUNDARY',
      severity: 'warning',
      message:
        'Absorption lag time is unidentifiable because no positive-time pre-peak onset window exists.',
    };
  }
  const tUnit = displayUnits.time.label;
  const tLagDisp = formatDisplayNumber(displayUnits.time.fromBase(tLagBase));
  const tRefDisp = formatDisplayNumber(displayUnits.time.fromBase(tBoundRefBase));

  if (tLagBase <= tBoundRefBase * LAG_TIME_ZERO_COLLAPSE_FRACTION) {
    return {
      code: 'LAG_TIME_BOUNDARY',
      severity: 'warning',
      message: `Estimated t_lag (${tLagDisp} ${tUnit}) collapsed to the lower boundary (0 ${tUnit}); Absorption Lag Time is not identifiable and reduces to the baseline t_lag = 0 model.`,
    };
  }
  if (tLagBase >= tBoundRefBase * LAG_TIME_UPPER_PIN_FRACTION) {
    return {
      code: 'LAG_TIME_BOUNDARY',
      severity: 'warning',
      message: `Estimated t_lag (${tLagDisp} ${tUnit}) hit the upper bound ${boundLabel} = ${tRefDisp} ${tUnit}; earlier pre-peak sampling is required to resolve onset delay.`,
    };
  }
  return null;
}

/**
 * The window an Absorption Lag Time is constrained to under a dosing regimen: t_lag in [0, boundRef).
 * Single dose bounds it by the first quantifiable Observation; a Steady-State Interval by the
 * post-dose peak (pre-dose carryover makes early samples quantifiable before onset). A Dosing
 * History uses the first interval's first quantifiable Observation when Dose 1 is sampled (no
 * carryover there), otherwise the earliest within-interval peak across sampled intervals.
 */
export interface LagTimeWindow {
  readonly boundRefBase: number;
  readonly boundLabel: 't_first,quant' | 'Tmax';
  /** Why no positive window exists, completing "Absorption Lag Time requires …". */
  readonly missingRequirement: string;
}

export function resolveLagTimeWindow(
  activePoints: readonly QuantifiablePoint[],
  regimen: LinearDosingRegimen,
): LagTimeWindow {
  switch (regimen.kind) {
    case 'single':
      return {
        boundRefBase: activePoints[0]?.timeHours ?? 0,
        boundLabel: 't_first,quant',
        missingRequirement: 'first quantifiable Observation at t > 0',
      };
    case 'steady-state':
      return {
        boundRefBase: Math.min(summarizeTrajectoryPeak(activePoints).tMaxBase, regimen.tau),
        boundLabel: 'Tmax',
        missingRequirement: 'a positive post-dose peak at t > 0',
      };
    case 'history':
      return resolveDosingHistoryLagWindow(activePoints, regimen.doses);
  }
}

function resolveDosingHistoryLagWindow(
  activePoints: readonly QuantifiablePoint[],
  doses: readonly RegimenDose[],
): LagTimeWindow {
  const firstDose = doses[0];
  const firstIntervalPoint = activePoints.find(
    (pt) => findRegimenDoseIndexBefore(doses, pt.timeHours) === 0,
  );
  if (firstDose && firstIntervalPoint) {
    return {
      boundRefBase: firstIntervalPoint.timeHours - firstDose.time,
      boundLabel: 't_first,quant',
      missingRequirement: 'a first-interval quantifiable Observation after Dose 1',
    };
  }
  const peakByInterval = new Map<number, QuantifiablePoint>();
  for (const pt of activePoints) {
    const index = findRegimenDoseIndexBefore(doses, pt.timeHours);
    const current = peakByInterval.get(index);
    if (index >= 0 && (!current || pt.concentrationBase > current.concentrationBase)) {
      peakByInterval.set(index, pt);
    }
  }
  const postDosePeaks = [...peakByInterval].map(([index, pt]) => pt.timeHours - doses[index]!.time);
  return {
    boundRefBase: postDosePeaks.length > 0 ? Math.min(...postDosePeaks) : 0,
    boundLabel: 'Tmax',
    missingRequirement: 'a positive post-dose peak in a sampled dosing interval',
  };
}

/** Deterministic t_lag starting seeds inside the regimen's lag window. */
export function buildRegimenLagTimeSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly regimen: LinearDosingRegimen;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly hintTLagBase?: number | null;
  readonly maxSeeds: number;
}): readonly number[] {
  const { activePoints, regimen, lastLeadingBlqTimeBase, hintTLagBase = null, maxSeeds } = args;
  switch (regimen.kind) {
    case 'single':
      return buildLagTimeSeeds({
        tFirstQuantBase: activePoints[0]!.timeHours,
        lastLeadingBlqTimeBase,
        hintTLagBase,
        maxSeeds,
      });
    case 'steady-state':
      return buildSteadyStateLagTimeSeeds({
        activePoints,
        tMaxBase: summarizeTrajectoryPeak(activePoints).tMaxBase,
        tauBase: regimen.tau,
        hintTLagBase,
        maxSeeds,
      });
    case 'history': {
      const window = resolveDosingHistoryLagWindow(activePoints, regimen.doses);
      const firstDoseTime = regimen.doses[0]?.time ?? 0;
      return buildLagTimeSeeds({
        tFirstQuantBase: window.boundRefBase,
        lastLeadingBlqTimeBase:
          window.boundLabel === 't_first,quant' && lastLeadingBlqTimeBase !== null
            ? lastLeadingBlqTimeBase - firstDoseTime
            : null,
        hintTLagBase,
        maxSeeds,
      });
    }
  }
}

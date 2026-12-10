import { areTimesEqual } from '../profile/dosingHistory';
import { isActiveNormalizedObservation, type QuantifiablePoint } from '../profile/observation';
import {
  ADMINISTRATION_ROUTE_LABELS,
  type AdministrationRoute,
  type DosingMode,
  type NormalizedProfile,
} from '../core/types';

export type TrajectoryShape = 'monotonically-declining' | 'rising-then-declining';

export interface PeakSummary {
  readonly peakIndex: number;
  readonly tFirstBase: number;
  readonly tMaxBase: number;
  readonly cMaxBase: number;
  readonly trajectoryShape: TrajectoryShape;
}

export interface IntervalTrajectorySummary {
  readonly intervalIndex: number;
  readonly doseTimeBase: number;
  readonly postDoseCount: number;
  readonly tFirstPostBase: number;
  readonly tMaxPostBase: number;
  readonly cMaxBase: number;
  readonly peakActiveIndex: number;
  readonly risesPostDose: boolean;
}

export interface WithinIntervalRouteSummary {
  readonly peak: PeakSummary;
  readonly intervals: readonly IntervalTrajectorySummary[];
  readonly sampledIntervalCount: number;
  readonly risingIntervalCount: number;
}

export function summarizeTrajectoryPeak(activePoints: readonly QuantifiablePoint[]): PeakSummary {
  const first = activePoints[0]!;
  let peakIndex = 0;
  let cMaxBase = first.concentrationBase;
  let tMaxBase = first.timeHours;

  for (let i = 1; i < activePoints.length; i += 1) {
    const pt = activePoints[i]!;
    if (pt.concentrationBase > cMaxBase) {
      cMaxBase = pt.concentrationBase;
      tMaxBase = pt.timeHours;
      peakIndex = i;
    }
  }

  const trajectoryShape: TrajectoryShape =
    tMaxBase > first.timeHours ? 'rising-then-declining' : 'monotonically-declining';

  return {
    peakIndex,
    tFirstBase: first.timeHours,
    tMaxBase,
    cMaxBase,
    trajectoryShape,
  };
}

/**
 * ADR-0006 within-interval Administration Route trajectory analysis:
 * Evaluates post-dose trajectories relative to each Dosing Event (t_post = t - t_dose),
 * ignoring pre-dose troughs at t <= t_dose (including t = 0 in Steady-State Interval
 * and t < t_{dose,1} pre-first-dose carryover).
 * Infers monotonically-declining (IV Bolus) iff every sampled post-dose interval peaks
 * at its earliest post-dose Observation; otherwise rising-then-declining (IV Infusion vs. Extravascular).
 */
export function summarizeWithinIntervalTrajectories(
  normalized: NormalizedProfile,
  activePoints: readonly QuantifiablePoint[],
): WithinIntervalRouteSummary {
  const activeIndexById = new Map<string, number>();
  for (let i = 0; i < activePoints.length; i += 1) {
    activeIndexById.set(activePoints[i]!.id, i);
  }

  const { dosingMode, dosingEvents, observations } = normalized;
  const intervals: IntervalTrajectorySummary[] = [];

  for (let intervalIdx = 0; intervalIdx < dosingEvents.length; intervalIdx += 1) {
    const doseEvent = dosingEvents[intervalIdx]!;
    const doseTime = doseEvent.timeHours;

    const postDosePoints: Array<{
      readonly activeIndex: number;
      readonly tPostBase: number;
      readonly concBase: number;
    }> = [];

    for (const obs of observations) {
      if (!isActiveNormalizedObservation(obs)) {
        continue;
      }
      if (obs.dosingIntervalIndex !== intervalIdx) {
        continue;
      }
      // In Steady-State Interval mode, t = 0 is the pre-dose trough C_ss(0^-) and must be ignored
      if (dosingMode === 'steady-state-interval' && obs.preDoseTrough) {
        continue;
      }
      const activeIndex = activeIndexById.get(obs.id);
      if (activeIndex === undefined) {
        continue;
      }
      const tPostBase = obs.timeHours - doseTime;
      if (tPostBase < -1e-9) {
        continue;
      }
      postDosePoints.push({
        activeIndex,
        tPostBase: Math.max(0, tPostBase),
        concBase: obs.concentrationBase as number,
      });
    }

    if (postDosePoints.length === 0) {
      continue;
    }

    const first = postDosePoints[0]!;
    let best = first;
    for (let i = 1; i < postDosePoints.length; i += 1) {
      const candidate = postDosePoints[i]!;
      if (candidate.concBase > best.concBase) {
        best = candidate;
      }
    }

    const risesPostDose =
      best.tPostBase > first.tPostBase && !areTimesEqual(best.tPostBase, first.tPostBase);

    intervals.push({
      intervalIndex: intervalIdx,
      doseTimeBase: doseTime,
      postDoseCount: postDosePoints.length,
      tFirstPostBase: first.tPostBase,
      tMaxPostBase: best.tPostBase,
      cMaxBase: best.concBase,
      peakActiveIndex: best.activeIndex,
      risesPostDose,
    });
  }

  if (intervals.length === 0) {
    return {
      peak: summarizeTrajectoryPeak(activePoints),
      intervals: [],
      sampledIntervalCount: 0,
      risingIntervalCount: 0,
    };
  }

  const risingIntervals = intervals.filter((interval) => interval.risesPostDose);
  const trajectoryShape: TrajectoryShape =
    risingIntervals.length > 0 ? 'rising-then-declining' : 'monotonically-declining';

  // Pick the most informative representative interval (preferring rising intervals when rising, then most points, latest tie-break)
  const pool = risingIntervals.length > 0 ? risingIntervals : intervals;
  let representative = pool[0]!;
  for (let i = 1; i < pool.length; i += 1) {
    const candidate = pool[i]!;
    if (candidate.postDoseCount >= representative.postDoseCount) {
      representative = candidate;
    }
  }

  // In single-dose mode with dose at t_dose > 0, preserve absolute time coordinates on PeakSummary
  // unless steady-state / multi-dose where relative post-dose time t_post = t - t_dose is canonical.
  const useAbsoluteSingleTime = dosingMode === 'single';
  const peak: PeakSummary = {
    peakIndex: representative.peakActiveIndex,
    tFirstBase: useAbsoluteSingleTime
      ? representative.doseTimeBase + representative.tFirstPostBase
      : representative.tFirstPostBase,
    tMaxBase: useAbsoluteSingleTime
      ? representative.doseTimeBase + representative.tMaxPostBase
      : representative.tMaxPostBase,
    cMaxBase: representative.cMaxBase,
    trajectoryShape,
  };

  return {
    peak,
    intervals,
    sampledIntervalCount: intervals.length,
    risingIntervalCount: risingIntervals.length,
  };
}

export function getCandidateRoutesForProfile(
  trajectoryShape: TrajectoryShape,
  manualRoute: AdministrationRoute | null,
): readonly AdministrationRoute[] {
  if (manualRoute !== null) {
    return [manualRoute];
  }
  return trajectoryShape === 'monotonically-declining'
    ? ['iv-bolus']
    : ['iv-infusion', 'extravascular'];
}

export function buildRouteRationale(args: {
  readonly mode: 'auto' | 'manual';
  readonly trajectoryShape: TrajectoryShape;
  readonly resolvedRoute: AdministrationRoute;
  readonly tFirstDisplay: number;
  readonly tMaxDisplay: number;
  readonly timeUnit: string;
  readonly dosingMode?: DosingMode;
  readonly sampledIntervalCount?: number;
}): string {
  const {
    mode,
    trajectoryShape,
    resolvedRoute,
    tFirstDisplay,
    tMaxDisplay,
    timeUnit,
    dosingMode = 'single',
    sampledIntervalCount = 1,
  } = args;
  const routeName = ADMINISTRATION_ROUTE_LABELS[resolvedRoute];

  if (mode === 'manual') {
    return `Manual Administration Route override active (${routeName}); evaluating ${routeName} Structural Models.`;
  }

  if (dosingMode === 'steady-state-interval') {
    if (trajectoryShape === 'monotonically-declining') {
      return `Steady-State Interval post-dose trajectory declines from earliest post-dose Observation (t_post,max = t_post,1 = ${tFirstDisplay} ${timeUnit}, excluding pre-dose trough at t = 0); evaluated IV Bolus candidates.`;
    }
    return `Steady-State Interval post-dose trajectory rises then declines (t_post,max = ${tMaxDisplay} ${timeUnit} > t_post,1 = ${tFirstDisplay} ${timeUnit}); ${routeName} won AICc competition between IV Infusion and Extravascular candidates.`;
  }

  if (dosingMode === 'dosing-history') {
    const intervalScope =
      sampledIntervalCount > 1
        ? `across ${sampledIntervalCount} sampled dosing intervals`
        : 'within the sampled dosing interval';
    if (trajectoryShape === 'monotonically-declining') {
      return `Within-interval post-dose trajectories (t_post = t − t_dose) peak at the earliest post-dose Observation ${intervalScope} (t_post,max = t_post,1 = ${tFirstDisplay} ${timeUnit}); evaluated IV Bolus candidates.`;
    }
    return `Within-interval post-dose trajectory rises then declines ${intervalScope} (t_post,max = ${tMaxDisplay} ${timeUnit} > t_post,1 = ${tFirstDisplay} ${timeUnit}); ${routeName} won AICc competition between IV Infusion and Extravascular candidates.`;
  }

  if (trajectoryShape === 'monotonically-declining') {
    return `Monotonically declining profile (Tmax = t₁ = ${tFirstDisplay} ${timeUnit}); evaluated IV Bolus candidates.`;
  }
  return `Rising-then-declining profile (Tmax = ${tMaxDisplay} ${timeUnit} > t₁ = ${tFirstDisplay} ${timeUnit}); ${routeName} won AICc competition between IV Infusion and Extravascular candidates.`;
}

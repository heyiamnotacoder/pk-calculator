import type { DerivedDisplayUnits } from '../core/types';
import { selectTerminalPhase, type TerminalPhaseResult } from '../nca/terminalPhase';
import type { QuantifiablePoint } from '../profile/observation';
import type { IntervalTrajectorySummary } from './withinIntervalRoute';

/**
 * Terminal Phase for a Dosing History (ADR-0006): the auto pick regresses the post-peak
 * Observations of the last sampled dosing interval, [t_j + t_post,max, t_{j+1}], in absolute time,
 * since a log-linear fit across the superposed sawtooth is meaningless. Observations a user
 * explicitly included stay in the pool so manual Terminal Phase overrides still apply.
 */
export function selectDosingHistoryTerminalPhase(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly intervals: readonly IntervalTrajectorySummary[];
  readonly doseTimesBase: readonly number[];
  readonly displayUnits: DerivedDisplayUnits;
}): TerminalPhaseResult {
  const { activePoints, intervals, doseTimesBase, displayUnits } = args;
  const last = intervals[intervals.length - 1];
  if (last === undefined) {
    return selectTerminalPhase(activePoints, -Infinity, displayUnits).terminalPhase;
  }
  const peakTimeBase = last.doseTimeBase + last.tMaxPostBase;
  const nextDoseTimeBase = doseTimesBase.find((time) => time > last.doseTimeBase) ?? Infinity;
  const pool = activePoints.filter(
    (pt) =>
      pt.terminalOverride === 'include' ||
      (pt.timeHours > peakTimeBase && pt.timeHours <= nextDoseTimeBase),
  );
  return selectTerminalPhase(pool, peakTimeBase, displayUnits).terminalPhase;
}

import { type QuantifiablePoint } from './observation';

export type TrajectoryShape = 'monotonically-declining' | 'rising-then-declining';

export interface PeakSummary {
  readonly peakIndex: number;
  readonly tFirstBase: number;
  readonly tMaxBase: number;
  readonly cMaxBase: number;
  readonly trajectoryShape: TrajectoryShape;
}

/** The observed peak (C_max, T_max) of a time-ordered run of quantifiable Observations. */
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

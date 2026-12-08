import { type ModelWarning } from './compartmentalTypes';
import { formatDisplayNumber } from './numericFormat';
import { type QuantifiablePoint } from './terminalPhase';
import { type DerivedDisplayUnits } from './types';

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
  tFirstQuantBase: number,
  displayUnits: DerivedDisplayUnits,
): ModelWarning | null {
  if (!(tFirstQuantBase > 0)) {
    return {
      code: 'LAG_TIME_BOUNDARY',
      severity: 'warning',
      message:
        'Absorption lag time is unidentifiable because the first quantifiable Observation occurs at t = 0.',
    };
  }
  const tUnit = displayUnits.time.label;
  const tLagDisp = formatDisplayNumber(displayUnits.time.fromBase(tLagBase));
  const tFirstDisp = formatDisplayNumber(displayUnits.time.fromBase(tFirstQuantBase));

  if (tLagBase <= tFirstQuantBase * LAG_TIME_ZERO_COLLAPSE_FRACTION) {
    return {
      code: 'LAG_TIME_BOUNDARY',
      severity: 'warning',
      message: `Estimated t_lag (${tLagDisp} ${tUnit}) collapsed to the lower boundary (0 ${tUnit}); Absorption Lag Time is not identifiable and reduces to the baseline t_lag = 0 model.`,
    };
  }
  if (tLagBase >= tFirstQuantBase * LAG_TIME_UPPER_PIN_FRACTION) {
    return {
      code: 'LAG_TIME_BOUNDARY',
      severity: 'warning',
      message: `Estimated t_lag (${tLagDisp} ${tUnit}) hit the upper bound t_first,quant = ${tFirstDisp} ${tUnit}; earlier pre-peak sampling is required to resolve onset delay.`,
    };
  }
  return null;
}

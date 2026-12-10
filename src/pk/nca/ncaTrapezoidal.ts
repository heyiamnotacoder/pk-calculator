import { type TrapezoidalSegment, type TrapezoidalSegmentMethod } from './ncaTypes';
import { type QuantifiablePoint } from '../profile/observation';
import { type DerivedDisplayUnits, type TrapezoidalRule } from '../core/types';

function isStrictlyDecliningPositive(
  c1: number,
  c2: number,
  rule: TrapezoidalRule,
): boolean {
  return (
    rule === 'linear-up-log-down' &&
    c1 > 0 &&
    c2 > 0 &&
    c2 < c1 &&
    (c1 - c2) / c1 > 1e-12
  );
}

/**
 * WinNonlin IV Bolus boundary convention: back-extrapolates post-dose concentration C(t_origin+)
 * log-linearly from the first two declining post-dose Observations, falling back to C1 when
 * non-declining or only one post-dose Observation is present.
 */
export function backExtrapolateIvBolusC0(
  p1: QuantifiablePoint,
  p2: QuantifiablePoint | undefined,
  originTimeBase = 0,
): number {
  const dt1 = p1.timeHours - originTimeBase;
  if (p2 && p2.timeHours > p1.timeHours && p2.concentrationBase < p1.concentrationBase) {
    const slope0 = (p2.lnConcBase - p1.lnConcBase) / (p2.timeHours - p1.timeHours);
    return Math.exp(p1.lnConcBase - slope0 * dt1);
  }
  return p1.concentrationBase;
}

/**
 * Integrates one trapezoidal segment [t1, t2] in canonical base units (h, mg/L or nmol/L).
 * Optional `timeOriginBase` shifts the moment coordinate to interval-relative time (t - t_start)
 * so multi-dose AUMC_{0->tau} is invariant to elapsed clock time while preserving exact
 * profile timestamps for audit and plotting.
 */
export function integrateTrapezoidalSegment(
  t1: number,
  c1: number,
  t2: number,
  c2: number,
  rule: TrapezoidalRule,
  displayUnits: DerivedDisplayUnits,
  timeOriginBase = 0,
): TrapezoidalSegment {
  const dt = t2 - t1;
  const relT1 = t1 - timeOriginBase;
  const relT2 = t2 - timeOriginBase;
  let method: TrapezoidalSegmentMethod = 'linear';
  let aucBase = 0;
  let aumcBase = 0;

  if (dt > 0) {
    if (isStrictlyDecliningPositive(c1, c2, rule)) {
      const lnRatio = Math.log(c1 / c2);
      method = 'log-down';
      aucBase = ((c1 - c2) / lnRatio) * dt;
      aumcBase =
        ((relT1 * c1 - relT2 * c2) / lnRatio) * dt +
        ((c1 - c2) / (lnRatio * lnRatio)) * dt * dt;
    } else {
      aucBase = ((c1 + c2) / 2) * dt;
      aumcBase = ((relT1 * c1 + relT2 * c2) / 2) * dt;
    }
  }

  return {
    tStartBase: t1,
    tEndBase: t2,
    cStartBase: c1,
    cEndBase: c2,
    method,
    aucBase,
    aumcBase,
    tStartDisplay: displayUnits.time.fromBase(t1),
    tEndDisplay: displayUnits.time.fromBase(t2),
    cStartDisplay: displayUnits.concentration.fromBase(c1),
    cEndDisplay: displayUnits.concentration.fromBase(c2),
    aucDisplay: displayUnits.auc.fromBase(aucBase),
    aumcDisplay: displayUnits.aumc.fromBase(aumcBase),
  };
}

/**
 * Interpolates concentration at `targetTime` between two bracketing Observations (t1 < targetTime < t2)
 * using the active Trapezoidal Rule (log-linear when declining under Linear-Up / Log-Down, linear otherwise).
 */
export function interpolateConcentrationAtTime(
  t1: number,
  c1: number,
  t2: number,
  c2: number,
  targetTime: number,
  rule: TrapezoidalRule,
): number {
  const span = t2 - t1;
  if (span <= 0) {
    return c1;
  }
  const frac = (targetTime - t1) / span;
  if (isStrictlyDecliningPositive(c1, c2, rule)) {
    return Math.exp(Math.log(c1) + frac * (Math.log(c2) - Math.log(c1)));
  }
  return c1 + frac * (c2 - c1);
}

/**
 * Extrapolates concentration forward from (tLast, cLast) to `targetTime` (> tLast) using Terminal Phase lambda_z.
 */
export function extrapolateConcentrationToTime(
  tLast: number,
  cLast: number,
  targetTime: number,
  lambdaZBase: number,
): number {
  const dt = Math.max(0, targetTime - tLast);
  return cLast * Math.exp(-lambdaZBase * dt);
}

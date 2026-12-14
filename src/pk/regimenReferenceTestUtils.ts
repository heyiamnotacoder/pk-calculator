import {
  deriveTwoCompExtravascularMacro,
  evaluateCurveParameters,
  type ModelCandidateResult,
  type ModelCurveParameters,
} from './index';
import { SINGLE_DOSE_REGIMEN } from './kinetics/dosingRegimen';

/**
 * TEST-ONLY brute-force regimen reference (#85, ADR-0012): the oracle every exact Clinical Dosing
 * result is checked against. It never imports a steady-state evaluator. It explicitly superposes
 * single-dose curves of a fitted linear Structural Model over a finite run of doses,
 *
 *   C(m, s) = sum_{k = 0..m} (dose_k / referenceDose) * C_single((m - k) * tau + s),
 *
 * where interval m starts at the m-th dose and 0 <= s <= tau. s = 0 is just after the dose
 * (post-dose) and s = tau is just before the next one (the Trough Concentration C(tau^-)), so the
 * strict dose-timestamp convention of Dosing History never has to resolve a tie.
 *
 * Steady state is the last interval of a run long enough that the untruncated tail is below
 * 2^-40 of a dose (`doseCount` defaults to max(200, 40 terminal half-lives / tau)), so agreement
 * within REGIMEN_REFERENCE_TOLERANCE is limited by quadrature and floating point, not truncation.
 * Not for production code: it is slow (hundreds of curve evaluations per point) on purpose.
 */
export const REGIMEN_REFERENCE_TOLERANCE = 1e-6;

const DEFAULT_MIN_DOSES = 200;
const TAIL_HALF_LIVES = 40;
const GRID_POINTS_PER_INTERVAL = 512;
const GOLDEN_ITERATIONS = 80;
const BISECTION_ITERATIONS = 200;
const SIMPSON_RELATIVE_TOLERANCE = 1e-12;
const SIMPSON_MAX_DEPTH = 40;

export interface ReferenceDosing {
  readonly maintenanceDoseMg: number;
  readonly intervalHours: number;
  /** Replaces the first maintenance dose. */
  readonly loadingDoseMg?: number;
  /**
   * Zero-order input duration. Overrides an IV Infusion fit's T_inf; turns an IV Bolus fit into an
   * infusion of the same Disposition (a continuous infusion is one dose infused over the horizon).
   */
  readonly infusionDurationHours?: number;
  readonly doseCount?: number;
}

export interface ConcentrationExtrema {
  readonly max: number;
  readonly min: number;
}

export interface RegimenReference {
  readonly doseCount: number;
  /** C at an absolute time after the first dose; a dose instant counts as post-dose. */
  concentrationAt(timeHours: number): number;
  /** C at time s in (0, tau] after the last dose of the run (steady state). */
  steadyStateAt(timeAfterDoseHours: number): number;
  /** Pre-dose C_ss(tau^-). */
  steadyStateTrough(): number;
  /** True steady-state maximum over the dosing interval and when it occurs after the dose. */
  steadyStatePeak(): {
    readonly concentration: number;
    readonly timeAfterDoseHours: number;
  };
  steadyStateAverage(): number;
  /** Average concentration over the trailing dosing interval [T - tau, T]. */
  trailingIntervalAverage(timeHours: number): number;
  /** First time T at which the trailing interval average reaches `fraction` of steady state. */
  timeToFractionOfSteadyState(fraction: number): number;
  /** Largest and smallest concentration on [start, end]: post-dose at `start`, pre-dose at `end`. */
  extremaBetween(startHours: number, endHours: number): ConcentrationExtrema;
}

type LinearCurve = Exclude<
  ModelCurveParameters,
  { readonly kind: 'mm-iv-bolus' | 'mm-iv-infusion' | 'mm-extravascular' }
>;

function toSingleDoseCurve(
  curve: ModelCurveParameters,
  infusionDurationHours?: number,
): LinearCurve {
  switch (curve.kind) {
    case 'iv-bolus':
      return infusionDurationHours === undefined
        ? { ...curve, regimen: SINGLE_DOSE_REGIMEN }
        : {
            ...curve,
            kind: 'iv-infusion',
            infusionDuration: infusionDurationHours,
            regimen: SINGLE_DOSE_REGIMEN,
          };
    case 'iv-infusion':
      return {
        ...curve,
        infusionDuration: infusionDurationHours ?? curve.infusionDuration,
        regimen: SINGLE_DOSE_REGIMEN,
      };
    case 'extravascular-1comp':
    case 'extravascular-2comp':
      if (infusionDurationHours !== undefined) {
        throw new Error('An extravascular fit cannot be given as an infusion.');
      }
      return { ...curve, regimen: SINGLE_DOSE_REGIMEN };
    default:
      throw new Error(
        `The regimen reference covers linear Structural Models only, not ${curve.kind}.`,
      );
  }
}

/** Every exponential rate of the curve (disposition phases and absorption). */
function curveRates(curve: LinearCurve): number[] {
  switch (curve.kind) {
    case 'iv-bolus':
    case 'iv-infusion':
      return [curve.alpha, curve.beta, curve.gamma].filter((rate): rate is number => rate != null);
    case 'extravascular-1comp':
      return [curve.ka, curve.ke];
    case 'extravascular-2comp': {
      const { alpha, beta } = deriveTwoCompExtravascularMacro(curve);
      return [curve.ka, alpha, beta];
    }
  }
}

/** Offsets within an interval where the single-dose curve has a kink (end of infusion, lag onset). */
function intervalBreakpoints(curve: LinearCurve, tau: number): number[] {
  const kinks = [
    curve.kind === 'iv-infusion' ? curve.infusionDuration : 0,
    curve.kind === 'extravascular-1comp' || curve.kind === 'extravascular-2comp'
      ? (curve.tLag ?? 0)
      : 0,
  ];
  const inside = kinks.map((t) => t % tau).filter((s) => s > 0 && s < tau);
  return [...new Set([0, ...inside, tau])].sort((a, b) => a - b);
}

function adaptiveSimpson(f: (x: number) => number, a: number, b: number): number {
  const m = 0.5 * (a + b);
  const fa = f(a);
  const fm = f(m);
  const fb = f(b);
  const whole = ((b - a) / 6) * (fa + 4 * fm + fb);
  const tolerance = SIMPSON_RELATIVE_TOLERANCE * Math.max(Math.abs(whole), 1e-300);
  const recurse = (
    lo: number,
    hi: number,
    flo: number,
    fmid: number,
    fhi: number,
    estimate: number,
    depth: number,
  ): number => {
    const mid = 0.5 * (lo + hi);
    const lm = 0.5 * (lo + mid);
    const rm = 0.5 * (mid + hi);
    const flm = f(lm);
    const frm = f(rm);
    const left = ((mid - lo) / 6) * (flo + 4 * flm + fmid);
    const right = ((hi - mid) / 6) * (fmid + 4 * frm + fhi);
    if (depth >= SIMPSON_MAX_DEPTH || Math.abs(left + right - estimate) <= 15 * tolerance) {
      return left + right + (left + right - estimate) / 15;
    }
    return (
      recurse(lo, mid, flo, flm, fmid, left, depth + 1) +
      recurse(mid, hi, fmid, frm, fhi, right, depth + 1)
    );
  };
  return recurse(a, b, fa, fm, fb, whole, 0);
}

interface Extremum {
  readonly value: number;
  readonly at: number;
}

/** Golden-section search for the extremum of `f` on [lo, hi] (sign = 1 for max, -1 for min). */
function goldenExtremum(f: (s: number) => number, lo: number, hi: number, sign: 1 | -1): Extremum {
  const phi = 0.5 * (Math.sqrt(5) - 1);
  for (let i = 0; i < GOLDEN_ITERATIONS; i += 1) {
    const x1 = hi - phi * (hi - lo);
    const x2 = lo + phi * (hi - lo);
    if (sign * f(x1) < sign * f(x2)) {
      lo = x1;
    } else {
      hi = x2;
    }
  }
  const at = 0.5 * (lo + hi);
  return { value: f(at), at };
}

/** Grid scan of [from, to] (plus kinks), then golden refinement between the best point's neighbours. */
function scanExtremum(
  f: (s: number) => number,
  from: number,
  to: number,
  kinks: readonly number[],
  sign: 1 | -1,
): Extremum {
  const grid = [
    ...Array.from(
      { length: GRID_POINTS_PER_INTERVAL + 1 },
      (_, i) => from + ((to - from) * i) / GRID_POINTS_PER_INTERVAL,
    ),
    ...kinks.filter((s) => s > from && s < to),
  ].sort((a, b) => a - b);
  const values = grid.map(f);
  const best = values.reduce((bi, v, i) => (sign * v > sign * values[bi]! ? i : bi), 0);
  const refined = goldenExtremum(
    f,
    grid[Math.max(0, best - 1)]!,
    grid[Math.min(grid.length - 1, best + 1)]!,
    sign,
  );
  return sign * refined.value > sign * values[best]!
    ? refined
    : { value: values[best]!, at: grid[best]! };
}

export function createRegimenReference(
  candidate: ModelCandidateResult,
  referenceDoseMg: number,
  dosing: ReferenceDosing,
): RegimenReference {
  if (!candidate.curveBase || !(referenceDoseMg > 0)) {
    throw new Error(
      'The regimen reference needs a fitted candidate and a positive reference dose.',
    );
  }
  const curve = toSingleDoseCurve(candidate.curveBase, dosing.infusionDurationHours);
  const tau = dosing.intervalHours;
  const terminalHalfLife = Math.LN2 / Math.min(...curveRates(curve));
  const doseCount =
    dosing.doseCount ??
    Math.max(DEFAULT_MIN_DOSES, Math.ceil((TAIL_HALF_LIVES * terminalHalfLife) / tau));
  const lastInterval = doseCount - 1;
  const breakpoints = intervalBreakpoints(curve, tau);
  const doseScale = (k: number): number =>
    (k === 0 && dosing.loadingDoseMg !== undefined
      ? dosing.loadingDoseMg
      : dosing.maintenanceDoseMg) / referenceDoseMg;

  const concentrationIn = (m: number, s: number): number => {
    let sum = 0;
    for (let k = m; k >= 0; k -= 1) {
      sum += doseScale(k) * evaluateCurveParameters(curve, (m - k) * tau + s);
    }
    return sum;
  };

  /** Interval index and offset of an absolute time; beyond the last dose the run washes out. */
  const locate = (time: number): { m: number; s: number } => {
    const m = Math.min(lastInterval, Math.floor(time / tau));
    return { m, s: time - m * tau };
  };

  const integrateInterval = (m: number, from: number, to: number): number => {
    const cuts = [from, ...breakpoints.filter((s) => s > from && s < to), to];
    let total = 0;
    for (let i = 1; i < cuts.length; i += 1) {
      total += adaptiveSimpson((s) => concentrationIn(m, s), cuts[i - 1]!, cuts[i]!);
    }
    return total;
  };

  /**
   * Split [start, end] into (interval, from, to) pieces. A dose exactly at `end` is not yet given,
   * so the window ends on that interval's pre-dose trough.
   */
  const intervalPieces = (start: number, end: number) => {
    const pieces: { m: number; from: number; to: number }[] = [];
    const first = Math.max(0, Math.floor(start / tau));
    for (let m = first; m <= lastInterval && (m === first || m * tau < end); m += 1) {
      const from = Math.max(0, start - m * tau);
      const to = m === lastInterval ? end - m * tau : Math.min(tau, end - m * tau);
      if (to >= from) {
        pieces.push({ m, from, to });
      }
    }
    return pieces;
  };

  const integrateRange = (start: number, end: number): number =>
    intervalPieces(start, end).reduce(
      (total, { m, from, to }) => total + (to > from ? integrateInterval(m, from, to) : 0),
      0,
    );

  const intervalExtremum = (m: number, from: number, to: number, sign: 1 | -1): Extremum =>
    scanExtremum((s) => concentrationIn(m, s), from, to, breakpoints, sign);

  const steadyStateAverage = () => integrateInterval(lastInterval, 0, tau) / tau;
  const trailingIntervalAverage = (time: number) =>
    integrateRange(Math.max(0, time - tau), time) / tau;

  return {
    doseCount,
    concentrationAt: (time) => {
      if (time < 0) {
        return 0;
      }
      const { m, s } = locate(time);
      return concentrationIn(m, s);
    },
    steadyStateAt: (s) => concentrationIn(lastInterval, s),
    steadyStateTrough: () => concentrationIn(lastInterval, tau),
    steadyStatePeak: () => {
      const peak = intervalExtremum(lastInterval, 0, tau, 1);
      return { concentration: peak.value, timeAfterDoseHours: peak.at };
    },
    steadyStateAverage,
    trailingIntervalAverage,
    timeToFractionOfSteadyState: (fraction) => {
      const target = fraction * steadyStateAverage();
      let lo = 0;
      let hi = tau;
      while (trailingIntervalAverage(hi) < target) {
        lo = hi;
        hi *= 2;
        if (hi > doseCount * tau) {
          throw new Error('The run is too short to reach the requested fraction of steady state.');
        }
      }
      for (let i = 0; i < BISECTION_ITERATIONS && hi - lo > 1e-12 * hi; i += 1) {
        const mid = 0.5 * (lo + hi);
        if (trailingIntervalAverage(mid) < target) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      return 0.5 * (lo + hi);
    },
    extremaBetween: (start, end) => {
      const pieces = intervalPieces(start, end);
      return {
        max: Math.max(...pieces.map(({ m, from, to }) => intervalExtremum(m, from, to, 1).value)),
        min: Math.min(...pieces.map(({ m, from, to }) => intervalExtremum(m, from, to, -1).value)),
      };
    },
  };
}

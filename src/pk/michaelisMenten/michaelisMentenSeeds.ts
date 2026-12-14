import { type FeatheringResult } from '../feathering/feathering';
import { mmEliminationRate } from '../fitting/rk4Solver';
import { type QuantifiablePoint } from '../nca/terminalPhase';

export interface IntegratedMmEstimate {
  readonly vm: number;
  readonly km: number;
}

/**
 * Closed-form deterministic Stage-1 integrated Michaelis–Menten linear regression on declining pairs:
 * (C_i - C_{i+1}) / dt_i = vm - Km * ln(C_i / C_{i+1}) / dt_i.
 * Exact on noiseless 1-Comp MM decay trajectories.
 */
export function estimateIntegratedMmFromDecay(
  points: readonly QuantifiablePoint[],
): IntegratedMmEstimate | null {
  return estimateIntegratedMmFromDecaySegments([points]);
}

/**
 * The same regression pooled over several decay segments (e.g. one per dosing interval), using
 * only consecutive pairs within a segment so no pair straddles a dose.
 */
export function estimateIntegratedMmFromDecaySegments(
  segments: readonly (readonly QuantifiablePoint[])[],
): IntegratedMmEstimate | null {
  const xs: number[] = [];
  const ys: number[] = [];

  for (const points of segments) {
    for (let i = 0; i < points.length - 1; i += 1) {
      const p1 = points[i]!;
      const p2 = points[i + 1]!;
      const dt = p2.timeHours - p1.timeHours;
      if (!(dt > 1e-9) || !(p1.concentrationBase > p2.concentrationBase)) {
        continue;
      }
      const x = Math.log(p1.concentrationBase / p2.concentrationBase) / dt;
      const y = (p1.concentrationBase - p2.concentrationBase) / dt;
      if (Number.isFinite(x) && Number.isFinite(y) && x > 0 && y > 0) {
        xs.push(x);
        ys.push(y);
      }
    }
  }

  const m = xs.length;
  if (m < 2) {
    return null;
  }

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < m; i += 1) {
    sumX += xs[i]!;
    sumY += ys[i]!;
  }
  const meanX = sumX / m;
  const meanY = sumY / m;

  let sXX = 0;
  let sXY = 0;
  for (let i = 0; i < m; i += 1) {
    const dx = xs[i]! - meanX;
    const dy = ys[i]! - meanY;
    sXX += dx * dx;
    sXY += dx * dy;
  }

  if (!(sXX > 1e-18)) {
    return null;
  }
  const slope = sXY / sXX;
  const vm = meanY - slope * meanX;
  const km = -slope;

  if (!Number.isFinite(vm) || !Number.isFinite(km) || vm <= 0 || km <= 0) {
    return null;
  }
  return { vm, km };
}

/** Back-solve C0 + Km * ln(C0) = C1 + Km * ln(C1) + vm * t1 for IV Bolus C(0). */
function extrapolateBolusC0(first: QuantifiablePoint, vm: number, km: number): number {
  const c1 = first.concentrationBase;
  const t1 = first.timeHours;
  if (t1 <= 0) {
    return c1;
  }
  const target = c1 + km * Math.log(c1) + vm * t1;
  let c0 = c1 + (vm * c1 * t1) / (km + c1);
  for (let iter = 0; iter < 25; iter += 1) {
    const f = c0 + km * Math.log(c0) - target;
    const fp = 1 + km / c0;
    const next = c0 - f / fp;
    c0 = next > c1 ? next : c0 * 1.05;
    if (Math.abs(f) < 1e-11 * Math.max(1, Math.abs(target))) {
      break;
    }
  }
  return Number.isFinite(c0) && c0 > 0 ? c0 : c1;
}

/** Estimate total concentration-equivalent dose D/Vd via exact MM mass balance over [0, t_last]. */
function estimateDoseOverVdByMassBalance(
  activePoints: readonly QuantifiablePoint[],
  vm: number,
  km: number,
): number {
  let eliminated = 0;
  let prevT = 0;
  let prevR = 0;

  for (const pt of activePoints) {
    const r = mmEliminationRate(pt.concentrationBase, vm, km);
    if (pt.timeHours > prevT) {
      eliminated += 0.5 * (prevR + r) * (pt.timeHours - prevT);
    }
    prevT = pt.timeHours;
    prevR = r;
  }

  const lastC = activePoints[activePoints.length - 1]?.concentrationBase ?? 0;
  const total = eliminated + lastC;
  return Number.isFinite(total) && total > 0
    ? total
    : Math.max(...activePoints.map((pt) => pt.concentrationBase), 1);
}

export function buildMmIvBolusSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
}): readonly (readonly [number, number, number])[] {
  const { activePoints, feathering } = args;
  const seeds: Array<readonly [number, number, number]> = [];
  const first = activePoints[0]!;
  const cMax = Math.max(...activePoints.map((pt) => pt.concentrationBase));
  const kTerm = feathering.terminalLineBase?.rate ?? feathering.oneCompInitialBase?.alpha ?? 0.15;
  const baseC0 = Math.max(feathering.oneCompInitialBase?.A ?? first.concentrationBase, first.concentrationBase);

  const integrated = estimateIntegratedMmFromDecay(activePoints);
  if (integrated) {
    const c0 = extrapolateBolusC0(first, integrated.vm, integrated.km);
    seeds.push([c0, integrated.vm, integrated.km]);
  }

  // Deterministic multi-regime seeds spanning saturated, intermediate, and near-linear regimes
  const kmMid = Math.max(0.2 * cMax, 1e-4);
  seeds.push([baseC0, Math.max(kTerm * kmMid, 1e-4), kmMid]);

  const kmModerate = Math.max(0.75 * cMax, 1e-4);
  seeds.push([baseC0, Math.max(kTerm * (kmModerate + 0.3 * cMax), 1e-4), kmModerate]);

  const kmHigh = Math.max(4 * cMax, 1e-4);
  seeds.push([baseC0, Math.max(kTerm * kmHigh, 1e-4), kmHigh]);

  return seeds;
}

export function buildMmIvInfusionSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly tInfBase: number;
  readonly kTermFallback: number;
}): readonly (readonly [number, number, number])[] {
  const { activePoints, tInfBase, kTermFallback } = args;
  const seeds: Array<readonly [number, number, number]> = [];
  const cMax = Math.max(...activePoints.map((pt) => pt.concentrationBase));
  const postInfPoints = activePoints.filter((pt) => pt.timeHours >= tInfBase - 1e-6);

  const integrated = estimateIntegratedMmFromDecay(postInfPoints);
  if (integrated) {
    const doseOverVd = estimateDoseOverVdByMassBalance(activePoints, integrated.vm, integrated.km);
    seeds.push([doseOverVd, integrated.vm, integrated.km]);
  }

  for (const kmFactor of [0.2, 0.75, 4.0]) {
    const km = Math.max(kmFactor * cMax, 1e-4);
    const vm = Math.max(kTermFallback * (km + 0.25 * cMax), 1e-4);
    const doseOverVd = estimateDoseOverVdByMassBalance(activePoints, vm, km);
    seeds.push([doseOverVd, vm, km]);
  }

  return seeds;
}

export function buildMmExtravascularSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly peakIndex: number;
  readonly tMaxBase: number;
}): readonly (readonly [number, number, number, number])[] {
  const { activePoints, feathering, peakIndex, tMaxBase } = args;
  const seeds: Array<readonly [number, number, number, number]> = [];
  const cMax = Math.max(...activePoints.map((pt) => pt.concentrationBase));
  const kTerm = feathering.terminalLineBase?.rate ?? feathering.oneCompInitialBase?.alpha ?? 0.15;
  const kaBase =
    feathering.absorptionLineBase?.rate ??
    (tMaxBase > 0 ? Math.max(kTerm * 3, 1.5 / tMaxBase) : Math.max(kTerm * 5, 0.5));

  // Prefer strictly post-peak tail for integrated MM estimation so absorption has mostly waned
  const strictlyPostPeak = activePoints.slice(peakIndex + 1);
  const decaySlice = strictlyPostPeak.length >= 3 ? strictlyPostPeak : activePoints.slice(peakIndex);
  const integrated = estimateIntegratedMmFromDecay(decaySlice);
  if (integrated) {
    const doseOverVd = estimateDoseOverVdByMassBalance(activePoints, integrated.vm, integrated.km);
    seeds.push([doseOverVd, integrated.vm, integrated.km, kaBase]);
    seeds.push([doseOverVd, integrated.vm, integrated.km, Math.max(kaBase * 0.5, 1e-3)]);
  }

  for (const [kmFactor, kaMult] of [
    [0.25, 1.0],
    [0.8, 1.2],
    [4.0, 1.0],
  ] as const) {
    const km = Math.max(kmFactor * cMax, 1e-4);
    const vm = Math.max(kTerm * (km + 0.3 * cMax), 1e-4);
    const doseOverVd = estimateDoseOverVdByMassBalance(activePoints, vm, km);
    seeds.push([doseOverVd, vm, km, Math.max(kaBase * kaMult, 1e-3)]);
  }

  return seeds;
}

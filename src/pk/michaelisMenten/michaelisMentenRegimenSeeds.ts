import { type ModelCandidateResult } from '../compartmental/compartmentalTypes';
import { buildRegimenLagTimeSeeds } from '../compartmental/lagTimeBounds';
import {
  findRegimenDoseIndexBefore,
  type LinearDosingRegimen,
} from '../kinetics/dosingRegimen';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import { type AdministrationRoute } from '../core/types';
import { estimateIntegratedMmFromDecaySegments } from './michaelisMentenSeeds';

export type MultiDoseRegimen = Exclude<LinearDosingRegimen, { readonly kind: 'single' }>;

/**
 * The linear 1-Compartment fit of the same route and regimen, used to seed Michaelis–Menten:
 * `scale` is its reference-dose intercept (D/V_d), `k` its elimination rate, `ka` its absorption
 * rate (Extravascular only).
 */
export interface MmLinearSeed {
  readonly scale: number;
  readonly k: number;
  readonly ka?: number;
}

/** Pure selector: the linear seed a fitted 1-Compartment linear candidate provides, or null. */
export function getMmLinearSeed(candidate: ModelCandidateResult | null): MmLinearSeed | null {
  const curve = candidate?.status === 'fitted' ? candidate.curveBase : null;
  if (!curve) return null;
  switch (curve.kind) {
    case 'iv-bolus':
    case 'iv-infusion':
      return curve.B === null ? { scale: curve.A, k: curve.alpha } : null;
    case 'extravascular-1comp':
      return { scale: curve.doseOverVd, k: curve.ke, ka: curve.ka };
    default:
      return null;
  }
}

/** Natural-scale seed [S, v_m, K_m(, k_a)]. */
export type MmRegimenSeed = readonly number[];

/**
 * Decay segments for the integrated Michaelis–Menten regression: within each dosing interval, the
 * Observations from that interval's peak on, so no consecutive pair straddles a dose.
 */
function buildWithinIntervalDecaySegments(
  activePoints: readonly QuantifiablePoint[],
  regimen: MultiDoseRegimen,
): QuantifiablePoint[][] {
  const groups = new Map<number, QuantifiablePoint[]>();
  for (const pt of activePoints) {
    const key = regimen.kind === 'history' ? findRegimenDoseIndexBefore(regimen.doses, pt.timeHours) : 0;
    if (key < 0) continue;
    groups.set(key, [...(groups.get(key) ?? []), pt]);
  }
  return [...groups.values()].map((points) => {
    const peakIndex = points.reduce(
      (best, pt, i) => (pt.concentrationBase > points[best]!.concentrationBase ? i : best),
      0,
    );
    return points.slice(peakIndex);
  });
}

/**
 * Deterministic multi-regime Michaelis–Menten seeds for a multi-dose profile: the integrated
 * within-interval decay estimate, then a K_m grid spanning saturated to near-linear regimes with
 * v_m = k (K_m + C̄), which keeps the mean elimination rate of the linear fit (and so satisfies
 * v_m > S / tau on a Steady-State Interval).
 */
export function buildMmRegimenSeeds(args: {
  readonly route: AdministrationRoute;
  readonly regimen: MultiDoseRegimen;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly linearSeed: MmLinearSeed | null;
}): readonly MmRegimenSeed[] {
  const { route, regimen, activePoints, linearSeed } = args;
  const concentrations = activePoints.map((pt) => pt.concentrationBase);
  const cMax = Math.max(...concentrations);
  const cMean = concentrations.reduce((sum, c) => sum + c, 0) / concentrations.length;
  const scale = linearSeed?.scale ?? cMax;
  const k = linearSeed?.k ?? 0.1;
  const kaSeeds =
    route === 'extravascular' ? [Math.max(linearSeed?.ka ?? 5 * k, 1e-3)] : [];
  const withKa = (base: readonly number[]): MmRegimenSeed[] =>
    route === 'extravascular'
      ? [[...base, kaSeeds[0]!], [...base, Math.max(kaSeeds[0]! * 0.5, 1e-3)]]
      : [base];

  const seeds: MmRegimenSeed[] = [];
  const integrated = estimateIntegratedMmFromDecaySegments(
    buildWithinIntervalDecaySegments(activePoints, regimen),
  );
  if (integrated) {
    seeds.push(...withKa([scale, integrated.vm, integrated.km]));
  }
  for (const kmFactor of [0.25, 0.8, 4]) {
    const km = Math.max(kmFactor * cMax, 1e-4);
    seeds.push(...withKa([scale, Math.max(k * (km + cMean), 1e-4), km]));
  }
  return seeds;
}

/** Cross base seeds with Absorption Lag Time seeds from the regimen's lag window. */
export function crossWithLagSeeds(args: {
  readonly baseSeeds: readonly MmRegimenSeed[];
  readonly activePoints: readonly QuantifiablePoint[];
  readonly regimen: MultiDoseRegimen;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly hintTLagBase: number | null;
}): readonly MmRegimenSeed[] {
  const lagSeeds = buildRegimenLagTimeSeeds({
    activePoints: args.activePoints,
    regimen: args.regimen,
    lastLeadingBlqTimeBase: args.lastLeadingBlqTimeBase,
    hintTLagBase: args.hintTLagBase,
    maxSeeds: 3,
  });
  return lagSeeds.flatMap((tLag, i) =>
    (i === 0 ? args.baseSeeds : args.baseSeeds.slice(0, 3)).map((seed) => [...seed, tLag]),
  );
}

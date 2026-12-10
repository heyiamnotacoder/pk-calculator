import {
  buildSkippedCandidate,
  MIN_MM_EXTRAVASCULAR_OBSERVATIONS,
  MIN_MM_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  MIN_MM_IV_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelWarning,
} from '../compartmental/compartmentalTypes';
import {
  detectLagTimeBoundaryWarning,
  getLagTimeUpperBound,
  resolveLagTimeWindow,
} from '../compartmental/lagTimeBounds';
import {
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from '../fitting/levenbergMarquardt';
import { computeObservationWeight } from '../fitting/modelDiagnostics';
import {
  solveMichaelisMentenRegimen,
  solveMichaelisMentenRegimenWithSensitivities,
  type MmRegimenModel,
} from '../kinetics/michaelisMentenRegimenOde';
import { MM_SATURATION_MARGIN } from '../kinetics/mmPeriodicShooting';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type StructuralModelId,
  type WeightingScheme,
} from '../core/types';
import { assembleMmCandidateResult, getKmUpperLogBound } from './michaelisMentenAssembly';
import {
  buildMmRegimenSeeds,
  crossWithLagSeeds,
  type MmLinearSeed,
  type MmRegimenSeed,
  type MultiDoseRegimen,
} from './michaelisMentenRegimenSeeds';

export type MmModelId = Extract<
  StructuralModelId,
  '1comp-mm-iv-bolus' | '1comp-mm-iv-infusion' | '1comp-mm-extravascular' | '1comp-mm-extravascular-tlag'
>;

interface MmModelDescriptor {
  readonly route: AdministrationRoute;
  readonly label: string;
  readonly shortLabel: string;
  readonly paramCount: number;
  readonly minObservations: number;
  readonly withLag: boolean;
}

const MM_MODEL_DESCRIPTORS: Readonly<Record<MmModelId, MmModelDescriptor>> = {
  '1comp-mm-iv-bolus': {
    route: 'iv-bolus',
    label: '1-Compartment Michaelis–Menten (IV Bolus)',
    shortLabel: '1-Comp MM IV Bolus',
    paramCount: 3,
    minObservations: MIN_MM_IV_OBSERVATIONS,
    withLag: false,
  },
  '1comp-mm-iv-infusion': {
    route: 'iv-infusion',
    label: '1-Compartment Michaelis–Menten (IV Infusion)',
    shortLabel: '1-Comp MM IV Infusion',
    paramCount: 3,
    minObservations: MIN_MM_IV_OBSERVATIONS,
    withLag: false,
  },
  '1comp-mm-extravascular': {
    route: 'extravascular',
    label: '1-Compartment Michaelis–Menten (Extravascular)',
    shortLabel: '1-Comp MM Extravascular',
    paramCount: 4,
    minObservations: MIN_MM_EXTRAVASCULAR_OBSERVATIONS,
    withLag: false,
  },
  '1comp-mm-extravascular-tlag': {
    route: 'extravascular',
    label: '1-Compartment Michaelis–Menten (Extravascular + t_lag)',
    shortLabel: '1-Comp MM Extravascular (+t_lag)',
    paramCount: 5,
    minObservations: MIN_MM_EXTRAVASCULAR_TLAG_OBSERVATIONS,
    withLag: true,
  },
};

/**
 * The optimizer's coordinates for a multi-dose Michaelis–Menten fit. A Dosing History uses
 * log-parameters. A Steady-State Interval replaces ln v_m with φ = ln(v_m tau / S - 1), so every
 * candidate satisfies v_m > S / tau (ADR-0006): the saturation boundary sits at φ → -∞ and is
 * reached only by pinning φ at its lower bound, which the fit then reports.
 */
interface ParameterTransform {
  readonly toOptimizer: (natural: readonly number[]) => number[];
  readonly toNatural: (coords: readonly number[]) => number[];
  /** d(prediction)/d(coords) from natural sensitivities. */
  readonly chainRow: (natural: readonly number[], sensitivities: readonly number[]) => number[];
  readonly lowerBounds: readonly number[];
  readonly upperBounds: readonly number[];
}

const PHI_LOWER_BOUND = Math.log(2 * MM_SATURATION_MARGIN);
/** φ within this of its lower bound means the fit is pinned at the saturation boundary. */
const PHI_BOUNDARY_TOLERANCE = 0.05;

function buildTransform(args: {
  readonly regimen: MultiDoseRegimen;
  readonly withKa: boolean;
  readonly tLagUpper: number | null;
  readonly cMax: number;
}): ParameterTransform {
  const { regimen, withKa, tLagUpper, cMax } = args;
  const tau = regimen.kind === 'steady-state' ? regimen.tau : null;
  const logCount = withKa ? 4 : 3;
  const lowerBounds = [-30, tau !== null ? PHI_LOWER_BOUND : -20, -20, ...(withKa ? [-15] : [])];
  const upperBounds = [30, 20, getKmUpperLogBound(cMax), ...(withKa ? [10] : [])];
  if (tLagUpper !== null) {
    lowerBounds.push(0);
    upperBounds.push(tLagUpper);
  }
  const vmFromPhi = (s: number, phi: number) => ((1 + Math.exp(phi)) * s) / tau!;

  return {
    lowerBounds,
    upperBounds,
    toOptimizer: (natural) =>
      natural.map((v, i) => {
        if (i >= logCount) return v;
        if (i === 1 && tau !== null) {
          return Math.log(Math.max((v * tau) / natural[0]! - 1, 2 * MM_SATURATION_MARGIN));
        }
        return Math.log(Math.max(v, 1e-10));
      }),
    toNatural: (coords) =>
      coords.map((v, i) => {
        if (i >= logCount) return v;
        if (i === 1 && tau !== null) return vmFromPhi(Math.exp(coords[0]!), v);
        return Math.exp(v);
      }),
    chainRow: (natural, sens) => {
      const [s, vm] = natural as [number, number];
      return sens.map((d, i) => {
        if (i >= logCount) return d;
        if (tau !== null && i === 0) return s * d + vm * sens[1]!;
        if (tau !== null && i === 1) return (vm - s / tau) * d;
        return natural[i]! * d;
      });
    },
  };
}

function toModel(
  natural: readonly number[],
  base: Pick<MmRegimenModel, 'route' | 'infusionDuration' | 'regimen'>,
  withLag: boolean,
): MmRegimenModel {
  const isEv = base.route === 'extravascular';
  return {
    ...base,
    scale: natural[0]!,
    vm: natural[1]!,
    km: natural[2]!,
    ...(isEv ? { ka: natural[3]! } : {}),
    ...(withLag ? { tLag: natural[4]! } : {}),
  };
}

/** LM starts kept after screening (each multi-dose ODE fit is expensive; ADR-0008). */
const MAX_LM_SEEDS = 3;
const MAX_LM_SEEDS_WITH_LAG = 4;

/**
 * Keep the `keep` seeds with the smallest starting weighted SSE (ties keep seed order, so the
 * choice is deterministic). Seeds whose trajectory is not finite are dropped unless none is.
 */
function screenSeeds(
  seeds: readonly MmRegimenSeed[],
  startingSse: (seed: MmRegimenSeed) => number,
  keep: number,
): readonly MmRegimenSeed[] {
  const scored = seeds.map((seed, index) => ({ seed, index, sse: startingSse(seed) }));
  const finite = scored.filter((s) => Number.isFinite(s.sse));
  const pool = finite.length > 0 ? finite : scored;
  return [...pool]
    .sort((a, b) => (a.sse === b.sse ? a.index - b.index : a.sse - b.sse))
    .slice(0, keep)
    .map((s) => s.seed);
}

function runRegimenLm(args: {
  readonly seeds: readonly MmRegimenSeed[];
  readonly transform: ParameterTransform;
  readonly base: Pick<MmRegimenModel, 'route' | 'infusionDuration' | 'regimen'>;
  readonly withLag: boolean;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
}): LevenbergMarquardtResult {
  const { transform, base, withLag, activePoints, sqrtWeights } = args;
  const times = activePoints.map((pt) => pt.timeHours);
  const seeds = screenSeeds(args.seeds, (seed) => {
    const preds = solveMichaelisMentenRegimen(toModel(seed, base, withLag), times);
    return activePoints.reduce((sse, pt, i) => {
      const r = sqrtWeights[i]! * (pt.concentrationBase - preds[i]!);
      return sse + r * r;
    }, 0);
  }, withLag ? MAX_LM_SEEDS_WITH_LAG : MAX_LM_SEEDS);
  return runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    solveLevenbergMarquardt({
      initialParams: transform.toOptimizer(seed),
      lowerBounds: transform.lowerBounds,
      upperBounds: transform.upperBounds,
      maxIterations: withLag ? 250 : undefined,
      evaluateResiduals: (coords) => {
        const preds = solveMichaelisMentenRegimen(
          toModel(transform.toNatural(coords), base, withLag),
          times,
        );
        return activePoints.map((pt, i) => sqrtWeights[i]! * (pt.concentrationBase - preds[i]!));
      },
      evaluateJacobian: (coords) => {
        const natural = transform.toNatural(coords);
        const { sensitivities } = solveMichaelisMentenRegimenWithSensitivities(
          toModel(natural, base, withLag),
          times,
        );
        return sensitivities.map((row, i) =>
          transform.chainRow(natural, row).map((d) => -sqrtWeights[i]! * d),
        );
      },
    }),
  );
}

export interface MmRegimenFitRequest {
  readonly modelId: MmModelId;
  readonly regimen: MultiDoseRegimen;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly weightingScheme: WeightingScheme;
  readonly displayUnits: DerivedDisplayUnits;
  /** The reference dose: Dose 1 of a Dosing History, the maintenance dose of a Steady-State Interval. */
  readonly doseMg: number;
  readonly bioavailability?: number | null;
  readonly infusion?: { readonly tInfBase: number; readonly tInfAutoEstimated: boolean };
  readonly lag?: {
    readonly lastLeadingBlqTimeBase: number | null;
    readonly hintTLagBase: number | null;
    readonly lagTimeRationale?: string;
  };
  readonly linearSeed: MmLinearSeed | null;
}

function regimenLabel(regimen: MultiDoseRegimen): string {
  return regimen.kind === 'history' ? 'Dosing History' : 'Steady-State Interval';
}

/**
 * Fit 1-Compartment Michaelis–Menten to a Dosing History (piecewise RK4) or a Steady-State
 * Interval (saturation-constrained periodic shooting) by deterministic multi-seed weighted LM.
 */
export function fitMichaelisMentenRegimen(request: MmRegimenFitRequest): ModelCandidateResult {
  const { modelId, regimen, activePoints, weightingScheme, displayUnits, doseMg } = request;
  const descriptor = MM_MODEL_DESCRIPTORS[modelId];
  const { route, label, shortLabel, paramCount, minObservations, withLag } = descriptor;
  const isEv = route === 'extravascular';
  const bioavailability = isEv ? (request.bioavailability ?? null) : null;
  const apparentParameters = isEv && bioavailability === null;
  const skip = (skipReason: string) =>
    buildSkippedCandidate({
      modelId,
      route,
      label,
      shortLabel,
      parameterCount: paramCount,
      ...(isEv ? { apparentParameters } : {}),
      skipReason,
    });

  if (activePoints.length < minObservations) {
    return skip(
      `${label} model skipped: requires at least ${minObservations} positive Observations (p = ${paramCount}); only ${activePoints.length} available.`,
    );
  }

  const lagWindow = withLag ? resolveLagTimeWindow(activePoints, regimen) : null;
  const tLagUpper = lagWindow ? getLagTimeUpperBound(lagWindow.boundRefBase) : null;
  if (lagWindow && !(tLagUpper! > 0)) {
    return skip(`${label} model skipped: Absorption Lag Time requires ${lagWindow.missingRequirement}.`);
  }

  const cMax = Math.max(...activePoints.map((pt) => pt.concentrationBase));
  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const base = {
    route,
    regimen,
    ...(route === 'iv-infusion' ? { infusionDuration: request.infusion?.tInfBase } : {}),
  };
  const baseSeeds = buildMmRegimenSeeds({
    route,
    regimen,
    activePoints,
    linearSeed: request.linearSeed,
  });
  const seeds = withLag
    ? crossWithLagSeeds({
        baseSeeds,
        activePoints,
        regimen,
        lastLeadingBlqTimeBase: request.lag?.lastLeadingBlqTimeBase ?? null,
        hintTLagBase: request.lag?.hintTLagBase ?? null,
      })
    : baseSeeds;
  const transform = buildTransform({ regimen, withKa: isEv, tLagUpper, cMax });
  const lm = runRegimenLm({ seeds, transform, base, withLag, activePoints, sqrtWeights });
  const model = toModel(transform.toNatural(lm.params), base, withLag);

  const check = solveMichaelisMentenRegimenWithSensitivities(
    model,
    activePoints.map((pt) => pt.timeHours),
  );
  const finite =
    Number.isFinite(lm.sse) &&
    check.concentrations.every(Number.isFinite) &&
    check.sensitivities.every((row) => row.every(Number.isFinite));
  if (!finite) {
    return skip(
      `${label} did not converge on this ${regimenLabel(regimen)}: no candidate produced a finite ${
        regimen.kind === 'steady-state' ? 'periodic steady state (V_max ≤ F·D/τ saturation)' : 'piecewise RK4 trajectory'
      }.`,
    );
  }

  const extraWarnings: ModelWarning[] = [];
  if (regimen.kind === 'steady-state' && lm.params[1]! <= PHI_LOWER_BOUND + PHI_BOUNDARY_TOLERANCE) {
    extraWarnings.push({
      code: 'MM_SATURATION_BOUNDARY',
      severity: 'warning',
      message:
        'Fitted V_max sits at the steady-state saturation boundary V_max ≈ F·D/τ, where no periodic steady state exists; V_max and K_m are not identifiable from this Steady-State Interval.',
    });
  }
  if (lagWindow && model.tLag !== undefined) {
    const lagWarning = detectLagTimeBoundaryWarning(
      model.tLag,
      lagWindow.boundRefBase,
      displayUnits,
      lagWindow.boundLabel,
    );
    if (lagWarning) extraWarnings.push(lagWarning);
  }

  const effectiveDoseMg = doseMg * (bioavailability ?? 1);
  const tInfAutoEstimated = request.infusion?.tInfAutoEstimated ?? false;
  return assembleMmCandidateResult(
    {
      modelId,
      route,
      label,
      shortLabel,
      apparentParameters,
      fittedParamCount: paramCount,
      icParamCount: paramCount + (route === 'iv-infusion' && tInfAutoEstimated ? 1 : 0),
    },
    {
      activePoints,
      sqrtWeights,
      weightingScheme,
      displayUnits,
      rawDoseMg: doseMg,
      bioavailability,
      tInfAutoEstimated,
      lagTimeRationale: request.lag?.lagTimeRationale,
      effectiveDoseMg,
      cMax,
    },
    { model, extraWarnings, lm },
  );
}

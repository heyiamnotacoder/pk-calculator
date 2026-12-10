import {
  buildSkippedCandidate,
  MIN_MM_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  type ModelCandidateResult,
} from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
import {
  buildLagTimeSeeds,
  detectLagTimeBoundaryWarning,
  getLagTimeUpperBound,
  shiftPointsByLag,
} from '../compartmental/lagTimeBounds';
import {
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from '../fitting/levenbergMarquardt';
import {
  assembleMmCandidateResult,
  convertVmBaseToDisplay,
  getKmUpperLogBound,
} from './michaelisMentenAssembly';
import {
  solveMichaelisMentenExtravascular,
  solveMichaelisMentenExtravascularWithSensitivities,
} from './michaelisMentenExtravascularOde';
import { buildMmExtravascularSeeds } from './michaelisMentenSeeds';
import { computeObservationWeight } from '../fitting/modelDiagnostics';
import { type PeakSummary } from '../modelIdentification/routeInference';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from '../core/types';

type MmLagSeed = readonly [number, number, number, number, number];

function buildMmExtravascularLagSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly peak: PeakSummary;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly hintTLagBase: number | null;
}): readonly MmLagSeed[] {
  const { activePoints, feathering, peak, lastLeadingBlqTimeBase, hintTLagBase } = args;
  const tFirst = activePoints[0]!.timeHours;
  const lagSeeds = buildLagTimeSeeds({
    tFirstQuantBase: tFirst,
    lastLeadingBlqTimeBase,
    hintTLagBase,
    maxSeeds: 3,
  });

  const seeds: MmLagSeed[] = [];
  for (let i = 0; i < lagSeeds.length; i += 1) {
    const tLag = lagSeeds[i]!;
    const shifted = shiftPointsByLag(activePoints, tLag);
    const shiftedTMax = Math.max(peak.tMaxBase - tLag, 1e-3);
    const baseSeeds = buildMmExtravascularSeeds({
      activePoints: shifted,
      feathering,
      peakIndex: peak.peakIndex,
      tMaxBase: shiftedTMax,
    });
    const cap = i === 0 ? baseSeeds.length : Math.min(3, baseSeeds.length);
    for (let j = 0; j < cap; j += 1) {
      const [doseOverVd, vm, km, ka] = baseSeeds[j]!;
      seeds.push([doseOverVd, vm, km, ka, tLag]);
    }
  }
  return seeds;
}

function runMmExtravascularLagLm(args: {
  readonly seeds: readonly MmLagSeed[];
  readonly cMax: number;
  readonly tLagUpper: number;
  readonly times: readonly number[];
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
}): LevenbergMarquardtResult {
  const { seeds, cMax, tLagUpper, times, activePoints, sqrtWeights } = args;
  const lowerBounds = [-30, -20, -20, -15, 0];
  const upperBounds = [30, 20, getKmUpperLogBound(cMax), 10, tLagUpper];

  return runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    solveLevenbergMarquardt({
      initialParams: [
        Math.log(Math.max(seed[0], 1e-10)),
        Math.log(Math.max(seed[1], 1e-10)),
        Math.log(Math.max(seed[2], 1e-10)),
        Math.log(Math.max(seed[3], 1e-10)),
        seed[4],
      ],
      lowerBounds,
      upperBounds,
      maxIterations: 250,
      evaluateResiduals: ([lnS0, lnVm, lnKm, lnKa, tLag]) => {
        const preds = solveMichaelisMentenExtravascular(
          {
            doseOverVd: Math.exp(lnS0!),
            vm: Math.exp(lnVm!),
            km: Math.exp(lnKm!),
            ka: Math.exp(lnKa!),
            tLag: tLag!,
          },
          times,
        );
        return activePoints.map((pt, i) => sqrtWeights[i]! * (pt.concentrationBase - preds[i]!));
      },
      evaluateJacobian: ([lnS0, lnVm, lnKm, lnKa, tLag]) => {
        const s0 = Math.exp(lnS0!);
        const vm = Math.exp(lnVm!);
        const km = Math.exp(lnKm!);
        const ka = Math.exp(lnKa!);
        const { sensitivities } = solveMichaelisMentenExtravascularWithSensitivities(
          { doseOverVd: s0, vm, km, ka, tLag: tLag! },
          times,
        );
        return sensitivities.map((row, i) => {
          const sw = sqrtWeights[i]!;
          return [
            -sw * s0 * row[0]!,
            -sw * vm * row[1]!,
            -sw * km * row[2]!,
            -sw * ka * row[3]!,
            -sw * row[4]!,
          ];
        });
      },
    }),
  );
}

export function fitExtravascularMichaelisMentenWithLag(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly doseMg: number;
  readonly bioavailability: number | null;
  readonly peak: PeakSummary;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly hintTLagBase: number | null;
  readonly lagTimeRationale?: string;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    doseMg,
    bioavailability,
    peak,
    weightingScheme,
    feathering,
    lastLeadingBlqTimeBase,
    hintTLagBase,
    lagTimeRationale,
    displayUnits,
  } = args;

  const label = '1-Compartment Michaelis–Menten (Extravascular + t_lag)';
  const shortLabel = '1-Comp MM Extravascular (+t_lag)';
  const apparentParameters = bioavailability === null;
  const effectiveDoseMg = doseMg * (bioavailability ?? 1);

  if (activePoints.length < MIN_MM_EXTRAVASCULAR_TLAG_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-mm-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 5,
      apparentParameters,
      skipReason: `1-Compartment Michaelis–Menten Extravascular (+t_lag) model skipped: requires at least ${MIN_MM_EXTRAVASCULAR_TLAG_OBSERVATIONS} positive Observations (n ≥ k + 1, k = 5); only ${activePoints.length} available.`,
    });
  }

  const tFirstQuant = activePoints[0]!.timeHours;
  const tLagUpper = getLagTimeUpperBound(tFirstQuant);
  if (!(tLagUpper > 0)) {
    return buildSkippedCandidate({
      modelId: '1comp-mm-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 5,
      apparentParameters,
      skipReason:
        '1-Compartment Michaelis–Menten Extravascular (+t_lag) model skipped: Absorption Lag Time requires first quantifiable Observation at t > 0.',
    });
  }

  const times = activePoints.map((pt) => pt.timeHours);
  const cMax = Math.max(...activePoints.map((pt) => pt.concentrationBase));
  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildMmExtravascularLagSeeds({
    activePoints,
    feathering,
    peak,
    lastLeadingBlqTimeBase,
    hintTLagBase,
  });

  const bestLm = runMmExtravascularLagLm({
    seeds,
    cMax,
    tLagUpper,
    times,
    activePoints,
    sqrtWeights,
  });

  const doseOverVd = Math.exp(bestLm.params[0]!);
  const vm = Math.exp(bestLm.params[1]!);
  const km = Math.exp(bestLm.params[2]!);
  const ka = Math.exp(bestLm.params[3]!);
  const tLag = Math.min(tLagUpper, Math.max(0, bestLm.params[4]!));

  const lagWarning = detectLagTimeBoundaryWarning(tLag, tFirstQuant, displayUnits);

  return assembleMmCandidateResult(
    {
      modelId: '1comp-mm-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      apparentParameters,
      fittedParamCount: 5,
      icParamCount: 5,
    },
    {
      activePoints,
      sqrtWeights,
      weightingScheme,
      displayUnits,
      rawDoseMg: doseMg,
      bioavailability,
      lagTimeRationale,
      effectiveDoseMg,
      cMax,
    },
    {
      scale: doseOverVd,
      vm,
      km,
      ka,
      tLag,
      extraWarnings: lagWarning ? [lagWarning] : [],
      lm: bestLm,
      curveBase: { kind: 'mm-extravascular', doseOverVd, vm, km, ka, tLag },
      curveDisplay: {
        kind: 'mm-extravascular',
        doseOverVd: displayUnits.concentration.fromBase(doseOverVd),
        vm: convertVmBaseToDisplay(vm, displayUnits),
        km: displayUnits.concentration.fromBase(km),
        ka: displayUnits.rateConstant.fromBase(ka),
        tLag: displayUnits.time.fromBase(tLag),
      },
      solved: solveMichaelisMentenExtravascularWithSensitivities(
        { doseOverVd, vm, km, ka, tLag },
        times,
      ),
    },
  );
}

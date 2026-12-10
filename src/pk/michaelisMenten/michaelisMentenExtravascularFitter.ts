import {
  buildSkippedCandidate,
  MIN_MM_EXTRAVASCULAR_OBSERVATIONS,
  type ModelCandidateResult,
} from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
import {
  assembleMmCandidateResult,
  convertVmBaseToDisplay,
  getKmUpperLogBound,
  runLogSpaceMmLm,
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

export function fitExtravascularMichaelisMenten(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly doseMg: number;
  readonly bioavailability: number | null;
  readonly peak: PeakSummary;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    doseMg,
    bioavailability,
    peak,
    weightingScheme,
    feathering,
    displayUnits,
  } = args;

  const label = '1-Compartment Michaelis–Menten (Extravascular)';
  const shortLabel = '1-Comp MM Extravascular';
  const apparentParameters = bioavailability === null;
  const effectiveDoseMg = doseMg * (bioavailability ?? 1);

  if (activePoints.length < MIN_MM_EXTRAVASCULAR_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-mm-extravascular',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 4,
      apparentParameters,
      skipReason: `1-Compartment Michaelis–Menten Extravascular model skipped: requires at least ${MIN_MM_EXTRAVASCULAR_OBSERVATIONS} positive Observations (n > p, p = 4); only ${activePoints.length} available.`,
    });
  }

  const times = activePoints.map((pt) => pt.timeHours);
  const cMax = Math.max(...activePoints.map((pt) => pt.concentrationBase));
  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildMmExtravascularSeeds({
    activePoints,
    feathering,
    peakIndex: peak.peakIndex,
    tMaxBase: peak.tMaxBase,
  });

  const bestLm = runLogSpaceMmLm({
    seeds,
    lowerBounds: [-30, -20, -20, -15],
    upperBounds: [30, 20, getKmUpperLogBound(cMax), 10],
    activePoints,
    sqrtWeights,
    evaluateConcentrations: ([doseOverVd, vm, km, ka]) =>
      solveMichaelisMentenExtravascular(
        { doseOverVd: doseOverVd!, vm: vm!, km: km!, ka: ka! },
        times,
      ),
    evaluateSensitivities: ([doseOverVd, vm, km, ka]) =>
      solveMichaelisMentenExtravascularWithSensitivities(
        { doseOverVd: doseOverVd!, vm: vm!, km: km!, ka: ka! },
        times,
      ),
  });

  const doseOverVd = Math.exp(bestLm.params[0]!);
  const vm = Math.exp(bestLm.params[1]!);
  const km = Math.exp(bestLm.params[2]!);
  const ka = Math.exp(bestLm.params[3]!);

  return assembleMmCandidateResult(
    {
      modelId: '1comp-mm-extravascular',
      route: 'extravascular',
      label,
      shortLabel,
      apparentParameters,
      fittedParamCount: 4,
      icParamCount: 4,
    },
    {
      activePoints,
      sqrtWeights,
      weightingScheme,
      displayUnits,
      rawDoseMg: doseMg,
      bioavailability,
      effectiveDoseMg,
      cMax,
    },
    {
      scale: doseOverVd,
      vm,
      km,
      ka,
      lm: bestLm,
      curveBase: { kind: 'mm-extravascular', doseOverVd, vm, km, ka },
      curveDisplay: {
        kind: 'mm-extravascular',
        doseOverVd: displayUnits.concentration.fromBase(doseOverVd),
        vm: convertVmBaseToDisplay(vm, displayUnits),
        km: displayUnits.concentration.fromBase(km),
        ka: displayUnits.rateConstant.fromBase(ka),
      },
      solved: solveMichaelisMentenExtravascularWithSensitivities(
        { doseOverVd, vm, km, ka },
        times,
      ),
    },
  );
}

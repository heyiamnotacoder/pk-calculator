import {
  buildSkippedCandidate,
  MIN_MM_EXTRAVASCULAR_OBSERVATIONS,
  type ModelCandidateResult,
} from './compartmentalTypes';
import { type FeatheringResult } from './feathering';
import { runMultiSeedLevenbergMarquardt, solveLevenbergMarquardt } from './levenbergMarquardt';
import {
  assembleMmCandidateResult,
  convertVmBaseToDisplay,
  getKmUpperLogBound,
} from './michaelisMentenAssembly';
import {
  solveMichaelisMentenExtravascular,
  solveMichaelisMentenExtravascularWithSensitivities,
} from './michaelisMentenOde';
import { buildMmExtravascularSeeds } from './michaelisMentenSeeds';
import { computeObservationWeight } from './modelDiagnostics';
import { type PeakSummary } from './routeInference';
import { type QuantifiablePoint } from './terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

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
  const lnKmMax = getKmUpperLogBound(cMax);
  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildMmExtravascularSeeds({
    activePoints,
    feathering,
    peakIndex: peak.peakIndex,
    tMaxBase: peak.tMaxBase,
  });

  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    solveLevenbergMarquardt({
      initialParams: seed.map((v) => Math.log(Math.max(v, 1e-10))),
      lowerBounds: [-30, -20, -20, -15],
      upperBounds: [30, 20, lnKmMax, 10],
      evaluateResiduals: ([lnScale, lnVm, lnKm, lnKa]) => {
        const preds = solveMichaelisMentenExtravascular(
          {
            doseOverVd: Math.exp(lnScale!),
            vm: Math.exp(lnVm!),
            km: Math.exp(lnKm!),
            ka: Math.exp(lnKa!),
          },
          times,
        );
        return activePoints.map((pt, i) => sqrtWeights[i]! * (pt.concentrationBase - preds[i]!));
      },
      evaluateJacobian: ([lnScale, lnVm, lnKm, lnKa]) => {
        const doseOverVd = Math.exp(lnScale!);
        const vm = Math.exp(lnVm!);
        const km = Math.exp(lnKm!);
        const ka = Math.exp(lnKa!);
        const { sensitivities } = solveMichaelisMentenExtravascularWithSensitivities(
          { doseOverVd, vm, km, ka },
          times,
        );
        return sensitivities.map((s, i) => {
          const sw = sqrtWeights[i]!;
          return [-sw * doseOverVd * s[0]!, -sw * vm * s[1]!, -sw * km * s[2]!, -sw * ka * s[3]!];
        });
      },
    }),
  );

  const doseOverVd = Math.exp(bestLm.params[0]!);
  const vm = Math.exp(bestLm.params[1]!);
  const km = Math.exp(bestLm.params[2]!);
  const ka = Math.exp(bestLm.params[3]!);

  return assembleMmCandidateResult({
    modelId: '1comp-mm-extravascular',
    route: 'extravascular',
    label,
    shortLabel,
    activePoints,
    sqrtWeights,
    weightingScheme,
    displayUnits,
    effectiveDoseMg,
    apparentParameters,
    fittedParamCount: 4,
    icParamCount: 4,
    scale: doseOverVd,
    vm,
    km,
    ka,
    cMax,
    lm: bestLm,
    curveBase: { kind: 'mm-extravascular', doseOverVd, vm, km, ka },
    curveDisplay: {
      kind: 'mm-extravascular',
      doseOverVd: displayUnits.concentration.fromBase(doseOverVd),
      vm: convertVmBaseToDisplay(vm, displayUnits),
      km: displayUnits.concentration.fromBase(km),
      ka: displayUnits.rateConstant.fromBase(ka),
    },
    solved: solveMichaelisMentenExtravascularWithSensitivities({ doseOverVd, vm, km, ka }, times),
  });
}

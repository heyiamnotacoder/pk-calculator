import {
  buildSkippedCandidate,
  MIN_MM_IV_OBSERVATIONS,
  type ModelCandidateResult,
} from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
import { type LevenbergMarquardtResult } from '../fitting/levenbergMarquardt';
import {
  assembleMmCandidateResult,
  convertVmBaseToDisplay,
  getKmUpperLogBound,
  runLogSpaceMmLm,
} from './michaelisMentenAssembly';
import {
  solveMichaelisMentenIvBolus,
  solveMichaelisMentenIvBolusWithSensitivities,
  solveMichaelisMentenIvInfusion,
  solveMichaelisMentenIvInfusionWithSensitivities,
} from '../kinetics/michaelisMentenIvOde';
import { buildMmIvBolusSeeds, buildMmIvInfusionSeeds } from './michaelisMentenSeeds';
import { computeObservationWeight } from '../fitting/modelDiagnostics';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from '../core/types';

export interface MmInfusionCoreFit {
  readonly doseOverVd: number;
  readonly vm: number;
  readonly km: number;
  readonly lm: LevenbergMarquardtResult;
}

/** Deterministic Stage-2 LM core for 1-Comp MM IV Infusion at fixed infusion duration T_inf. */
export function solveIvInfusionMichaelisMentenCore(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly tInfBase: number;
  readonly kTermFallback: number;
  readonly sqrtWeights: readonly number[];
  readonly maxIterations?: number;
}): MmInfusionCoreFit {
  const { activePoints, tInfBase, kTermFallback, sqrtWeights, maxIterations } = args;
  const times = activePoints.map((pt) => pt.timeHours);
  const cMax = Math.max(...activePoints.map((pt) => pt.concentrationBase));
  const seeds = buildMmIvInfusionSeeds({ activePoints, tInfBase, kTermFallback });

  const bestLm = runLogSpaceMmLm({
    seeds,
    lowerBounds: [-30, -20, -20],
    upperBounds: [30, 20, getKmUpperLogBound(cMax)],
    activePoints,
    sqrtWeights,
    maxIterations,
    evaluateConcentrations: ([doseOverVd, vm, km]) =>
      solveMichaelisMentenIvInfusion(
        { doseOverVd: doseOverVd!, vm: vm!, km: km!, infusionDuration: tInfBase },
        times,
      ),
    evaluateSensitivities: ([doseOverVd, vm, km]) =>
      solveMichaelisMentenIvInfusionWithSensitivities(
        { doseOverVd: doseOverVd!, vm: vm!, km: km!, infusionDuration: tInfBase },
        times,
      ),
  });

  return {
    doseOverVd: Math.exp(bestLm.params[0]!),
    vm: Math.exp(bestLm.params[1]!),
    km: Math.exp(bestLm.params[2]!),
    lm: bestLm,
  };
}

export function fitIvBolusMichaelisMenten(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const { activePoints, effectiveDoseMg, weightingScheme, feathering, displayUnits } = args;
  const label = '1-Compartment Michaelis–Menten (IV Bolus)';
  const shortLabel = '1-Comp MM IV Bolus';

  if (activePoints.length < MIN_MM_IV_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-mm-iv-bolus',
      route: 'iv-bolus',
      label,
      shortLabel,
      parameterCount: 3,
      skipReason: `1-Compartment Michaelis–Menten IV Bolus model skipped: requires at least ${MIN_MM_IV_OBSERVATIONS} positive Observations (n > p, p = 3); only ${activePoints.length} available.`,
    });
  }

  const times = activePoints.map((pt) => pt.timeHours);
  const cMax = Math.max(...activePoints.map((pt) => pt.concentrationBase));
  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildMmIvBolusSeeds({ activePoints, feathering });

  const bestLm = runLogSpaceMmLm({
    seeds,
    lowerBounds: [-30, -20, -20],
    upperBounds: [30, 20, getKmUpperLogBound(cMax)],
    activePoints,
    sqrtWeights,
    evaluateConcentrations: ([c0, vm, km]) =>
      solveMichaelisMentenIvBolus({ c0: c0!, vm: vm!, km: km! }, times),
    evaluateSensitivities: ([c0, vm, km]) =>
      solveMichaelisMentenIvBolusWithSensitivities({ c0: c0!, vm: vm!, km: km! }, times),
  });

  const c0 = Math.exp(bestLm.params[0]!);
  const vm = Math.exp(bestLm.params[1]!);
  const km = Math.exp(bestLm.params[2]!);

  return assembleMmCandidateResult(
    {
      modelId: '1comp-mm-iv-bolus',
      route: 'iv-bolus',
      label,
      shortLabel,
      apparentParameters: false,
      fittedParamCount: 3,
      icParamCount: 3,
    },
    { activePoints, sqrtWeights, weightingScheme, displayUnits, effectiveDoseMg, cMax },
    {
      scale: c0,
      vm,
      km,
      lm: bestLm,
      curveBase: { kind: 'mm-iv-bolus', c0, vm, km },
      curveDisplay: {
        kind: 'mm-iv-bolus',
        c0: displayUnits.concentration.fromBase(c0),
        vm: convertVmBaseToDisplay(vm, displayUnits),
        km: displayUnits.concentration.fromBase(km),
      },
      solved: solveMichaelisMentenIvBolusWithSensitivities({ c0, vm, km }, times),
    },
  );
}

export function fitIvInfusionMichaelisMenten(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly tInfBase: number;
  readonly tInfAutoEstimated?: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    effectiveDoseMg,
    tInfBase,
    tInfAutoEstimated = false,
    weightingScheme,
    feathering,
    displayUnits,
  } = args;
  const label = '1-Compartment Michaelis–Menten (IV Infusion)';
  const shortLabel = '1-Comp MM IV Infusion';
  const icParamCount = tInfAutoEstimated ? 4 : 3;

  if (activePoints.length < MIN_MM_IV_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-mm-iv-infusion',
      route: 'iv-infusion',
      label,
      shortLabel,
      parameterCount: 3,
      skipReason: `1-Compartment Michaelis–Menten IV Infusion model skipped: requires at least ${MIN_MM_IV_OBSERVATIONS} positive Observations (n > p, p = 3); only ${activePoints.length} available.`,
    });
  }

  const times = activePoints.map((pt) => pt.timeHours);
  const cMax = Math.max(...activePoints.map((pt) => pt.concentrationBase));
  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const kTermFallback =
    feathering.terminalLineBase?.rate ?? feathering.oneCompInitialBase?.alpha ?? 0.15;

  const { doseOverVd, vm, km, lm } = solveIvInfusionMichaelisMentenCore({
    activePoints,
    tInfBase,
    kTermFallback,
    sqrtWeights,
  });

  return assembleMmCandidateResult(
    {
      modelId: '1comp-mm-iv-infusion',
      route: 'iv-infusion',
      label,
      shortLabel,
      apparentParameters: false,
      fittedParamCount: 3,
      icParamCount,
    },
    {
      activePoints,
      sqrtWeights,
      weightingScheme,
      displayUnits,
      tInfAutoEstimated,
      effectiveDoseMg,
      cMax,
    },
    {
      scale: doseOverVd,
      vm,
      km,
      lm,
      curveBase: { kind: 'mm-iv-infusion', doseOverVd, vm, km, infusionDuration: tInfBase },
      curveDisplay: {
        kind: 'mm-iv-infusion',
        doseOverVd: displayUnits.concentration.fromBase(doseOverVd),
        vm: convertVmBaseToDisplay(vm, displayUnits),
        km: displayUnits.concentration.fromBase(km),
        infusionDuration: displayUnits.time.fromBase(tInfBase),
      },
      solved: solveMichaelisMentenIvInfusionWithSensitivities(
        { doseOverVd, vm, km, infusionDuration: tInfBase },
        times,
      ),
    },
  );
}

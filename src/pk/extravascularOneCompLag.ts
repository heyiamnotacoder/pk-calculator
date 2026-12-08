import {
  buildSkippedCandidate,
  evaluateBatemanFactor,
  evaluateBatemanTimeDerivative,
  MIN_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  type ModelCandidateResult,
} from './compartmentalTypes';
import {
  assembleExtravascularOneCompCandidate,
  evaluateBatemanDerivatives,
} from './extravascularOneComp';
import { type FeatheringResult } from './feathering';
import {
  buildLagTimeSeeds,
  detectLagTimeBoundaryWarning,
  getLagTimeUpperBound,
} from './lagTimeBounds';
import {
  estimateWeightedLinearScale,
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from './levenbergMarquardt';
import { computeObservationWeight } from './modelDiagnostics';
import { summarizeTrajectoryPeak } from './routeInference';
import { type QuantifiablePoint } from './terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

type OneCompLagSeed = readonly [number, number, number, number];

function buildOneCompLagSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
  readonly lastLeadingBlqTimeBase: number | null;
}): readonly OneCompLagSeed[] {
  const { activePoints, feathering, sqrtWeights, flipFlop, lastLeadingBlqTimeBase } = args;
  const tFirst = activePoints[0]!.timeHours;
  const lagSeeds = buildLagTimeSeeds({
    tFirstQuantBase: tFirst,
    lastLeadingBlqTimeBase,
    maxSeeds: 5,
  });
  const baseSlow = feathering.terminalLineBase?.rate ?? feathering.oneCompInitialBase?.alpha ?? 0.1;
  const { tMaxBase } = summarizeTrajectoryPeak(activePoints);

  const seeds: OneCompLagSeed[] = [];
  const pushSeed = (kaRaw: number, keRaw: number, tLag: number) => {
    const ka = Math.max(kaRaw, 1e-4);
    const ke = Math.max(keRaw, 1e-4);
    const scale = estimateWeightedLinearScale(
      activePoints,
      (t) => evaluateBatemanFactor(ka, ke, t - tLag),
      sqrtWeights,
    );
    if (Number.isFinite(scale) && scale > 0) {
      seeds.push([scale, ka, ke, tLag]);
    }
  };

  for (const tLag of lagSeeds) {
    const shiftedTMax = Math.max(tMaxBase - tLag, 1e-3);
    const approxFast = Math.max(baseSlow * 2.5, 1.5 / shiftedTMax);
    if (flipFlop) {
      pushSeed(baseSlow, approxFast, tLag);
      pushSeed(baseSlow, baseSlow * 6, tLag);
    } else {
      pushSeed(approxFast, baseSlow, tLag);
      pushSeed(baseSlow * 6, baseSlow, tLag);
    }
  }

  return seeds;
}

function runOneCompLagLm(
  seed: OneCompLagSeed,
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
  tLagUpper: number,
): LevenbergMarquardtResult {
  return solveLevenbergMarquardt({
    initialParams: [
      Math.log(Math.max(seed[0], 1e-10)),
      Math.log(Math.max(seed[1], 1e-10)),
      Math.log(Math.max(seed[2], 1e-10)),
      seed[3],
    ],
    lowerBounds: [-30, -15, -15, 0],
    upperBounds: [30, 10, 10, tLagUpper],
    maxIterations: 250,
    evaluateResiduals: ([lnScale, lnKa, lnKe, tLag]) => {
      const scale = Math.exp(lnScale!);
      const ka = Math.exp(lnKa!);
      const ke = Math.exp(lnKe!);
      const lag = tLag!;
      return activePoints.map((pt, i) => {
        const pred = scale * evaluateBatemanFactor(ka, ke, pt.timeHours - lag);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnScale, lnKa, lnKe, tLag]) => {
      const scale = Math.exp(lnScale!);
      const ka = Math.exp(lnKa!);
      const ke = Math.exp(lnKe!);
      const lag = tLag!;
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const tau = pt.timeHours - lag;
        const [dScale, dKa, dKe] = evaluateBatemanDerivatives(scale, ka, ke, tau);
        const dTLag = -scale * evaluateBatemanTimeDerivative(ka, ke, tau);
        return [-sw * scale * dScale, -sw * ka * dKa, -sw * ke * dKe, -sw * dTLag];
      });
    },
  });
}

export function fitExtravascularOneCompartmentWithLag(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly doseMg: number;
  readonly bioavailability: number | null;
  readonly flipFlop: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly lagTimeRationale?: string;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    doseMg,
    bioavailability,
    flipFlop,
    weightingScheme,
    feathering,
    lastLeadingBlqTimeBase,
    lagTimeRationale,
    displayUnits,
  } = args;

  const label = '1-Compartment Linear (Extravascular + t_lag)';
  const shortLabel = '1-Comp Extravascular (+t_lag)';
  const apparentParameters = bioavailability === null;

  if (activePoints.length < MIN_EXTRAVASCULAR_TLAG_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 4,
      apparentParameters,
      skipReason: `1-Compartment Extravascular (+t_lag) model skipped: requires at least ${MIN_EXTRAVASCULAR_TLAG_OBSERVATIONS} positive Observations (n ≥ k + 1, k = 4); only ${activePoints.length} available.`,
    });
  }

  const tFirstQuant = activePoints[0]!.timeHours;
  const tLagUpper = getLagTimeUpperBound(tFirstQuant);
  if (!(tLagUpper > 0)) {
    return buildSkippedCandidate({
      modelId: '1comp-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 4,
      apparentParameters,
      skipReason:
        '1-Compartment Extravascular (+t_lag) model skipped: Absorption Lag Time requires first quantifiable Observation at t > 0.',
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildOneCompLagSeeds({
    activePoints,
    feathering,
    sqrtWeights,
    flipFlop,
    lastLeadingBlqTimeBase,
  });

  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runOneCompLagLm(seed, activePoints, sqrtWeights, tLagUpper),
  );

  let doseOverVd = Math.exp(bestLm.params[0]!);
  let ka = Math.exp(bestLm.params[1]!);
  let ke = Math.exp(bestLm.params[2]!);
  const tLag = Math.min(tLagUpper, Math.max(0, bestLm.params[3]!));

  if (flipFlop && ka > ke) {
    doseOverVd = (doseOverVd * ka) / ke;
    [ka, ke] = [ke, ka];
  }

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    const tau = pt.timeHours - tLag;
    const [dScale, dKa, dKe] = evaluateBatemanDerivatives(doseOverVd, ka, ke, tau);
    const dTLag = -doseOverVd * evaluateBatemanTimeDerivative(ka, ke, tau);
    return [sw * dScale, sw * dKa, sw * dKe, sw * dTLag];
  });

  const lagWarning = detectLagTimeBoundaryWarning(tLag, tFirstQuant, displayUnits);

  return assembleExtravascularOneCompCandidate({
    modelId: '1comp-extravascular-tlag',
    label,
    shortLabel,
    parameterCount: 4,
    activePoints,
    doseMg,
    bioavailability,
    weightingScheme,
    doseOverVd,
    ka,
    ke,
    tLag,
    lm: bestLm,
    weightedNaturalJacobian,
    extraWarnings: lagWarning ? [lagWarning] : [],
    lagTimeRationale,
    displayUnits,
  });
}

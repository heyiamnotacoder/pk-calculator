import {
  buildSkippedCandidate,
  MIN_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  type ModelCandidateResult,
} from '../compartmental/compartmentalTypes';
import { assembleExtravascularOneCompCandidate } from './extravascularOneComp';
import { type FeatheringResult } from '../feathering/feathering';
import {
  buildRegimenLagTimeSeeds,
  detectLagTimeBoundaryWarning,
  getLagTimeUpperBound,
  resolveLagTimeWindow,
} from '../compartmental/lagTimeBounds';
import {
  estimateWeightedLinearScale,
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from '../fitting/levenbergMarquardt';
import { computeObservationWeight } from '../fitting/modelDiagnostics';
import { summarizeTrajectoryPeak } from '../profile/trajectoryPeak';
import {
  evaluateRegimenBatemanDerivatives,
  evaluateRegimenBatemanFactor,
  evaluateRegimenBatemanTimeDerivative,
  SINGLE_DOSE_REGIMEN,
  type LinearDosingRegimen,
} from '../kinetics/dosingRegimen';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from '../core/types';

type OneCompLagSeed = readonly [number, number, number, number];

function buildOneCompLagSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly regimen: LinearDosingRegimen;
}): readonly OneCompLagSeed[] {
  const { activePoints, feathering, sqrtWeights, flipFlop, lastLeadingBlqTimeBase, regimen } = args;
  const { tMaxBase } = summarizeTrajectoryPeak(activePoints);
  const lagSeeds = buildRegimenLagTimeSeeds({
    activePoints,
    regimen,
    lastLeadingBlqTimeBase,
    maxSeeds: 5,
  });
  const baseSlow = feathering.terminalLineBase?.rate ?? feathering.oneCompInitialBase?.alpha ?? 0.1;

  const seeds: OneCompLagSeed[] = [];
  const pushSeed = (kaRaw: number, keRaw: number, tLag: number) => {
    const ka = Math.max(kaRaw, 1e-4);
    const ke = Math.max(keRaw, 1e-4);
    const scale = estimateWeightedLinearScale(
      activePoints,
      (t) => evaluateRegimenBatemanFactor(ka, ke, t, regimen, tLag),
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
  regimen: LinearDosingRegimen,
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
        const pred = scale * evaluateRegimenBatemanFactor(ka, ke, pt.timeHours, regimen, lag);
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
        const [dScale, dKa, dKe] = evaluateRegimenBatemanDerivatives(
          scale,
          ka,
          ke,
          pt.timeHours,
          regimen,
          lag,
        );
        const dTLag =
          -scale * evaluateRegimenBatemanTimeDerivative(ka, ke, pt.timeHours, regimen, lag);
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
  readonly regimen?: LinearDosingRegimen;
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
    regimen = SINGLE_DOSE_REGIMEN,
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

  const lagWindow = resolveLagTimeWindow(activePoints, regimen);
  const tLagUpper = getLagTimeUpperBound(lagWindow.boundRefBase);
  if (!(tLagUpper > 0)) {
    return buildSkippedCandidate({
      modelId: '1comp-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 4,
      apparentParameters,
      skipReason: `1-Compartment Extravascular (+t_lag) model skipped: Absorption Lag Time requires ${lagWindow.missingRequirement}.`,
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
    regimen,
  });

  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runOneCompLagLm(seed, activePoints, sqrtWeights, tLagUpper, regimen),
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
    const [dScale, dKa, dKe] = evaluateRegimenBatemanDerivatives(
      doseOverVd,
      ka,
      ke,
      pt.timeHours,
      regimen,
      tLag,
    );
    const dTLag =
      -doseOverVd * evaluateRegimenBatemanTimeDerivative(ka, ke, pt.timeHours, regimen, tLag);
    return [sw * dScale, sw * dKa, sw * dKe, sw * dTLag];
  });

  const lagWarning = detectLagTimeBoundaryWarning(
    tLag,
    lagWindow.boundRefBase,
    displayUnits,
    lagWindow.boundLabel,
  );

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
    regimen,
    lm: bestLm,
    weightedNaturalJacobian,
    extraWarnings: lagWarning ? [lagWarning] : [],
    lagTimeRationale,
    displayUnits,
  });
}

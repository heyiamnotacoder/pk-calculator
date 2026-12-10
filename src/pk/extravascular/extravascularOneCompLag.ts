import {
  buildSkippedCandidate,
  evaluateBatemanFactor,
  evaluateBatemanTimeDerivative,
  MIN_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  type ModelCandidateResult,
} from '../compartmental/compartmentalTypes';
import {
  assembleExtravascularOneCompCandidate,
  evaluateBatemanDerivatives,
} from './extravascularOneComp';
import { type FeatheringResult } from '../feathering/feathering';
import {
  buildLagTimeSeeds,
  buildSteadyStateLagTimeSeeds,
  detectLagTimeBoundaryWarning,
  getLagTimeUpperBound,
} from '../compartmental/lagTimeBounds';
import {
  estimateWeightedLinearScale,
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from '../fitting/levenbergMarquardt';
import { computeObservationWeight } from '../fitting/modelDiagnostics';
import { summarizeTrajectoryPeak } from '../modelIdentification/routeInference';
import {
  evaluateSteadyStateBatemanDerivatives,
  evaluateSteadyStateBatemanFactor,
  evaluateSteadyStateBatemanTimeDerivative,
} from '../kinetics/steadyStateMath';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
  resolveValidSteadyStateInterval,
  type DerivedDisplayUnits,
  type WeightingScheme,
} from '../core/types';

type OneCompLagSeed = readonly [number, number, number, number];

function buildOneCompLagSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly tau: number | null;
}): readonly OneCompLagSeed[] {
  const { activePoints, feathering, sqrtWeights, flipFlop, lastLeadingBlqTimeBase, tau } = args;
  const { tMaxBase } = summarizeTrajectoryPeak(activePoints);
  const tFirst = activePoints[0]!.timeHours;
  const lagSeeds =
    tau !== null
      ? buildSteadyStateLagTimeSeeds({
          activePoints,
          tMaxBase,
          tauBase: tau,
          maxSeeds: 5,
        })
      : buildLagTimeSeeds({
          tFirstQuantBase: tFirst,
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
      (t) =>
        tau !== null
          ? evaluateSteadyStateBatemanFactor(ka, ke, t, tau, tLag)
          : evaluateBatemanFactor(ka, ke, t - tLag),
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
  tau: number | null,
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
        const pred =
          scale *
          (tau !== null
            ? evaluateSteadyStateBatemanFactor(ka, ke, pt.timeHours, tau, lag)
            : evaluateBatemanFactor(ka, ke, pt.timeHours - lag));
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
        if (tau !== null) {
          const [dScale, dKa, dKe] = evaluateSteadyStateBatemanDerivatives(
            scale,
            ka,
            ke,
            pt.timeHours,
            tau,
            lag,
          );
          const dTLag =
            -scale * evaluateSteadyStateBatemanTimeDerivative(ka, ke, pt.timeHours, tau, lag);
          return [-sw * scale * dScale, -sw * ka * dKa, -sw * ke * dKe, -sw * dTLag];
        }
        const shifted = pt.timeHours - lag;
        const [dScale, dKa, dKe] = evaluateBatemanDerivatives(scale, ka, ke, shifted);
        const dTLag = -scale * evaluateBatemanTimeDerivative(ka, ke, shifted);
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
  readonly steadyStateIntervalHours?: number | null;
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
    steadyStateIntervalHours = null,
    lagTimeRationale,
    displayUnits,
  } = args;

  const label = '1-Compartment Linear (Extravascular + t_lag)';
  const shortLabel = '1-Comp Extravascular (+t_lag)';
  const apparentParameters = bioavailability === null;
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);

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

  const { tMaxBase } = summarizeTrajectoryPeak(activePoints);
  const tBoundRef = tau !== null ? Math.min(tMaxBase, tau) : activePoints[0]!.timeHours;
  const tLagUpper = getLagTimeUpperBound(tBoundRef);
  if (!(tLagUpper > 0)) {
    return buildSkippedCandidate({
      modelId: '1comp-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 4,
      apparentParameters,
      skipReason:
        tau !== null
          ? '1-Compartment Extravascular (+t_lag) model skipped: Absorption Lag Time requires a positive post-dose peak at t > 0.'
          : '1-Compartment Extravascular (+t_lag) model skipped: Absorption Lag Time requires first quantifiable Observation at t > 0.',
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
    tau,
  });

  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runOneCompLagLm(seed, activePoints, sqrtWeights, tLagUpper, tau),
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
    if (tau !== null) {
      const [dScale, dKa, dKe] = evaluateSteadyStateBatemanDerivatives(
        doseOverVd,
        ka,
        ke,
        pt.timeHours,
        tau,
        tLag,
      );
      const dTLag =
        -doseOverVd * evaluateSteadyStateBatemanTimeDerivative(ka, ke, pt.timeHours, tau, tLag);
      return [sw * dScale, sw * dKa, sw * dKe, sw * dTLag];
    }
    const shifted = pt.timeHours - tLag;
    const [dScale, dKa, dKe] = evaluateBatemanDerivatives(doseOverVd, ka, ke, shifted);
    const dTLag = -doseOverVd * evaluateBatemanTimeDerivative(ka, ke, shifted);
    return [sw * dScale, sw * dKa, sw * dKe, sw * dTLag];
  });

  const lagWarning = detectLagTimeBoundaryWarning(
    tLag,
    tBoundRef,
    displayUnits,
    tau !== null ? 'Tmax' : 't_first,quant',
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
    steadyStateIntervalHours: tau,
    lm: bestLm,
    weightedNaturalJacobian,
    extraWarnings: lagWarning ? [lagWarning] : [],
    lagTimeRationale,
    displayUnits,
  });
}

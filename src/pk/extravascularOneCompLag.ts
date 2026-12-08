import { buildCompartmentalDerivationTrace } from './compartmentalDerivationTrace';
import { buildExtravascularOneCompParameterList } from './compartmentalParams';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD,
  evaluateBatemanFactor,
  evaluateBatemanTimeDerivative,
  evaluateCurveParameters,
  MIN_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type ModelWarning,
} from './compartmentalTypes';
import { evaluateBatemanDerivatives } from './extravascularOneComp';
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
import {
  buildResiduals,
  computeFitMetrics,
  computeObservationWeight,
  computeRunsTest,
} from './modelDiagnostics';
import { computeParameterCovariance, toParameterMap } from './parameterUncertainty';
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
  const effectiveDoseMg = doseMg * (bioavailability ?? 1);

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

  const curveBase: ModelCurveParameters = {
    kind: 'extravascular-1comp',
    doseOverVd,
    ka,
    ke,
    tLag,
  };
  const curveDisplay: ModelCurveParameters = {
    kind: 'extravascular-1comp',
    doseOverVd: displayUnits.concentration.fromBase(doseOverVd),
    ka: displayUnits.rateConstant.fromBase(ka),
    ke: displayUnits.rateConstant.fromBase(ke),
    tLag: displayUnits.time.fromBase(tLag),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 4, bestLm.iterations, bestLm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    const tau = pt.timeHours - tLag;
    const [dScale, dKa, dKe] = evaluateBatemanDerivatives(doseOverVd, ka, ke, tau);
    const dTLag = -doseOverVd * evaluateBatemanTimeDerivative(ka, ke, tau);
    return [sw * dScale, sw * dKa, sw * dKe, sw * dTLag];
  });
  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const parameterList = buildExtravascularOneCompParameterList({
    doseOverVd,
    ka,
    ke,
    tLag,
    effectiveDoseMg,
    apparentParameters,
    displayUnits,
    covAnalysis,
  });

  const extraWarnings: ModelWarning[] = [];
  if (ka < ke) {
    const kaDisp = displayUnits.rateConstant.fromBase(ka);
    const keDisp = displayUnits.rateConstant.fromBase(ke);
    extraWarnings.push({
      code: 'FLIP_FLOP_KINETICS',
      severity: 'warning',
      message: `Flip-flop kinetics warning (ka = ${kaDisp.toPrecision(3)} < ke = ${keDisp.toPrecision(3)} ${displayUnits.rateConstant.label}): the Terminal Phase slope reflects slow absorption (ka) rather than systemic elimination (ke).`,
    });
  }
  const lagWarning = detectLagTimeBoundaryWarning(tLag, tFirstQuant, displayUnits);
  if (lagWarning) {
    extraWarnings.push(lagWarning);
  }

  const rateRatio = Math.max(ka, ke) / Math.min(ka, ke);
  const collapsedPhaseReason =
    rateRatio < COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD
      ? `Absorption and elimination rate constants are nearly identical (ratio = ${rateRatio.toFixed(2)} < ${COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD}); ka and ke are weakly separable.`
      : null;

  const { warnings, identifiable } = buildDiagnosticWarnings(
    parameterList,
    covAnalysis.singularJacobian,
    collapsedPhaseReason,
    metrics,
    runsTest,
    extraWarnings,
  );

  const parameters = toParameterMap(parameterList);
  const derivationTrace = buildCompartmentalDerivationTrace({
    modelId: '1comp-extravascular-tlag',
    label,
    apparentParameters,
    rawDoseMg: doseMg,
    effectiveDoseMg,
    bioavailability,
    lagTimeRationale,
    weightingScheme,
    curveDisplay,
    parameters,
    metrics,
    displayUnits,
  });

  return {
    modelId: '1comp-extravascular-tlag',
    route: 'extravascular',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: 4,
    rank: null,
    identifiable,
    apparentParameters,
    curveBase,
    curveDisplay,
    parameters,
    metrics,
    residuals,
    runsTest,
    warnings,
    derivationTrace,
  };
}

import { buildCompartmentalDerivationTrace } from './compartmentalDerivationTrace';
import {
  buildTwoCompIvParameterList,
  detectTwoCompCollapsedPhase,
} from './compartmentalParams';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  evaluateCurveParameters,
  evaluateInfusionBasis,
  evaluateInfusionBasisDerivative,
  MIN_TWO_COMP_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type ModelMacroParameters,
} from './compartmentalTypes';
import { type FeatheringResult } from './feathering';
import {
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
import {
  backScaleSteadyStateIntercept,
  evaluateSteadyStateInfusionBasis,
  evaluateSteadyStateInfusionBasisDerivative,
} from './steadyStateMath';
import { type QuantifiablePoint } from './terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

export function convertPostInterceptToBolusMacro(
  interceptAtZero: number,
  rate: number,
  tInfBase: number,
): number {
  const cAtTinf = interceptAtZero * Math.exp(-rate * tInfBase);
  const basisAtTinf = evaluateInfusionBasis(rate, tInfBase, tInfBase);
  return basisAtTinf > 1e-12 ? cAtTinf / basisAtTinf : interceptAtZero;
}

export function buildTwoCompInfusionSeeds(args: {
  readonly feathering: FeatheringResult | null;
  readonly oneCompBase: ModelMacroParameters | null;
  readonly tInfBase: number;
  readonly steadyStateIntervalHours?: number | null;
}): readonly (readonly [number, number, number, number])[] {
  const { feathering, oneCompBase, tInfBase, steadyStateIntervalHours = null } = args;
  const tau =
    steadyStateIntervalHours !== null && steadyStateIntervalHours > 0
      ? steadyStateIntervalHours
      : null;
  const seeds: Array<readonly [number, number, number, number]> = [];

  if (
    feathering?.status === 'valid-2comp' &&
    feathering.distributionLineBase &&
    feathering.terminalLineBase
  ) {
    const aBolusRaw = convertPostInterceptToBolusMacro(
      feathering.distributionLineBase.intercept,
      feathering.distributionLineBase.rate,
      tInfBase,
    );
    const bBolusRaw = convertPostInterceptToBolusMacro(
      feathering.terminalLineBase.intercept,
      feathering.terminalLineBase.rate,
      tInfBase,
    );
    const aBolus =
      tau !== null
        ? backScaleSteadyStateIntercept(aBolusRaw, feathering.distributionLineBase.rate, tau)
        : aBolusRaw;
    const bBolus =
      tau !== null
        ? backScaleSteadyStateIntercept(bBolusRaw, feathering.terminalLineBase.rate, tau)
        : bBolusRaw;
    if (aBolus > 0 && bBolus > 0) {
      seeds.push([
        aBolus,
        feathering.distributionLineBase.rate,
        bBolus,
        feathering.terminalLineBase.rate,
      ]);
    }
  }

  const baseA = oneCompBase?.A ?? feathering?.oneCompInitialBase?.A ?? 20;
  const baseK = oneCompBase?.alpha ?? feathering?.terminalLineBase?.rate ?? 0.15;
  seeds.push(
    [0.7 * baseA, 5.0 * baseK, 0.3 * baseA, 0.65 * baseK],
    [0.85 * baseA, 12.0 * baseK, 0.15 * baseA, 0.45 * baseK],
  );
  return seeds;
}

function runTwoCompInfusionLm(
  seed: readonly [number, number, number, number],
  activePoints: readonly QuantifiablePoint[],
  tInfBase: number,
  sqrtWeights: readonly number[],
  tau: number | null,
  maxIterations?: number,
): LevenbergMarquardtResult {
  const evalBasis = (rate: number, t: number) =>
    tau !== null
      ? evaluateSteadyStateInfusionBasis(rate, t, tInfBase, tau)
      : evaluateInfusionBasis(rate, t, tInfBase);
  const evalDeriv = (rate: number, t: number) =>
    tau !== null
      ? evaluateSteadyStateInfusionBasisDerivative(rate, t, tInfBase, tau)
      : evaluateInfusionBasisDerivative(rate, t, tInfBase);

  return solveLevenbergMarquardt({
    initialParams: seed.map((v) => Math.log(Math.max(v, 1e-10))),
    lowerBounds: [-30, -15, -30, -15],
    upperBounds: [30, 10, 30, 10],
    maxIterations,
    evaluateResiduals: ([lnA, lnAlpha, lnB, lnBeta]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      const B = Math.exp(lnB!);
      const beta = Math.exp(lnBeta!);
      return activePoints.map((pt, i) => {
        const pred = A * evalBasis(alpha, pt.timeHours) + B * evalBasis(beta, pt.timeHours);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnA, lnAlpha, lnB, lnBeta]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      const B = Math.exp(lnB!);
      const beta = Math.exp(lnBeta!);
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const basisA = evalBasis(alpha, pt.timeHours);
        const dBasisA = evalDeriv(alpha, pt.timeHours);
        const basisB = evalBasis(beta, pt.timeHours);
        const dBasisB = evalDeriv(beta, pt.timeHours);
        return [
          -sw * A * basisA,
          -sw * A * alpha * dBasisA,
          -sw * B * basisB,
          -sw * B * beta * dBasisB,
        ];
      });
    },
  });
}

export function solveIvInfusionTwoCompCore(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly tInfBase: number;
  readonly sqrtWeights: readonly number[];
  readonly seeds: readonly (readonly [number, number, number, number])[];
  readonly steadyStateIntervalHours?: number | null;
  readonly maxIterations?: number;
}): {
  readonly A: number;
  readonly alpha: number;
  readonly B: number;
  readonly beta: number;
  readonly lm: LevenbergMarquardtResult;
} {
  const {
    activePoints,
    tInfBase,
    sqrtWeights,
    seeds,
    steadyStateIntervalHours = null,
    maxIterations,
  } = args;
  const tau =
    steadyStateIntervalHours !== null && steadyStateIntervalHours > 0
      ? steadyStateIntervalHours
      : null;
  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runTwoCompInfusionLm(seed, activePoints, tInfBase, sqrtWeights, tau, maxIterations),
  );

  let A = Math.exp(bestLm.params[0]!);
  let alpha = Math.exp(bestLm.params[1]!);
  let B = Math.exp(bestLm.params[2]!);
  let beta = Math.exp(bestLm.params[3]!);

  if (alpha < beta) {
    [A, B] = [B, A];
    [alpha, beta] = [beta, alpha];
  }

  return { A, alpha, B, beta, lm: bestLm };
}

export function fitIvInfusionTwoCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly tInfBase: number;
  readonly tInfAutoEstimated?: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly oneCompBase: ModelMacroParameters | null;
  readonly steadyStateIntervalHours?: number | null;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    effectiveDoseMg,
    tInfBase,
    tInfAutoEstimated = false,
    weightingScheme,
    feathering,
    oneCompBase,
    steadyStateIntervalHours = null,
    displayUnits,
  } = args;
  const label = '2-Compartment Linear (IV Infusion)';
  const shortLabel = '2-Comp IV Infusion';
  const tau =
    steadyStateIntervalHours !== null && steadyStateIntervalHours > 0
      ? steadyStateIntervalHours
      : null;
  const tInfDisplay = displayUnits.time.fromBase(tInfBase);
  const icParamCount = tInfAutoEstimated ? 5 : 4;

  if (activePoints.length < MIN_TWO_COMP_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '2comp-iv-infusion',
      route: 'iv-infusion',
      label,
      shortLabel,
      parameterCount: 4,
      skipReason: `2-Compartment IV Infusion model skipped: requires at least ${MIN_TWO_COMP_OBSERVATIONS} positive Observations (n > p, p = 4); only ${activePoints.length} available.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildTwoCompInfusionSeeds({
    feathering,
    oneCompBase,
    tInfBase,
    steadyStateIntervalHours: tau,
  });
  const { A, alpha, B, beta, lm } = solveIvInfusionTwoCompCore({
    activePoints,
    tInfBase,
    sqrtWeights,
    seeds,
    steadyStateIntervalHours: tau,
  });

  const curveBase: ModelCurveParameters = {
    kind: 'iv-infusion',
    A,
    alpha,
    B,
    beta,
    infusionDuration: tInfBase,
    ...(tau !== null ? { steadyStateInterval: tau } : {}),
  };
  const curveDisplay: ModelCurveParameters = {
    kind: 'iv-infusion',
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: displayUnits.concentration.fromBase(B),
    beta: displayUnits.rateConstant.fromBase(beta),
    infusionDuration: tInfDisplay,
    ...(tau !== null ? { steadyStateInterval: displayUnits.time.fromBase(tau) } : {}),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 4, lm.iterations, lm.converged, icParamCount);

  const evalBasis = (rate: number, t: number) =>
    tau !== null
      ? evaluateSteadyStateInfusionBasis(rate, t, tInfBase, tau)
      : evaluateInfusionBasis(rate, t, tInfBase);
  const evalDeriv = (rate: number, t: number) =>
    tau !== null
      ? evaluateSteadyStateInfusionBasisDerivative(rate, t, tInfBase, tau)
      : evaluateInfusionBasisDerivative(rate, t, tInfBase);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    return [
      sw * evalBasis(alpha, pt.timeHours),
      sw * A * evalDeriv(alpha, pt.timeHours),
      sw * evalBasis(beta, pt.timeHours),
      sw * B * evalDeriv(beta, pt.timeHours),
    ];
  });
  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const parameterList = buildTwoCompIvParameterList({
    A,
    alpha,
    B,
    beta,
    effectiveDoseMg,
    aName: 'Distribution intercept (bolus-equiv.)',
    bName: 'Terminal intercept (bolus-equiv.)',
    displayUnits,
    covAnalysis,
  });

  const collapsedPhaseReason = detectTwoCompCollapsedPhase(A, alpha, B, beta);
  const { warnings, identifiable } = buildDiagnosticWarnings(
    parameterList,
    covAnalysis.singularJacobian,
    collapsedPhaseReason,
    metrics,
    runsTest,
  );

  const parameters = toParameterMap(parameterList);
  const derivationTrace = buildCompartmentalDerivationTrace({
    modelId: '2comp-iv-infusion',
    label,
    apparentParameters: false,
    rawDoseMg: effectiveDoseMg,
    effectiveDoseMg,
    tInfAutoEstimated,
    weightingScheme,
    curveDisplay,
    parameters,
    metrics,
    displayUnits,
  });

  return {
    modelId: '2comp-iv-infusion',
    route: 'iv-infusion',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: icParamCount,
    rank: null,
    identifiable,
    apparentParameters: false,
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

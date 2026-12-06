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
import { solveLevenbergMarquardt, type LevenbergMarquardtResult } from './levenbergMarquardt';
import {
  buildResiduals,
  computeFitMetrics,
  computeObservationWeight,
  computeRunsTest,
} from './modelDiagnostics';
import { computeParameterCovariance, toParameterMap } from './parameterUncertainty';
import { type QuantifiablePoint } from './terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

function convertPostInterceptToBolusMacro(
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
}): readonly (readonly [number, number, number, number])[] {
  const { feathering, oneCompBase, tInfBase } = args;
  const seeds: Array<readonly [number, number, number, number]> = [];

  if (
    feathering?.status === 'valid-2comp' &&
    feathering.distributionLineBase &&
    feathering.terminalLineBase
  ) {
    const aBolus = convertPostInterceptToBolusMacro(
      feathering.distributionLineBase.intercept,
      feathering.distributionLineBase.rate,
      tInfBase,
    );
    const bBolus = convertPostInterceptToBolusMacro(
      feathering.terminalLineBase.intercept,
      feathering.terminalLineBase.rate,
      tInfBase,
    );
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
  maxIterations?: number,
): LevenbergMarquardtResult {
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
        const pred =
          A * evaluateInfusionBasis(alpha, pt.timeHours, tInfBase) +
          B * evaluateInfusionBasis(beta, pt.timeHours, tInfBase);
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
        const basisA = evaluateInfusionBasis(alpha, pt.timeHours, tInfBase);
        const dBasisA = evaluateInfusionBasisDerivative(alpha, pt.timeHours, tInfBase);
        const basisB = evaluateInfusionBasis(beta, pt.timeHours, tInfBase);
        const dBasisB = evaluateInfusionBasisDerivative(beta, pt.timeHours, tInfBase);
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
  readonly maxIterations?: number;
}): {
  readonly A: number;
  readonly alpha: number;
  readonly B: number;
  readonly beta: number;
  readonly lm: LevenbergMarquardtResult;
} {
  const { activePoints, tInfBase, sqrtWeights, seeds, maxIterations } = args;
  let bestLm = runTwoCompInfusionLm(seeds[0]!, activePoints, tInfBase, sqrtWeights, maxIterations);
  for (let s = 1; s < seeds.length; s += 1) {
    const candidateLm = runTwoCompInfusionLm(
      seeds[s]!,
      activePoints,
      tInfBase,
      sqrtWeights,
      maxIterations,
    );
    if (Number.isFinite(candidateLm.sse) && candidateLm.sse < bestLm.sse) {
      bestLm = candidateLm;
    }
  }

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
    displayUnits,
  } = args;
  const label = '2-Compartment Linear (IV Infusion)';
  const shortLabel = '2-Comp IV Infusion';
  const tInfDisplay = displayUnits.time.fromBase(tInfBase);
  const icParamCount = tInfAutoEstimated ? 5 : 4;

  if (activePoints.length < MIN_TWO_COMP_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '2comp-iv-infusion',
      route: 'iv-infusion',
      label,
      shortLabel,
      parameterCount: 4,
      infusionDurationBase: tInfBase,
      infusionDurationDisplay: tInfDisplay,
      skipReason: `2-Compartment IV Infusion model skipped: requires at least ${MIN_TWO_COMP_OBSERVATIONS} positive Observations (n > p, p = 4); only ${activePoints.length} available.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildTwoCompInfusionSeeds({ feathering, oneCompBase, tInfBase });
  const { A, alpha, B, beta, lm } = solveIvInfusionTwoCompCore({
    activePoints,
    tInfBase,
    sqrtWeights,
    seeds,
  });

  const macroBase: ModelMacroParameters = { A, alpha, B, beta };
  const macroDisplay: ModelMacroParameters = {
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: displayUnits.concentration.fromBase(B),
    beta: displayUnits.rateConstant.fromBase(beta),
  };
  const curveBase: ModelCurveParameters = {
    kind: 'iv-infusion',
    ...macroBase,
    infusionDuration: tInfBase,
  };
  const curveDisplay: ModelCurveParameters = {
    kind: 'iv-infusion',
    ...macroDisplay,
    infusionDuration: tInfDisplay,
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 4, lm.iterations, lm.converged, icParamCount);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    return [
      sw * evaluateInfusionBasis(alpha, pt.timeHours, tInfBase),
      sw * A * evaluateInfusionBasisDerivative(alpha, pt.timeHours, tInfBase),
      sw * evaluateInfusionBasis(beta, pt.timeHours, tInfBase),
      sw * B * evaluateInfusionBasisDerivative(beta, pt.timeHours, tInfBase),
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
    infusionDurationBase: tInfBase,
    infusionDurationDisplay: tInfDisplay,
    flipFlopDetected: false,
    curveBase,
    curveDisplay,
    macroBase,
    macroDisplay,
    parameters: toParameterMap(parameterList),
    metrics,
    residuals,
    runsTest,
    warnings,
  };
}

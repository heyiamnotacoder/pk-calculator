import { buildCompartmentalDerivationTrace } from '../compartmental/compartmentalDerivationTrace';
import { buildIvThreeCompCompartmentalSteps } from './ivThreeCompTrace';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  evaluateCurveParameters,
  MIN_THREE_COMP_IV_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type ModelMacroParameters,
} from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
import {
  buildThreeCompIvParameterList,
  detectThreeCompIvCollapsedPhase,
  sortThreeCompMacro,
  type ThreeCompMacroTuple,
} from './ivThreeCompMath';
import { buildThreeCompInfusionSeeds } from './ivThreeCompSeeds';
import {
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from '../fitting/levenbergMarquardt';
import {
  buildResiduals,
  computeFitMetrics,
  computeObservationWeight,
  computeRunsTest,
} from '../fitting/modelDiagnostics';
import { computeParameterCovariance, toParameterMap } from '../fitting/parameterUncertainty';
import {
  evaluateInfusionBasisDerivativeForInterval,
  evaluateInfusionBasisForInterval,
} from '../kinetics/steadyStateMath';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
  resolveValidSteadyStateInterval,
  type DerivedDisplayUnits,
  type WeightingScheme,
} from '../core/types';

function runThreeCompInfusionLm(
  seed: ThreeCompMacroTuple,
  activePoints: readonly QuantifiablePoint[],
  tInfBase: number,
  sqrtWeights: readonly number[],
  tau: number | null,
  maxIterations = 320,
): LevenbergMarquardtResult {
  return solveLevenbergMarquardt({
    initialParams: seed.map((v) => Math.log(Math.max(v, 1e-10))),
    lowerBounds: [-30, -15, -30, -15, -30, -15],
    upperBounds: [30, 10, 30, 10, 30, 10],
    maxIterations,
    evaluateResiduals: ([lnA, lnAlpha, lnB, lnBeta, lnC, lnGamma]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      const B = Math.exp(lnB!);
      const beta = Math.exp(lnBeta!);
      const C = Math.exp(lnC!);
      const gamma = Math.exp(lnGamma!);
      return activePoints.map((pt, i) => {
        const pred =
          A * evaluateInfusionBasisForInterval(alpha, pt.timeHours, tInfBase, tau) +
          B * evaluateInfusionBasisForInterval(beta, pt.timeHours, tInfBase, tau) +
          C * evaluateInfusionBasisForInterval(gamma, pt.timeHours, tInfBase, tau);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnA, lnAlpha, lnB, lnBeta, lnC, lnGamma]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      const B = Math.exp(lnB!);
      const beta = Math.exp(lnBeta!);
      const C = Math.exp(lnC!);
      const gamma = Math.exp(lnGamma!);
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const basisA = evaluateInfusionBasisForInterval(alpha, pt.timeHours, tInfBase, tau);
        const dBasisA = evaluateInfusionBasisDerivativeForInterval(alpha, pt.timeHours, tInfBase, tau);
        const basisB = evaluateInfusionBasisForInterval(beta, pt.timeHours, tInfBase, tau);
        const dBasisB = evaluateInfusionBasisDerivativeForInterval(beta, pt.timeHours, tInfBase, tau);
        const basisC = evaluateInfusionBasisForInterval(gamma, pt.timeHours, tInfBase, tau);
        const dBasisC = evaluateInfusionBasisDerivativeForInterval(gamma, pt.timeHours, tInfBase, tau);
        return [
          -sw * A * basisA,
          -sw * A * alpha * dBasisA,
          -sw * B * basisB,
          -sw * B * beta * dBasisB,
          -sw * C * basisC,
          -sw * C * gamma * dBasisC,
        ];
      });
    },
  });
}

export function solveIvInfusionThreeCompCore(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly tInfBase: number;
  readonly sqrtWeights: readonly number[];
  readonly seeds: readonly ThreeCompMacroTuple[];
  readonly steadyStateIntervalHours?: number | null;
  readonly maxIterations?: number;
}): {
  readonly A: number;
  readonly alpha: number;
  readonly B: number;
  readonly beta: number;
  readonly C: number;
  readonly gamma: number;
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
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);
  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runThreeCompInfusionLm(seed, activePoints, tInfBase, sqrtWeights, tau, maxIterations),
  );
  const sorted = sortThreeCompMacro([
    Math.exp(bestLm.params[0]!),
    Math.exp(bestLm.params[1]!),
    Math.exp(bestLm.params[2]!),
    Math.exp(bestLm.params[3]!),
    Math.exp(bestLm.params[4]!),
    Math.exp(bestLm.params[5]!),
  ]);
  return { ...sorted, lm: bestLm };
}

export function fitIvInfusionThreeCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly tInfBase: number;
  readonly tInfAutoEstimated?: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly oneCompBase: ModelMacroParameters | null;
  readonly twoCompBase: ModelMacroParameters | null;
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
    twoCompBase,
    steadyStateIntervalHours = null,
    displayUnits,
  } = args;
  const label = '3-Compartment Linear (IV Infusion)';
  const shortLabel = '3-Comp IV Infusion';
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);
  const tInfDisplay = displayUnits.time.fromBase(tInfBase);
  const icParamCount = tInfAutoEstimated ? 7 : 6;

  if (activePoints.length < MIN_THREE_COMP_IV_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '3comp-iv-infusion',
      route: 'iv-infusion',
      label,
      shortLabel,
      parameterCount: 6,
      skipReason: `3-Compartment IV Infusion model skipped: requires at least ${MIN_THREE_COMP_IV_OBSERVATIONS} positive Observations (n > p, p = 6); only ${activePoints.length} available.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildThreeCompInfusionSeeds({
    activePoints,
    tInfBase,
    feathering,
    oneCompBase,
    twoCompBase,
    steadyStateIntervalHours: tau,
  });
  const { A, alpha, B, beta, C, gamma, lm } = solveIvInfusionThreeCompCore({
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
    C,
    gamma,
    infusionDuration: tInfBase,
    ...(tau !== null ? { steadyStateInterval: tau } : {}),
  };
  const curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'iv-infusion' }> = {
    kind: 'iv-infusion',
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: displayUnits.concentration.fromBase(B),
    beta: displayUnits.rateConstant.fromBase(beta),
    C: displayUnits.concentration.fromBase(C),
    gamma: displayUnits.rateConstant.fromBase(gamma),
    infusionDuration: tInfDisplay,
    ...(tau !== null ? { steadyStateInterval: displayUnits.time.fromBase(tau) } : {}),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 6, lm.iterations, lm.converged, icParamCount);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    return [
      sw * evaluateInfusionBasisForInterval(alpha, pt.timeHours, tInfBase, tau),
      sw * A * evaluateInfusionBasisDerivativeForInterval(alpha, pt.timeHours, tInfBase, tau),
      sw * evaluateInfusionBasisForInterval(beta, pt.timeHours, tInfBase, tau),
      sw * B * evaluateInfusionBasisDerivativeForInterval(beta, pt.timeHours, tInfBase, tau),
      sw * evaluateInfusionBasisForInterval(gamma, pt.timeHours, tInfBase, tau),
      sw * C * evaluateInfusionBasisDerivativeForInterval(gamma, pt.timeHours, tInfBase, tau),
    ];
  });
  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const parameterList = buildThreeCompIvParameterList({
    A,
    alpha,
    B,
    beta,
    C,
    gamma,
    effectiveDoseMg,
    aName: 'Rapid intercept (bolus-equiv.)',
    bName: 'Intermediate intercept (bolus-equiv.)',
    cName: 'Terminal intercept (bolus-equiv.)',
    displayUnits,
    covAnalysis,
  });

  const collapsedPhaseReason = detectThreeCompIvCollapsedPhase({
    A,
    alpha,
    B,
    beta,
    C,
    gamma,
    effectiveDoseMg,
  });
  const { warnings, identifiable } = buildDiagnosticWarnings(
    parameterList,
    covAnalysis.singularJacobian,
    collapsedPhaseReason,
    metrics,
    runsTest,
  );

  const parameters = toParameterMap(parameterList);
  const derivationTrace = buildCompartmentalDerivationTrace({
    modelId: '3comp-iv-infusion',
    label,
    apparentParameters: false,
    rawDoseMg: effectiveDoseMg,
    effectiveDoseMg,
    weightingScheme,
    curveDisplay,
    parameters,
    metrics,
    displayUnits,
    buildModelSteps: (scale) =>
      buildIvThreeCompCompartmentalSteps({
        modelId: '3comp-iv-infusion',
        curveDisplay,
        parameters,
        tInfAutoEstimated,
        ...scale,
        displayUnits,
      }),
  });

  return {
    modelId: '3comp-iv-infusion',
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

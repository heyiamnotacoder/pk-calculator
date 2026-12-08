import { buildCompartmentalDerivationTrace } from './compartmentalDerivationTrace';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  evaluateCurveParameters,
  MIN_THREE_COMP_IV_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type ModelMacroParameters,
} from './compartmentalTypes';
import { type FeatheringResult } from './feathering';
import {
  buildThreeCompIvParameterList,
  detectThreeCompIvCollapsedPhase,
  sortThreeCompMacro,
  type ThreeCompMacroTuple,
} from './ivThreeCompMath';
import { buildThreeCompBolusSeeds } from './ivThreeCompSeeds';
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
import { type QuantifiablePoint } from './terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

function runThreeCompBolusLm(
  seed: ThreeCompMacroTuple,
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
): LevenbergMarquardtResult {
  return solveLevenbergMarquardt({
    initialParams: seed.map((v) => Math.log(Math.max(v, 1e-10))),
    lowerBounds: [-30, -15, -30, -15, -30, -15],
    upperBounds: [30, 10, 30, 10, 30, 10],
    maxIterations: 320,
    evaluateResiduals: ([lnA, lnAlpha, lnB, lnBeta, lnC, lnGamma]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      const B = Math.exp(lnB!);
      const beta = Math.exp(lnBeta!);
      const C = Math.exp(lnC!);
      const gamma = Math.exp(lnGamma!);
      return activePoints.map((pt, i) => {
        const pred =
          A * Math.exp(-alpha * pt.timeHours) +
          B * Math.exp(-beta * pt.timeHours) +
          C * Math.exp(-gamma * pt.timeHours);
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
        const termA = A * Math.exp(-alpha * pt.timeHours);
        const termB = B * Math.exp(-beta * pt.timeHours);
        const termC = C * Math.exp(-gamma * pt.timeHours);
        const sw = sqrtWeights[i]!;
        return [
          -sw * termA,
          sw * termA * alpha * pt.timeHours,
          -sw * termB,
          sw * termB * beta * pt.timeHours,
          -sw * termC,
          sw * termC * gamma * pt.timeHours,
        ];
      });
    },
  });
}

export function fitIvBolusThreeCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly oneCompBase: ModelMacroParameters | null;
  readonly twoCompBase: ModelMacroParameters | null;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    oneCompBase,
    twoCompBase,
    displayUnits,
  } = args;
  const label = '3-Compartment Linear (IV Bolus)';
  const shortLabel = '3-Comp IV Bolus';

  if (activePoints.length < MIN_THREE_COMP_IV_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '3comp-iv-bolus',
      route: 'iv-bolus',
      label,
      shortLabel,
      parameterCount: 6,
      skipReason: `3-Compartment Linear model skipped: requires at least ${MIN_THREE_COMP_IV_OBSERVATIONS} positive Observations (n > p, p = 6); only ${activePoints.length} available.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildThreeCompBolusSeeds({ activePoints, feathering, oneCompBase, twoCompBase });
  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runThreeCompBolusLm(seed, activePoints, sqrtWeights),
  );

  const { A, alpha, B, beta, C, gamma } = sortThreeCompMacro([
    Math.exp(bestLm.params[0]!),
    Math.exp(bestLm.params[1]!),
    Math.exp(bestLm.params[2]!),
    Math.exp(bestLm.params[3]!),
    Math.exp(bestLm.params[4]!),
    Math.exp(bestLm.params[5]!),
  ]);

  const curveBase: ModelCurveParameters = { kind: 'iv-bolus', A, alpha, B, beta, C, gamma };
  const curveDisplay: ModelCurveParameters = {
    kind: 'iv-bolus',
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: displayUnits.concentration.fromBase(B),
    beta: displayUnits.rateConstant.fromBase(beta),
    C: displayUnits.concentration.fromBase(C),
    gamma: displayUnits.rateConstant.fromBase(gamma),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 6, bestLm.iterations, bestLm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const expA = Math.exp(-alpha * pt.timeHours);
    const expB = Math.exp(-beta * pt.timeHours);
    const expC = Math.exp(-gamma * pt.timeHours);
    const sw = sqrtWeights[i]!;
    return [
      sw * expA,
      -sw * A * pt.timeHours * expA,
      sw * expB,
      -sw * B * pt.timeHours * expB,
      sw * expC,
      -sw * C * pt.timeHours * expC,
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
    aName: 'Rapid distribution intercept',
    bName: 'Intermediate distribution intercept',
    cName: 'Terminal intercept',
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
    modelId: '3comp-iv-bolus',
    label,
    apparentParameters: false,
    rawDoseMg: effectiveDoseMg,
    effectiveDoseMg,
    weightingScheme,
    curveDisplay,
    parameters,
    metrics,
    displayUnits,
  });

  return {
    modelId: '3comp-iv-bolus',
    route: 'iv-bolus',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: 6,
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

import {
  buildTwoCompIvParameterList,
  detectTwoCompCollapsedPhase,
} from './compartmentalParams';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  evaluateIvBolusMacro,
  MIN_TWO_COMP_OBSERVATIONS,
  type ModelCandidateResult,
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

function buildTwoCompInitialSeeds(
  feathering: FeatheringResult,
  oneCompBase: ModelMacroParameters | null,
): readonly (readonly [number, number, number, number])[] {
  if (
    feathering.status === 'valid-2comp' &&
    feathering.distributionLineBase &&
    feathering.terminalLineBase
  ) {
    return [
      [
        feathering.distributionLineBase.intercept,
        feathering.distributionLineBase.rate,
        feathering.terminalLineBase.intercept,
        feathering.terminalLineBase.rate,
      ],
    ];
  }

  const baseA = oneCompBase?.A ?? feathering.oneCompInitialBase?.A ?? 10;
  const baseK = oneCompBase?.alpha ?? feathering.oneCompInitialBase?.alpha ?? 0.1;

  return [
    [0.65 * baseA, 4.0 * baseK, 0.35 * baseA, 0.65 * baseK],
    [0.8 * baseA, 10.0 * baseK, 0.2 * baseA, 0.45 * baseK],
  ];
}

function runTwoCompLm(
  seed: readonly [number, number, number, number],
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
): LevenbergMarquardtResult {
  return solveLevenbergMarquardt({
    initialParams: seed.map((v) => Math.log(Math.max(v, 1e-10))),
    lowerBounds: [-30, -15, -30, -15],
    upperBounds: [30, 10, 30, 10],
    evaluateResiduals: ([lnA, lnAlpha, lnB, lnBeta]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      const B = Math.exp(lnB!);
      const beta = Math.exp(lnBeta!);
      return activePoints.map((pt, i) => {
        const pred = A * Math.exp(-alpha * pt.timeHours) + B * Math.exp(-beta * pt.timeHours);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnA, lnAlpha, lnB, lnBeta]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      const B = Math.exp(lnB!);
      const beta = Math.exp(lnBeta!);
      return activePoints.map((pt, i) => {
        const termA = A * Math.exp(-alpha * pt.timeHours);
        const termB = B * Math.exp(-beta * pt.timeHours);
        const sw = sqrtWeights[i]!;
        return [
          -sw * termA,
          sw * termA * alpha * pt.timeHours,
          -sw * termB,
          sw * termB * beta * pt.timeHours,
        ];
      });
    },
  });
}

export function fitIvBolusTwoCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly oneCompBase: ModelMacroParameters | null;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const { activePoints, effectiveDoseMg, weightingScheme, feathering, oneCompBase, displayUnits } =
    args;
  const label = '2-Compartment Linear (IV Bolus)';
  const shortLabel = '2-Comp IV Bolus';

  if (activePoints.length < MIN_TWO_COMP_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '2comp-iv-bolus',
      route: 'iv-bolus',
      label,
      shortLabel,
      parameterCount: 4,
      skipReason: `2-Compartment Linear model skipped: requires at least ${MIN_TWO_COMP_OBSERVATIONS} positive Observations (n > p, p = 4); only ${activePoints.length} available.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildTwoCompInitialSeeds(feathering, oneCompBase);

  let bestLm = runTwoCompLm(seeds[0]!, activePoints, sqrtWeights);
  for (let s = 1; s < seeds.length; s += 1) {
    const candidateLm = runTwoCompLm(seeds[s]!, activePoints, sqrtWeights);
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

  const macroBase: ModelMacroParameters = { A, alpha, B, beta };
  const macroDisplay: ModelMacroParameters = {
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: displayUnits.concentration.fromBase(B),
    beta: displayUnits.rateConstant.fromBase(beta),
  };

  const predictionsBase = activePoints.map((pt) => evaluateIvBolusMacro(macroBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 4, bestLm.iterations, bestLm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const expA = Math.exp(-alpha * pt.timeHours);
    const expB = Math.exp(-beta * pt.timeHours);
    const sw = sqrtWeights[i]!;
    return [
      sw * expA,
      -sw * A * pt.timeHours * expA,
      sw * expB,
      -sw * B * pt.timeHours * expB,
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
    aName: 'Distribution intercept',
    bName: 'Terminal intercept',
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
    modelId: '2comp-iv-bolus',
    route: 'iv-bolus',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: 4,
    rank: null,
    identifiable,
    apparentParameters: false,
    infusionDurationBase: null,
    infusionDurationDisplay: null,
    flipFlopDetected: false,
    curveBase: { kind: 'iv-bolus', ...macroBase },
    curveDisplay: { kind: 'iv-bolus', ...macroDisplay },
    macroBase,
    macroDisplay,
    parameters: toParameterMap(parameterList),
    metrics,
    residuals,
    runsTest,
    warnings,
  };
}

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
import { buildThreeCompBolusSeeds } from './ivThreeCompSeeds';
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
  convertRegimenTime,
  evaluateRegimenBolusBasis,
  evaluateRegimenBolusBasisDerivative,
  SINGLE_DOSE_REGIMEN,
  type LinearDosingRegimen,
} from '../kinetics/dosingRegimen';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from '../core/types';

function runThreeCompBolusLm(
  seed: ThreeCompMacroTuple,
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
  regimen: LinearDosingRegimen,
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
          A * evaluateRegimenBolusBasis(alpha, pt.timeHours, regimen) +
          B * evaluateRegimenBolusBasis(beta, pt.timeHours, regimen) +
          C * evaluateRegimenBolusBasis(gamma, pt.timeHours, regimen);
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
        const bA = evaluateRegimenBolusBasis(alpha, pt.timeHours, regimen);
        const dbA = evaluateRegimenBolusBasisDerivative(alpha, pt.timeHours, regimen);
        const bB = evaluateRegimenBolusBasis(beta, pt.timeHours, regimen);
        const dbB = evaluateRegimenBolusBasisDerivative(beta, pt.timeHours, regimen);
        const bC = evaluateRegimenBolusBasis(gamma, pt.timeHours, regimen);
        const dbC = evaluateRegimenBolusBasisDerivative(gamma, pt.timeHours, regimen);
        return [
          -sw * A * bA,
          -sw * A * alpha * dbA,
          -sw * B * bB,
          -sw * B * beta * dbB,
          -sw * C * bC,
          -sw * C * gamma * dbC,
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
  readonly regimen?: LinearDosingRegimen;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    oneCompBase,
    twoCompBase,
    regimen = SINGLE_DOSE_REGIMEN,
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
  const seeds = buildThreeCompBolusSeeds({
    activePoints,
    feathering,
    oneCompBase,
    twoCompBase,
    regimen,
  });
  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runThreeCompBolusLm(seed, activePoints, sqrtWeights, regimen),
  );

  const { A, alpha, B, beta, C, gamma } = sortThreeCompMacro([
    Math.exp(bestLm.params[0]!),
    Math.exp(bestLm.params[1]!),
    Math.exp(bestLm.params[2]!),
    Math.exp(bestLm.params[3]!),
    Math.exp(bestLm.params[4]!),
    Math.exp(bestLm.params[5]!),
  ]);

  const curveBase: ModelCurveParameters = {
    kind: 'iv-bolus',
    A,
    alpha,
    B,
    beta,
    C,
    gamma,
    regimen,
  };
  const curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'iv-bolus' }> = {
    kind: 'iv-bolus',
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: displayUnits.concentration.fromBase(B),
    beta: displayUnits.rateConstant.fromBase(beta),
    C: displayUnits.concentration.fromBase(C),
    gamma: displayUnits.rateConstant.fromBase(gamma),
    regimen: convertRegimenTime(regimen, displayUnits.time.fromBase),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 6, bestLm.iterations, bestLm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    return [
      sw * evaluateRegimenBolusBasis(alpha, pt.timeHours, regimen),
      sw * A * evaluateRegimenBolusBasisDerivative(alpha, pt.timeHours, regimen),
      sw * evaluateRegimenBolusBasis(beta, pt.timeHours, regimen),
      sw * B * evaluateRegimenBolusBasisDerivative(beta, pt.timeHours, regimen),
      sw * evaluateRegimenBolusBasis(gamma, pt.timeHours, regimen),
      sw * C * evaluateRegimenBolusBasisDerivative(gamma, pt.timeHours, regimen),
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
    buildModelSteps: (scale) =>
      buildIvThreeCompCompartmentalSteps({
        modelId: '3comp-iv-bolus',
        curveDisplay,
        parameters,
        ...scale,
        displayUnits,
      }),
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

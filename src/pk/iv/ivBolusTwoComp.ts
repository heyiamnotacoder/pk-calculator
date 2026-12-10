import { buildCompartmentalDerivationTrace } from '../compartmental/compartmentalDerivationTrace';
import { buildIvBolusCompartmentalSteps } from './ivBolusCompartmentalTrace';
import {
  buildTwoCompIvParameterList,
  detectTwoCompCollapsedPhase,
} from '../compartmental/compartmentalParams';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  evaluateCurveParameters,
  MIN_TWO_COMP_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type ModelMacroParameters,
} from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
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
  backScaleRegimenIntercept,
  convertRegimenTime,
  evaluateRegimenBolusBasis,
  evaluateRegimenBolusBasisDerivative,
  SINGLE_DOSE_REGIMEN,
  type LinearDosingRegimen,
} from '../kinetics/dosingRegimen';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from '../core/types';

function buildTwoCompInitialSeeds(
  feathering: FeatheringResult,
  oneCompBase: ModelMacroParameters | null,
  regimen: LinearDosingRegimen,
): readonly (readonly [number, number, number, number])[] {
  if (
    feathering.status === 'valid-2comp' &&
    feathering.distributionLineBase &&
    feathering.terminalLineBase
  ) {
    const aDist = backScaleRegimenIntercept(
      feathering.distributionLineBase.intercept,
      feathering.distributionLineBase.rate,
      regimen,
    );
    const bTerm = backScaleRegimenIntercept(
      feathering.terminalLineBase.intercept,
      feathering.terminalLineBase.rate,
      regimen,
    );
    return [
      [
        aDist,
        feathering.distributionLineBase.rate,
        bTerm,
        feathering.terminalLineBase.rate,
      ],
    ];
  }

  const rawA =
    oneCompBase?.A ??
    (feathering.oneCompInitialBase
      ? backScaleRegimenIntercept(
          feathering.oneCompInitialBase.A,
          feathering.oneCompInitialBase.alpha,
          regimen,
        )
      : 10);
  const baseK = oneCompBase?.alpha ?? feathering.oneCompInitialBase?.alpha ?? 0.1;

  return [
    [0.65 * rawA, 4.0 * baseK, 0.35 * rawA, 0.65 * baseK],
    [0.8 * rawA, 10.0 * baseK, 0.2 * rawA, 0.45 * baseK],
  ];
}

function runTwoCompLm(
  seed: readonly [number, number, number, number],
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
  regimen: LinearDosingRegimen,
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
        const pred =
          A * evaluateRegimenBolusBasis(alpha, pt.timeHours, regimen) +
          B * evaluateRegimenBolusBasis(beta, pt.timeHours, regimen);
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
        const bA = evaluateRegimenBolusBasis(alpha, pt.timeHours, regimen);
        const dbA = evaluateRegimenBolusBasisDerivative(alpha, pt.timeHours, regimen);
        const bB = evaluateRegimenBolusBasis(beta, pt.timeHours, regimen);
        const dbB = evaluateRegimenBolusBasisDerivative(beta, pt.timeHours, regimen);
        return [-sw * A * bA, -sw * A * alpha * dbA, -sw * B * bB, -sw * B * beta * dbB];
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
  readonly regimen?: LinearDosingRegimen;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    oneCompBase,
    regimen = SINGLE_DOSE_REGIMEN,
    displayUnits,
  } = args;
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
  const seeds = buildTwoCompInitialSeeds(feathering, oneCompBase, regimen);
  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runTwoCompLm(seed, activePoints, sqrtWeights, regimen),
  );

  let A = Math.exp(bestLm.params[0]!);
  let alpha = Math.exp(bestLm.params[1]!);
  let B = Math.exp(bestLm.params[2]!);
  let beta = Math.exp(bestLm.params[3]!);

  if (alpha < beta) {
    [A, B] = [B, A];
    [alpha, beta] = [beta, alpha];
  }

  const curveBase: ModelCurveParameters = {
    kind: 'iv-bolus',
    A,
    alpha,
    B,
    beta,
    regimen,
  };
  const curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'iv-bolus' }> = {
    kind: 'iv-bolus',
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: displayUnits.concentration.fromBase(B),
    beta: displayUnits.rateConstant.fromBase(beta),
    regimen: convertRegimenTime(regimen, displayUnits.time.fromBase),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 4, bestLm.iterations, bestLm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    return [
      sw * evaluateRegimenBolusBasis(alpha, pt.timeHours, regimen),
      sw * A * evaluateRegimenBolusBasisDerivative(alpha, pt.timeHours, regimen),
      sw * evaluateRegimenBolusBasis(beta, pt.timeHours, regimen),
      sw * B * evaluateRegimenBolusBasisDerivative(beta, pt.timeHours, regimen),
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

  const parameters = toParameterMap(parameterList);
  const derivationTrace = buildCompartmentalDerivationTrace({
    modelId: '2comp-iv-bolus',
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
      buildIvBolusCompartmentalSteps({
        modelId: '2comp-iv-bolus',
        curveDisplay,
        parameters,
        ...scale,
        displayUnits,
      }),
  });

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

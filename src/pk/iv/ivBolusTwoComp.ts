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
  backScaleSteadyStateIntercept,
  steadyStateExpBasis,
  steadyStateExpBasisDerivative,
} from '../kinetics/steadyStateMath';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
  resolveValidSteadyStateInterval,
  type DerivedDisplayUnits,
  type WeightingScheme,
} from '../core/types';

function buildTwoCompInitialSeeds(
  feathering: FeatheringResult,
  oneCompBase: ModelMacroParameters | null,
  tau: number | null,
): readonly (readonly [number, number, number, number])[] {
  if (
    feathering.status === 'valid-2comp' &&
    feathering.distributionLineBase &&
    feathering.terminalLineBase
  ) {
    const aDist =
      tau !== null
        ? backScaleSteadyStateIntercept(
            feathering.distributionLineBase.intercept,
            feathering.distributionLineBase.rate,
            tau,
          )
        : feathering.distributionLineBase.intercept;
    const bTerm =
      tau !== null
        ? backScaleSteadyStateIntercept(
            feathering.terminalLineBase.intercept,
            feathering.terminalLineBase.rate,
            tau,
          )
        : feathering.terminalLineBase.intercept;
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
      ? tau !== null
        ? backScaleSteadyStateIntercept(
            feathering.oneCompInitialBase.A,
            feathering.oneCompInitialBase.alpha,
            tau,
          )
        : feathering.oneCompInitialBase.A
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
  tau: number | null,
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
          tau !== null
            ? A * steadyStateExpBasis(alpha, pt.timeHours, tau, true) +
              B * steadyStateExpBasis(beta, pt.timeHours, tau, true)
            : A * Math.exp(-alpha * pt.timeHours) + B * Math.exp(-beta * pt.timeHours);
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
        if (tau !== null) {
          const bA = steadyStateExpBasis(alpha, pt.timeHours, tau, true);
          const dbA = steadyStateExpBasisDerivative(alpha, pt.timeHours, tau, true);
          const bB = steadyStateExpBasis(beta, pt.timeHours, tau, true);
          const dbB = steadyStateExpBasisDerivative(beta, pt.timeHours, tau, true);
          return [-sw * A * bA, -sw * A * alpha * dbA, -sw * B * bB, -sw * B * beta * dbB];
        }
        const termA = A * Math.exp(-alpha * pt.timeHours);
        const termB = B * Math.exp(-beta * pt.timeHours);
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
  readonly steadyStateIntervalHours?: number | null;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    oneCompBase,
    steadyStateIntervalHours = null,
    displayUnits,
  } = args;
  const label = '2-Compartment Linear (IV Bolus)';
  const shortLabel = '2-Comp IV Bolus';
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);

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
  const seeds = buildTwoCompInitialSeeds(feathering, oneCompBase, tau);
  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runTwoCompLm(seed, activePoints, sqrtWeights, tau),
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
    ...(tau !== null ? { steadyStateInterval: tau } : {}),
  };
  const curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'iv-bolus' }> = {
    kind: 'iv-bolus',
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: displayUnits.concentration.fromBase(B),
    beta: displayUnits.rateConstant.fromBase(beta),
    ...(tau !== null ? { steadyStateInterval: displayUnits.time.fromBase(tau) } : {}),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 4, bestLm.iterations, bestLm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    if (tau !== null) {
      return [
        sw * steadyStateExpBasis(alpha, pt.timeHours, tau, true),
        sw * A * steadyStateExpBasisDerivative(alpha, pt.timeHours, tau, true),
        sw * steadyStateExpBasis(beta, pt.timeHours, tau, true),
        sw * B * steadyStateExpBasisDerivative(beta, pt.timeHours, tau, true),
      ];
    }
    const expA = Math.exp(-alpha * pt.timeHours);
    const expB = Math.exp(-beta * pt.timeHours);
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

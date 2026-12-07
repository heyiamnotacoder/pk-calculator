import { buildCompartmentalDerivationTrace } from './compartmentalDerivationTrace';
import { buildOneCompIvParameterList } from './compartmentalParams';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  evaluateCurveParameters,
  MIN_ONE_COMP_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
} from './compartmentalTypes';
import { type FeatheringResult } from './feathering';
import { solveLevenbergMarquardt } from './levenbergMarquardt';
import {
  buildResiduals,
  computeFitMetrics,
  computeObservationWeight,
  computeRunsTest,
} from './modelDiagnostics';
import { computeParameterCovariance, toParameterMap } from './parameterUncertainty';
import { type QuantifiablePoint } from './terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

export function fitIvBolusOneCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const { activePoints, effectiveDoseMg, weightingScheme, feathering, displayUnits } = args;
  const label = '1-Compartment Linear (IV Bolus)';
  const shortLabel = '1-Comp IV Bolus';

  if (activePoints.length < MIN_ONE_COMP_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-iv-bolus',
      route: 'iv-bolus',
      label,
      shortLabel,
      parameterCount: 2,
      skipReason: `1-Compartment Linear model requires at least ${MIN_ONE_COMP_OBSERVATIONS} positive Observations (n > p, p = 2); only ${activePoints.length} available.`,
    });
  }

  const init = feathering.oneCompInitialBase ?? {
    A: activePoints[0]!.concentrationBase,
    alpha: 0.1,
  };
  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );

  const lm = solveLevenbergMarquardt({
    initialParams: [Math.log(Math.max(init.A, 1e-12)), Math.log(Math.max(init.alpha, 1e-8))],
    lowerBounds: [-30, -15],
    upperBounds: [30, 10],
    evaluateResiduals: ([lnA, lnAlpha]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      return activePoints.map((pt, i) => {
        const pred = A * Math.exp(-alpha * pt.timeHours);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnA, lnAlpha]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      return activePoints.map((pt, i) => {
        const pred = A * Math.exp(-alpha * pt.timeHours);
        const sw = sqrtWeights[i]!;
        return [-sw * pred, sw * pred * alpha * pt.timeHours];
      });
    },
  });

  const A = Math.exp(lm.params[0]!);
  const alpha = Math.exp(lm.params[1]!);
  const curveBase: ModelCurveParameters = { kind: 'iv-bolus', A, alpha, B: null, beta: null };
  const curveDisplay: ModelCurveParameters = {
    kind: 'iv-bolus',
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: null,
    beta: null,
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 2, lm.iterations, lm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const expTerm = Math.exp(-alpha * pt.timeHours);
    const sw = sqrtWeights[i]!;
    return [sw * expTerm, -sw * A * pt.timeHours * expTerm];
  });
  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const parameterList = buildOneCompIvParameterList({
    A,
    k: alpha,
    effectiveDoseMg,
    interceptName: 'Intercept (C₀)',
    displayUnits,
    covAnalysis,
  });

  const { warnings, identifiable } = buildDiagnosticWarnings(
    parameterList,
    covAnalysis.singularJacobian,
    null,
    metrics,
    runsTest,
  );

  const parameters = toParameterMap(parameterList);
  const derivationTrace = buildCompartmentalDerivationTrace({
    modelId: '1comp-iv-bolus',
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
    modelId: '1comp-iv-bolus',
    route: 'iv-bolus',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: 2,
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

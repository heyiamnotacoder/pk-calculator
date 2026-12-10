import { buildCompartmentalDerivationTrace } from '../compartmental/compartmentalDerivationTrace';
import { buildIvBolusCompartmentalSteps } from './ivBolusCompartmentalTrace';
import { buildOneCompIvParameterList } from '../compartmental/compartmentalParams';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  evaluateCurveParameters,
  MIN_ONE_COMP_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
} from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
import { solveLevenbergMarquardt } from '../fitting/levenbergMarquardt';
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

export function fitIvBolusOneCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly regimen?: LinearDosingRegimen;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    regimen = SINGLE_DOSE_REGIMEN,
    displayUnits,
  } = args;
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

  const rawInit = feathering.oneCompInitialBase ?? {
    A: activePoints[0]!.concentrationBase,
    alpha: 0.1,
  };
  const init = {
    A: backScaleRegimenIntercept(rawInit.A, rawInit.alpha, regimen),
    alpha: rawInit.alpha,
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
        const basis = evaluateRegimenBolusBasis(alpha, pt.timeHours, regimen);
        return sqrtWeights[i]! * (pt.concentrationBase - A * basis);
      });
    },
    evaluateJacobian: ([lnA, lnAlpha]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const basis = evaluateRegimenBolusBasis(alpha, pt.timeHours, regimen);
        const dBasis = evaluateRegimenBolusBasisDerivative(alpha, pt.timeHours, regimen);
        return [-sw * A * basis, -sw * A * alpha * dBasis];
      });
    },
  });

  const A = Math.exp(lm.params[0]!);
  const alpha = Math.exp(lm.params[1]!);
  const curveBase: ModelCurveParameters = {
    kind: 'iv-bolus',
    A,
    alpha,
    B: null,
    beta: null,
    regimen,
  };
  const curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'iv-bolus' }> = {
    kind: 'iv-bolus',
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: null,
    beta: null,
    regimen: convertRegimenTime(regimen, displayUnits.time.fromBase),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 2, lm.iterations, lm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    const basis = evaluateRegimenBolusBasis(alpha, pt.timeHours, regimen);
    const dBasis = evaluateRegimenBolusBasisDerivative(alpha, pt.timeHours, regimen);
    return [sw * basis, sw * A * dBasis];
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
    buildModelSteps: (scale) =>
      buildIvBolusCompartmentalSteps({
        modelId: '1comp-iv-bolus',
        curveDisplay,
        parameters,
        ...scale,
        displayUnits,
      }),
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

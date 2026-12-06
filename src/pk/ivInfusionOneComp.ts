import { buildOneCompIvParameterList } from './compartmentalParams';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  evaluateCurveParameters,
  evaluateInfusionBasis,
  evaluateInfusionBasisDerivative,
  MIN_ONE_COMP_OBSERVATIONS,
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

export interface OneCompInfusionCoreFit {
  readonly A: number;
  readonly k: number;
  readonly lm: LevenbergMarquardtResult;
}

function estimateInfusionIntercept(
  activePoints: readonly QuantifiablePoint[],
  k: number,
  tInfBase: number,
  sqrtWeights: readonly number[],
): number {
  let num = 0;
  let den = 0;
  for (let i = 0; i < activePoints.length; i += 1) {
    const pt = activePoints[i]!;
    const w = sqrtWeights[i]! * sqrtWeights[i]!;
    const basis = evaluateInfusionBasis(k, pt.timeHours, tInfBase);
    num += w * pt.concentrationBase * basis;
    den += w * basis * basis;
  }
  if (den > 0 && Number.isFinite(num / den) && num / den > 0) {
    return num / den;
  }
  return Math.max(activePoints[0]?.concentrationBase ?? 1, 1e-3);
}

/** Deterministic Stage-2 LM core for 1-Comp IV Infusion at fixed infusion duration T_inf. */
export function solveIvInfusionOneCompCore(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly tInfBase: number;
  readonly kInitial: number;
  readonly sqrtWeights: readonly number[];
  readonly maxIterations?: number;
}): OneCompInfusionCoreFit {
  const { activePoints, tInfBase, kInitial, sqrtWeights, maxIterations } = args;
  const kSeed = Math.max(kInitial, 1e-4);
  const aSeed = estimateInfusionIntercept(activePoints, kSeed, tInfBase, sqrtWeights);

  const lm = solveLevenbergMarquardt({
    initialParams: [Math.log(Math.max(aSeed, 1e-12)), Math.log(Math.max(kSeed, 1e-8))],
    lowerBounds: [-30, -15],
    upperBounds: [30, 10],
    maxIterations,
    evaluateResiduals: ([lnA, lnK]) => {
      const A = Math.exp(lnA!);
      const k = Math.exp(lnK!);
      return activePoints.map((pt, i) => {
        const pred = A * evaluateInfusionBasis(k, pt.timeHours, tInfBase);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnA, lnK]) => {
      const A = Math.exp(lnA!);
      const k = Math.exp(lnK!);
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const basis = evaluateInfusionBasis(k, pt.timeHours, tInfBase);
        const dBasisDk = evaluateInfusionBasisDerivative(k, pt.timeHours, tInfBase);
        return [-sw * A * basis, -sw * A * k * dBasisDk];
      });
    },
  });

  return {
    A: Math.exp(lm.params[0]!),
    k: Math.exp(lm.params[1]!),
    lm,
  };
}

export function fitIvInfusionOneCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly tInfBase: number;
  readonly tInfAutoEstimated?: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    effectiveDoseMg,
    tInfBase,
    tInfAutoEstimated = false,
    weightingScheme,
    feathering,
    displayUnits,
  } = args;
  const label = '1-Compartment Linear (IV Infusion)';
  const shortLabel = '1-Comp IV Infusion';
  const tInfDisplay = displayUnits.time.fromBase(tInfBase);
  const icParamCount = tInfAutoEstimated ? 3 : 2;

  if (activePoints.length < MIN_ONE_COMP_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-iv-infusion',
      route: 'iv-infusion',
      label,
      shortLabel,
      parameterCount: 2,
      infusionDurationBase: tInfBase,
      infusionDurationDisplay: tInfDisplay,
      skipReason: `1-Compartment IV Infusion model requires at least ${MIN_ONE_COMP_OBSERVATIONS} positive Observations (n > p, p = 2); only ${activePoints.length} available.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const kInitial =
    feathering.terminalLineBase?.rate ?? feathering.oneCompInitialBase?.alpha ?? 0.15;

  const { A, k, lm } = solveIvInfusionOneCompCore({
    activePoints,
    tInfBase,
    kInitial,
    sqrtWeights,
  });

  const macroBase: ModelMacroParameters = { A, alpha: k, B: null, beta: null };
  const macroDisplay: ModelMacroParameters = {
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(k),
    B: null,
    beta: null,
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
  const metrics = computeFitMetrics(residuals, 2, lm.iterations, lm.converged, icParamCount);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    const basis = evaluateInfusionBasis(k, pt.timeHours, tInfBase);
    const dBasisDk = evaluateInfusionBasisDerivative(k, pt.timeHours, tInfBase);
    return [sw * basis, sw * A * dBasisDk];
  });
  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const parameterList = buildOneCompIvParameterList({
    A,
    k,
    effectiveDoseMg,
    interceptName: 'Bolus-equivalent intercept (D/Vd)',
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

  return {
    modelId: '1comp-iv-infusion',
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

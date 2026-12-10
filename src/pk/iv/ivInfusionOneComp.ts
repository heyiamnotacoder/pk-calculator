import { buildCompartmentalDerivationTrace } from '../compartmental/compartmentalDerivationTrace';
import { buildIvInfusionCompartmentalSteps } from './ivInfusionCompartmentalTrace';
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
import {
  estimateWeightedLinearScale,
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

export interface OneCompInfusionCoreFit {
  readonly A: number;
  readonly k: number;
  readonly lm: LevenbergMarquardtResult;
}

/** Deterministic Stage-2 LM core for 1-Comp IV Infusion at fixed infusion duration T_inf. */
export function solveIvInfusionOneCompCore(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly tInfBase: number;
  readonly kInitial: number;
  readonly sqrtWeights: readonly number[];
  readonly steadyStateIntervalHours?: number | null;
  readonly maxIterations?: number;
}): OneCompInfusionCoreFit {
  const {
    activePoints,
    tInfBase,
    kInitial,
    sqrtWeights,
    steadyStateIntervalHours = null,
    maxIterations,
  } = args;
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);

  const kSeed = Math.max(kInitial, 1e-4);
  const aSeed = estimateWeightedLinearScale(
    activePoints,
    (t) => evaluateInfusionBasisForInterval(kSeed, t, tInfBase, tau),
    sqrtWeights,
  );

  const lm = solveLevenbergMarquardt({
    initialParams: [Math.log(Math.max(aSeed, 1e-12)), Math.log(Math.max(kSeed, 1e-8))],
    lowerBounds: [-30, -15],
    upperBounds: [30, 10],
    maxIterations,
    evaluateResiduals: ([lnA, lnK]) => {
      const A = Math.exp(lnA!);
      const k = Math.exp(lnK!);
      return activePoints.map((pt, i) => {
        const pred = A * evaluateInfusionBasisForInterval(k, pt.timeHours, tInfBase, tau);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnA, lnK]) => {
      const A = Math.exp(lnA!);
      const k = Math.exp(lnK!);
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const basis = evaluateInfusionBasisForInterval(k, pt.timeHours, tInfBase, tau);
        const dBasisDk = evaluateInfusionBasisDerivativeForInterval(k, pt.timeHours, tInfBase, tau);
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
    steadyStateIntervalHours = null,
    displayUnits,
  } = args;
  const label = '1-Compartment Linear (IV Infusion)';
  const shortLabel = '1-Comp IV Infusion';
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);
  const tInfDisplay = displayUnits.time.fromBase(tInfBase);
  const icParamCount = tInfAutoEstimated ? 3 : 2;

  if (activePoints.length < MIN_ONE_COMP_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-iv-infusion',
      route: 'iv-infusion',
      label,
      shortLabel,
      parameterCount: 2,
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
    steadyStateIntervalHours: tau,
  });

  const curveBase: ModelCurveParameters = {
    kind: 'iv-infusion',
    A,
    alpha: k,
    B: null,
    beta: null,
    infusionDuration: tInfBase,
    ...(tau !== null ? { steadyStateInterval: tau } : {}),
  };
  const curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'iv-infusion' }> = {
    kind: 'iv-infusion',
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(k),
    B: null,
    beta: null,
    infusionDuration: tInfDisplay,
    ...(tau !== null ? { steadyStateInterval: displayUnits.time.fromBase(tau) } : {}),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 2, lm.iterations, lm.converged, icParamCount);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    const basis = evaluateInfusionBasisForInterval(k, pt.timeHours, tInfBase, tau);
    const dBasisDk = evaluateInfusionBasisDerivativeForInterval(k, pt.timeHours, tInfBase, tau);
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

  const parameters = toParameterMap(parameterList);
  const derivationTrace = buildCompartmentalDerivationTrace({
    modelId: '1comp-iv-infusion',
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
      buildIvInfusionCompartmentalSteps({
        modelId: '1comp-iv-infusion',
        curveDisplay,
        parameters,
        tInfAutoEstimated,
        ...scale,
        displayUnits,
      }),
  });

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

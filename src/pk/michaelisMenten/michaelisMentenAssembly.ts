import { buildCompartmentalDerivationTrace } from '../compartmental/compartmentalDerivationTrace';
import { buildMmCompartmentalSteps } from './mmCompartmentalTrace';
import {
  buildMichaelisMentenParameterList,
  detectUnsaturatedMmCollapse,
} from '../compartmental/compartmentalParams';
import {
  buildDiagnosticWarnings,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type ModelWarning,
} from '../compartmental/compartmentalTypes';
import {
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from '../fitting/levenbergMarquardt';
import { buildResiduals, computeFitMetrics, computeRunsTest } from '../fitting/modelDiagnostics';
import { computeParameterCovariance, toParameterMap } from '../fitting/parameterUncertainty';
import { type MmSensitivityResult } from '../fitting/rk4Solver';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type StructuralModelId,
  type WeightingScheme,
} from '../core/types';

export function convertVmBaseToDisplay(vmBase: number, displayUnits: DerivedDisplayUnits): number {
  return displayUnits.concentration.fromBase(vmBase) * displayUnits.rateConstant.fromBase(1);
}

export function getKmUpperLogBound(cMaxBase: number): number {
  return Math.log(Math.max(cMaxBase * 200, 1e4));
}

/** Shared deterministic log-space multi-seed LM runner for Michaelis–Menten ODE models. */
export function runLogSpaceMmLm<TSeed extends readonly number[]>(args: {
  readonly seeds: readonly TSeed[];
  readonly lowerBounds: readonly number[];
  readonly upperBounds: readonly number[];
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
  readonly maxIterations?: number;
  readonly evaluateConcentrations: (naturalParams: readonly number[]) => readonly number[];
  readonly evaluateSensitivities: (naturalParams: readonly number[]) => MmSensitivityResult;
}): LevenbergMarquardtResult {
  const {
    seeds,
    lowerBounds,
    upperBounds,
    activePoints,
    sqrtWeights,
    maxIterations,
    evaluateConcentrations,
    evaluateSensitivities,
  } = args;

  return runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    solveLevenbergMarquardt({
      initialParams: seed.map((v) => Math.log(Math.max(v, 1e-10))),
      lowerBounds,
      upperBounds,
      maxIterations,
      evaluateResiduals: (lnParams) => {
        const natural = lnParams.map((v) => Math.exp(v));
        const preds = evaluateConcentrations(natural);
        return activePoints.map((pt, i) => sqrtWeights[i]! * (pt.concentrationBase - preds[i]!));
      },
      evaluateJacobian: (lnParams) => {
        const natural = lnParams.map((v) => Math.exp(v));
        const { sensitivities } = evaluateSensitivities(natural);
        return sensitivities.map((row, i) => {
          const sw = sqrtWeights[i]!;
          return row.map((deriv, j) => -sw * natural[j]! * deriv);
        });
      },
    }),
  );
}

export interface MmCandidateDescriptor {
  readonly modelId: StructuralModelId;
  readonly route: AdministrationRoute;
  readonly label: string;
  readonly shortLabel: string;
  readonly apparentParameters: boolean;
  readonly fittedParamCount: number;
  readonly icParamCount: number;
}

export interface MmCandidateFitContext {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
  readonly weightingScheme: WeightingScheme;
  readonly displayUnits: DerivedDisplayUnits;
  readonly rawDoseMg?: number;
  readonly bioavailability?: number | null;
  readonly tInfAutoEstimated?: boolean;
  readonly lagTimeRationale?: string;
  readonly effectiveDoseMg: number;
  readonly cMax: number;
}

type MmCurveParameters = Extract<
  ModelCurveParameters,
  { readonly kind: 'mm-iv-bolus' | 'mm-iv-infusion' | 'mm-extravascular' }
>;

export interface MmCandidateSolution {
  readonly scale: number;
  readonly vm: number;
  readonly km: number;
  readonly ka?: number;
  readonly tLag?: number;
  readonly extraWarnings?: readonly ModelWarning[];
  readonly lm: LevenbergMarquardtResult;
  readonly curveBase: ModelCurveParameters;
  readonly curveDisplay: MmCurveParameters;
  readonly solved: MmSensitivityResult;
}

export function assembleMmCandidateResult(
  descriptor: MmCandidateDescriptor,
  context: MmCandidateFitContext,
  solution: MmCandidateSolution,
): ModelCandidateResult {
  const {
    modelId,
    route,
    label,
    shortLabel,
    apparentParameters,
    fittedParamCount,
    icParamCount,
  } = descriptor;
  const { activePoints, sqrtWeights, weightingScheme, displayUnits, effectiveDoseMg, cMax } =
    context;
  const { scale, vm, km, ka, tLag, extraWarnings = [], lm, curveBase, curveDisplay, solved } =
    solution;

  const residuals = buildResiduals(
    activePoints,
    solved.concentrations,
    weightingScheme,
    displayUnits,
  );
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(
    residuals,
    fittedParamCount,
    lm.iterations,
    lm.converged,
    icParamCount,
  );

  const weightedNaturalJacobian = solved.sensitivities.map((s, i) => {
    const sw = sqrtWeights[i]!;
    return s.map((entry) => sw * entry);
  });
  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const parameterList = buildMichaelisMentenParameterList({
    scale,
    vm,
    km,
    ka,
    tLag,
    effectiveDoseMg,
    apparentParameters,
    displayUnits,
    covAnalysis,
  });

  const unsaturatedReason = detectUnsaturatedMmCollapse(km, cMax, displayUnits);
  const { warnings, identifiable } = buildDiagnosticWarnings(
    parameterList,
    covAnalysis.singularJacobian,
    unsaturatedReason,
    metrics,
    runsTest,
    extraWarnings,
    'UNSATURATED_MM_COLLAPSE',
  );

  const parameters = toParameterMap(parameterList);
  const derivationTrace = buildCompartmentalDerivationTrace({
    modelId,
    label,
    apparentParameters,
    rawDoseMg: context.rawDoseMg ?? effectiveDoseMg,
    effectiveDoseMg,
    bioavailability: context.bioavailability,
    weightingScheme,
    curveDisplay,
    parameters,
    metrics,
    displayUnits,
    buildModelSteps: (scale) =>
      buildMmCompartmentalSteps({
        curveDisplay,
        parameters,
        apparentParameters,
        bioavailability: context.bioavailability,
        tInfAutoEstimated: context.tInfAutoEstimated,
        lagTimeRationale: context.lagTimeRationale,
        ...scale,
        displayUnits,
      }),
  });

  return {
    modelId,
    route,
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: icParamCount,
    rank: null,
    identifiable,
    apparentParameters,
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

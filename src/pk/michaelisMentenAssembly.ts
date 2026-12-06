import {
  buildMichaelisMentenParameterList,
  detectUnsaturatedMmCollapse,
} from './compartmentalParams';
import {
  buildDiagnosticWarnings,
  type ModelCandidateResult,
  type ModelCurveParameters,
} from './compartmentalTypes';
import { type LevenbergMarquardtResult } from './levenbergMarquardt';
import { type MmSensitivityResult } from './michaelisMentenOde';
import { buildResiduals, computeFitMetrics, computeRunsTest } from './modelDiagnostics';
import { computeParameterCovariance, toParameterMap } from './parameterUncertainty';
import { type QuantifiablePoint } from './terminalPhase';
import {
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type StructuralModelId,
  type WeightingScheme,
} from './types';

export function convertVmBaseToDisplay(vmBase: number, displayUnits: DerivedDisplayUnits): number {
  return displayUnits.concentration.fromBase(vmBase) * displayUnits.rateConstant.fromBase(1);
}

export function getKmUpperLogBound(cMaxBase: number): number {
  return Math.log(Math.max(cMaxBase * 200, 1e4));
}

export function assembleMmCandidateResult(args: {
  readonly modelId: StructuralModelId;
  readonly route: AdministrationRoute;
  readonly label: string;
  readonly shortLabel: string;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
  readonly weightingScheme: WeightingScheme;
  readonly displayUnits: DerivedDisplayUnits;
  readonly effectiveDoseMg: number;
  readonly apparentParameters: boolean;
  readonly fittedParamCount: number;
  readonly icParamCount: number;
  readonly scale: number;
  readonly vm: number;
  readonly km: number;
  readonly ka?: number;
  readonly cMax: number;
  readonly lm: LevenbergMarquardtResult;
  readonly curveBase: ModelCurveParameters;
  readonly curveDisplay: ModelCurveParameters;
  readonly solved: MmSensitivityResult;
}): ModelCandidateResult {
  const {
    modelId,
    route,
    label,
    shortLabel,
    activePoints,
    sqrtWeights,
    weightingScheme,
    displayUnits,
    effectiveDoseMg,
    apparentParameters,
    fittedParamCount,
    icParamCount,
    scale,
    vm,
    km,
    ka,
    cMax,
    lm,
    curveBase,
    curveDisplay,
    solved,
  } = args;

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
    [],
    'UNSATURATED_MM_COLLAPSE',
  );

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
    parameters: toParameterMap(parameterList),
    metrics,
    residuals,
    runsTest,
    warnings,
  };
}

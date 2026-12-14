import {
  deriveTwoCompExtravascularMacro,
  evaluateCurveParameters,
  evaluateCurveParametersAtTimes,
  evaluateCurvePeakHint,
  getCurveRegimen,
  type ModelCurveParameters,
} from './curveEvaluation';
import {
  EMPTY_DERIVATION_TRACE,
  type DerivationTrace,
} from '../core/derivationTraceTypes';
import {
  type ModelFitMetrics,
  type ResidualPoint,
  type RunsTestResult,
} from '../fitting/modelDiagnostics';
import {
  COMPARTMENTAL_PARAMETER_ORDER,
  isHighUncertaintyParameter,
  type CompartmentalParameterKey,
  type ParameterEstimate,
} from '../fitting/parameterUncertainty';
import { type AdministrationRoute, type StructuralModelId } from '../core/types';
import {
  getRegimenHistoryDoses,
  getRegimenSteadyStateInterval,
  type RegimenDose,
} from '../kinetics/dosingRegimen';

export {
  deriveTwoCompExtravascularMacro,
  evaluateBatemanFactor,
  evaluateBatemanTimeDerivative,
  evaluateCurveParameters,
  evaluateCurveParametersAtTimes,
  evaluateInfusionBasis,
  evaluateInfusionBasisDerivative,
  evaluateTwoCompExtravascularTimeDerivative,
  evaluateTwoCompExtravascularUnit,
  type ModelCurveParameters,
  type TwoCompExtravascularMacro,
  type TwoCompExtravascularMicroParams,
} from './curveEvaluation';

export const MIN_ONE_COMP_OBSERVATIONS = 3;
export const MIN_EXTRAVASCULAR_OBSERVATIONS = 4;
export const MIN_EXTRAVASCULAR_TLAG_OBSERVATIONS = 5;
export const MIN_MM_IV_OBSERVATIONS = 4;
export const MIN_TWO_COMP_OBSERVATIONS = 5;
export const MIN_MM_EXTRAVASCULAR_OBSERVATIONS = 5;
export const MIN_MM_EXTRAVASCULAR_TLAG_OBSERVATIONS = 6;
export const MIN_TWO_COMP_EXTRAVASCULAR_OBSERVATIONS = 6;
export const MIN_TWO_COMP_EXTRAVASCULAR_TLAG_OBSERVATIONS = 7;
export const MIN_THREE_COMP_IV_OBSERVATIONS = 7;
export const COLLAPSED_RATE_RATIO_THRESHOLD = 1.25;
export const COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD = 1.05;
export const COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD = 0.01;
export const UNSATURATED_MM_KM_RATIO_THRESHOLD = 10;

export type ModelWarningCode =
  | 'INSUFFICIENT_OBSERVATIONS'
  | 'HIGH_PARAMETER_CV'
  | 'COLLAPSED_PHASES'
  | 'UNSATURATED_MM_COLLAPSE'
  | 'SINGULAR_JACOBIAN'
  | 'CONVERGENCE_WARNING'
  | 'SMALL_SAMPLE_AICC'
  | 'SYSTEMATIC_RESIDUAL_RUNS'
  | 'FLIP_FLOP_KINETICS'
  | 'LAG_TIME_BOUNDARY'
  | 'MM_SATURATION_BOUNDARY';

/** Extra (model-specific) warnings that on their own make a candidate unidentifiable. */
const IDENTIFIABILITY_BLOCKING_CODES: ReadonlySet<ModelWarningCode> = new Set([
  'LAG_TIME_BOUNDARY',
  'MM_SATURATION_BOUNDARY',
]);

export interface ModelWarning {
  readonly code: ModelWarningCode;
  readonly severity: 'warning' | 'error' | 'info';
  readonly message: string;
}

export interface ModelMacroParameters {
  readonly A: number;
  readonly alpha: number;
  readonly B: number | null;
  readonly beta: number | null;
  readonly C?: number | null;
  readonly gamma?: number | null;
}

export interface ModelCandidateResult {
  readonly modelId: StructuralModelId;
  readonly route: AdministrationRoute;
  readonly label: string;
  readonly shortLabel: string;
  readonly status: 'fitted' | 'skipped' | 'failed';
  readonly skipReason: string | null;
  readonly parameterCount: number;
  readonly rank: number | null;
  readonly identifiable: boolean;
  readonly apparentParameters: boolean;
  readonly curveBase: ModelCurveParameters | null;
  readonly curveDisplay: ModelCurveParameters | null;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>> | null;
  readonly metrics: ModelFitMetrics | null;
  readonly residuals: readonly ResidualPoint[];
  readonly runsTest: RunsTestResult | null;
  readonly warnings: readonly ModelWarning[];
  readonly derivationTrace: DerivationTrace;
}

/** Pure selector returning whether a Structural Model ID represents Non-Linear Elimination (MM). */
export function isMichaelisMentenModelId(modelId: StructuralModelId | null): boolean {
  return (
    modelId === '1comp-mm-iv-bolus' ||
    modelId === '1comp-mm-iv-infusion' ||
    modelId === '1comp-mm-extravascular' ||
    modelId === '1comp-mm-extravascular-tlag'
  );
}

/** Pure selector returning whether a fitted candidate represents Non-Linear Elimination (MM). */
export function isCandidateMichaelisMenten(candidate: ModelCandidateResult | null): boolean {
  return candidate !== null && isMichaelisMentenModelId(candidate.modelId);
}

/** Pure selector returning whether a Structural Model ID represents a 2-Compartment Extravascular model. */
export function isTwoCompExtravascularModelId(modelId: StructuralModelId | null | undefined): boolean {
  return modelId === '2comp-extravascular' || modelId === '2comp-extravascular-tlag';
}

/** Pure selector returning whether a Structural Model ID represents a 3-Compartment Linear IV model. */
export function isThreeCompIvModelId(modelId: StructuralModelId | null | undefined): boolean {
  return modelId === '3comp-iv-bolus' || modelId === '3comp-iv-infusion';
}

/** Pure selector returning whether a Structural Model ID fits an Absorption Lag Time (t_lag). */
export function isLagTimeModelId(modelId: StructuralModelId | null | undefined): boolean {
  return (
    modelId === '1comp-extravascular-tlag' ||
    modelId === '2comp-extravascular-tlag' ||
    modelId === '1comp-mm-extravascular-tlag'
  );
}

/** Pure selector returning whether a fitted candidate includes an Absorption Lag Time (t_lag). */
export function isCandidateLagTime(candidate: ModelCandidateResult | null): boolean {
  return candidate !== null && isLagTimeModelId(candidate.modelId);
}

function extractCurveLagTime(curve: ModelCurveParameters | null | undefined): number | null {
  if (
    curve &&
    (curve.kind === 'extravascular-1comp' ||
      curve.kind === 'extravascular-2comp' ||
      curve.kind === 'mm-extravascular') &&
    curve.tLag !== undefined
  ) {
    return curve.tLag;
  }
  return null;
}

/** Pure selector deriving base Absorption Lag Time (h) from an Extravascular +t_lag candidate. */
export function getCandidateLagTimeBase(candidate: ModelCandidateResult | null): number | null {
  return extractCurveLagTime(candidate?.curveBase);
}

/** Pure selector deriving display-unit Absorption Lag Time from an Extravascular +t_lag candidate. */
export function getCandidateLagTimeDisplay(candidate: ModelCandidateResult | null): number | null {
  return extractCurveLagTime(candidate?.curveDisplay);
}

/** Pure selector returning a fitted curve's steady-state Dosing Interval tau (null when not steady state). */
export function getCurveSteadyStateInterval(
  curve: ModelCurveParameters | null | undefined,
): number | null {
  return curve ? getRegimenSteadyStateInterval(getCurveRegimen(curve)) : null;
}

/** Pure selector deriving steady-state Dosing Interval (tau) in display units when fitted at steady state. */
export function getCandidateSteadyStateIntervalDisplay(
  candidate: ModelCandidateResult | null,
): number | null {
  return getCurveSteadyStateInterval(candidate?.curveDisplay);
}

/**
 * Pure selector returning the display-unit Dosing History doses a candidate was fitted over
 * (empty unless its curve is a superposed Dosing History).
 */
export function getCandidateDosingHistoryDisplay(
  candidate: ModelCandidateResult | null,
): readonly RegimenDose[] {
  const curve = candidate?.curveDisplay;
  return curve ? getRegimenHistoryDoses(getCurveRegimen(curve)) : [];
}

/** Pure selector returning a candidate's parameters in canonical display order. */
export function getOrderedParameters(
  candidate: ModelCandidateResult | null,
): readonly ParameterEstimate[] {
  if (!candidate?.parameters) {
    return [];
  }
  return COMPARTMENTAL_PARAMETER_ORDER.map((key) => candidate.parameters![key]);
}

/** Pure selector deriving macro parameters (A, alpha, B, beta, C, gamma) from an IV candidate's curveBase. */
export function getCandidateMacroBase(
  candidate: ModelCandidateResult | null,
): ModelMacroParameters | null {
  const curve = candidate?.curveBase;
  if (!curve || (curve.kind !== 'iv-bolus' && curve.kind !== 'iv-infusion')) {
    return null;
  }
  return {
    A: curve.A,
    alpha: curve.alpha,
    B: curve.B,
    beta: curve.beta,
    C: curve.C ?? null,
    gamma: curve.gamma ?? null,
  };
}

/** Pure selector deriving base infusion duration (h) from an IV infusion candidate. */
export function getCandidateInfusionDurationBase(
  candidate: ModelCandidateResult | null,
): number | null {
  const curve = candidate?.curveBase;
  return curve && (curve.kind === 'iv-infusion' || curve.kind === 'mm-iv-infusion')
    ? curve.infusionDuration
    : null;
}

/** Pure selector deriving display-unit infusion duration from an IV infusion candidate. */
export function getCandidateInfusionDurationDisplay(
  candidate: ModelCandidateResult | null,
): number | null {
  const curve = candidate?.curveDisplay;
  return curve && (curve.kind === 'iv-infusion' || curve.kind === 'mm-iv-infusion')
    ? curve.infusionDuration
    : null;
}

/** Pure selector deriving whether an Extravascular candidate exhibits flip-flop kinetics (ka < ke or ka < β). */
export function isCandidateFlipFlop(candidate: ModelCandidateResult | null): boolean {
  const curve = candidate?.curveBase;
  if (!curve) {
    return false;
  }
  if (curve.kind === 'extravascular-1comp') {
    return curve.ka < curve.ke;
  }
  if (curve.kind === 'extravascular-2comp') {
    const macro = deriveTwoCompExtravascularMacro(curve);
    return curve.ka < macro.beta;
  }
  return false;
}

/** Pure selector returning the flip-flop inequality label for an Extravascular Structural Model. */
export function getFlipFlopInequalityLabel(modelId: StructuralModelId | null | undefined): string {
  return isTwoCompExtravascularModelId(modelId) ? 'ka < β' : 'ka < ke';
}

/**
 * Pure helper to evaluate a fitted candidate's predicted concentration at a single display time.
 * Keeps ModelCandidateResult 100% plain serializable data for bit-identical determinism.
 */
export function evaluateCandidateDisplay(
  candidate: ModelCandidateResult,
  timeDisplay: number,
): number | null {
  if (
    candidate.status !== 'fitted' ||
    !candidate.curveDisplay ||
    !Number.isFinite(timeDisplay) ||
    timeDisplay < 0
  ) {
    return null;
  }
  const value = evaluateCurveParameters(candidate.curveDisplay, timeDisplay);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Single-pass batch evaluator for plotting a fitted candidate across many display timestamps
 * without redundant ODE restarts.
 */
export function evaluateCandidateCurveDisplay(
  candidate: ModelCandidateResult,
  timesDisplay: readonly number[],
): readonly (number | null)[] {
  if (candidate.status !== 'fitted' || !candidate.curveDisplay || timesDisplay.length === 0) {
    return timesDisplay.map(() => null);
  }
  const raw = evaluateCurveParametersAtTimes(candidate.curveDisplay, timesDisplay);
  return raw.map((value, i) => {
    const t = timesDisplay[i]!;
    return Number.isFinite(t) && t >= 0 && Number.isFinite(value) && value >= 0 ? value : null;
  });
}

/**
 * Pure PK helper returning the fitted candidate's peak concentration hint in display units
 * (C(0) for IV Bolus, C(T_inf) for IV Infusion, C(T_max) for Extravascular).
 */
export function getCandidatePeakHintDisplay(candidate: ModelCandidateResult): number | null {
  const curve = candidate.curveDisplay;
  if (candidate.status !== 'fitted' || !curve) {
    return null;
  }
  const peak = evaluateCurvePeakHint(curve);
  return peak !== null && Number.isFinite(peak) && peak >= 0 ? peak : null;
}

export function buildDiagnosticWarnings(
  parameterList: readonly ParameterEstimate[],
  singularJacobian: boolean,
  collapsedPhaseReason: string | null,
  metrics: ModelFitMetrics,
  runsTest: RunsTestResult,
  extraWarnings: readonly ModelWarning[] = [],
  collapseCode: 'COLLAPSED_PHASES' | 'UNSATURATED_MM_COLLAPSE' = 'COLLAPSED_PHASES',
): { readonly warnings: readonly ModelWarning[]; readonly identifiable: boolean } {
  const warnings: ModelWarning[] = [...extraWarnings];
  let identifiable = !extraWarnings.some((w) => IDENTIFIABILITY_BLOCKING_CODES.has(w.code));

  if (collapsedPhaseReason) {
    identifiable = false;
    warnings.push({
      code: collapseCode,
      severity: 'warning',
      message: collapsedPhaseReason,
    });
  }

  if (singularJacobian) {
    identifiable = false;
    warnings.push({
      code: 'SINGULAR_JACOBIAN',
      severity: 'warning',
      message:
        'Jacobian normal matrix is singular or ill-conditioned; parameter SE, %CV, and 95% CI cannot be reliably inverted.',
    });
  }

  const highCvParams = parameterList.filter(isHighUncertaintyParameter);
  if (highCvParams.length > 0) {
    identifiable = false;
    const labels = highCvParams
      .map((p) => `${p.symbol} (${p.cvPercent !== null ? `${p.cvPercent.toFixed(0)}%` : 'N/A'})`)
      .join(', ');
    warnings.push({
      code: 'HIGH_PARAMETER_CV',
      severity: 'warning',
      message: `Parameter precision exceeds 100% CV threshold: ${labels}.`,
    });
  }

  if (!metrics.converged) {
    warnings.push({
      code: 'CONVERGENCE_WARNING',
      severity: 'warning',
      message: `Levenberg–Marquardt reached the iteration limit (${metrics.iterations}) before meeting full convergence tolerance.`,
    });
  }

  if (metrics.aicc === null) {
    warnings.push({
      code: 'SMALL_SAMPLE_AICC',
      severity: 'info',
      message: `Sample size (n = ${metrics.observationCount}) leaves no degrees of freedom for finite-sample AICc correction (requires n ≥ ${metrics.parameterCount + 2}).`,
    });
  }

  if (runsTest.status === 'systematic-bias') {
    warnings.push({
      code: 'SYSTEMATIC_RESIDUAL_RUNS',
      severity: 'warning',
      message: runsTest.message,
    });
  }

  return { warnings, identifiable };
}

export function buildSkippedCandidate(args: {
  readonly modelId: StructuralModelId;
  readonly route: AdministrationRoute;
  readonly label: string;
  readonly shortLabel: string;
  readonly parameterCount: number;
  readonly skipReason: string;
  readonly apparentParameters?: boolean;
}): ModelCandidateResult {
  return {
    modelId: args.modelId,
    route: args.route,
    label: args.label,
    shortLabel: args.shortLabel,
    status: 'skipped',
    skipReason: args.skipReason,
    parameterCount: args.parameterCount,
    rank: null,
    identifiable: false,
    apparentParameters: args.apparentParameters ?? false,
    curveBase: null,
    curveDisplay: null,
    parameters: null,
    metrics: null,
    residuals: [],
    runsTest: null,
    warnings: [
      {
        code: 'INSUFFICIENT_OBSERVATIONS',
        severity: 'info',
        message: args.skipReason,
      },
    ],
    derivationTrace: EMPTY_DERIVATION_TRACE,
  };
}

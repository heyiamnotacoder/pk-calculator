import {
  type ModelFitMetrics,
  type ResidualPoint,
  type RunsTestResult,
} from './modelDiagnostics';
import {
  COMPARTMENTAL_PARAMETER_ORDER,
  isHighUncertaintyParameter,
  type CompartmentalParameterKey,
  type ParameterEstimate,
} from './parameterUncertainty';
import { type StructuralModelId } from './types';

export const MIN_ONE_COMP_OBSERVATIONS = 3;
export const MIN_TWO_COMP_OBSERVATIONS = 5;
export const COLLAPSED_RATE_RATIO_THRESHOLD = 1.25;
export const COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD = 0.01;

export type ModelWarningCode =
  | 'INSUFFICIENT_OBSERVATIONS'
  | 'HIGH_PARAMETER_CV'
  | 'COLLAPSED_PHASES'
  | 'SINGULAR_JACOBIAN'
  | 'CONVERGENCE_WARNING'
  | 'SMALL_SAMPLE_AICC'
  | 'SYSTEMATIC_RESIDUAL_RUNS';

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
}

export interface ModelCandidateResult {
  readonly modelId: StructuralModelId;
  readonly label: string;
  readonly shortLabel: string;
  readonly status: 'fitted' | 'skipped' | 'failed';
  readonly skipReason: string | null;
  readonly parameterCount: number;
  readonly rank: number | null;
  readonly identifiable: boolean;
  readonly macroBase: ModelMacroParameters | null;
  readonly macroDisplay: ModelMacroParameters | null;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>> | null;
  readonly metrics: ModelFitMetrics | null;
  readonly residuals: readonly ResidualPoint[];
  readonly runsTest: RunsTestResult | null;
  readonly warnings: readonly ModelWarning[];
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

export function evaluateIvBolusMacro(macro: ModelMacroParameters, time: number): number {
  const firstTerm = macro.A * Math.exp(-macro.alpha * time);
  if (macro.B !== null && macro.beta !== null) {
    return firstTerm + macro.B * Math.exp(-macro.beta * time);
  }
  return firstTerm;
}

/**
 * Pure helper to evaluate a fitted candidate's predicted concentration at a display time.
 * Keeps ModelCandidateResult 100% plain serializable data for bit-identical determinism.
 */
export function evaluateCandidateDisplay(
  candidate: ModelCandidateResult,
  timeDisplay: number,
): number | null {
  if (candidate.status !== 'fitted' || !candidate.macroDisplay || !Number.isFinite(timeDisplay)) {
    return null;
  }
  const value = evaluateIvBolusMacro(candidate.macroDisplay, timeDisplay);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function buildDiagnosticWarnings(
  parameterList: readonly ParameterEstimate[],
  singularJacobian: boolean,
  collapsedPhaseReason: string | null,
  metrics: ModelFitMetrics,
  runsTest: RunsTestResult,
): { readonly warnings: readonly ModelWarning[]; readonly identifiable: boolean } {
  const warnings: ModelWarning[] = [];
  let identifiable = true;

  if (collapsedPhaseReason) {
    identifiable = false;
    warnings.push({
      code: 'COLLAPSED_PHASES',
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
  readonly label: string;
  readonly shortLabel: string;
  readonly parameterCount: number;
  readonly skipReason: string;
}): ModelCandidateResult {
  return {
    modelId: args.modelId,
    label: args.label,
    shortLabel: args.shortLabel,
    status: 'skipped',
    skipReason: args.skipReason,
    parameterCount: args.parameterCount,
    rank: null,
    identifiable: false,
    macroBase: null,
    macroDisplay: null,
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
  };
}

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
import { type AdministrationRoute, type StructuralModelId } from './types';

export const MIN_ONE_COMP_OBSERVATIONS = 3;
export const MIN_EXTRAVASCULAR_OBSERVATIONS = 4;
export const MIN_TWO_COMP_OBSERVATIONS = 5;
export const COLLAPSED_RATE_RATIO_THRESHOLD = 1.25;
export const COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD = 1.05;
export const COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD = 0.01;

export type ModelWarningCode =
  | 'INSUFFICIENT_OBSERVATIONS'
  | 'HIGH_PARAMETER_CV'
  | 'COLLAPSED_PHASES'
  | 'SINGULAR_JACOBIAN'
  | 'CONVERGENCE_WARNING'
  | 'SMALL_SAMPLE_AICC'
  | 'SYSTEMATIC_RESIDUAL_RUNS'
  | 'FLIP_FLOP_KINETICS';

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

export type ModelCurveParameters =
  | {
      readonly kind: 'iv-bolus';
      readonly A: number;
      readonly alpha: number;
      readonly B: number | null;
      readonly beta: number | null;
    }
  | {
      readonly kind: 'iv-infusion';
      readonly A: number;
      readonly alpha: number;
      readonly B: number | null;
      readonly beta: number | null;
      readonly infusionDuration: number;
    }
  | {
      readonly kind: 'extravascular-1comp';
      readonly doseOverVd: number;
      readonly ka: number;
      readonly ke: number;
    };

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

/** Pure selector deriving macro parameters (A, alpha, B, beta) from an IV candidate's curveBase. */
export function getCandidateMacroBase(
  candidate: ModelCandidateResult | null,
): ModelMacroParameters | null {
  const curve = candidate?.curveBase;
  if (!curve || (curve.kind !== 'iv-bolus' && curve.kind !== 'iv-infusion')) {
    return null;
  }
  return { A: curve.A, alpha: curve.alpha, B: curve.B, beta: curve.beta };
}

/** Pure selector deriving base infusion duration (h) from an IV infusion candidate. */
export function getCandidateInfusionDurationBase(
  candidate: ModelCandidateResult | null,
): number | null {
  return candidate?.curveBase?.kind === 'iv-infusion'
    ? candidate.curveBase.infusionDuration
    : null;
}

/** Pure selector deriving display-unit infusion duration from an IV infusion candidate. */
export function getCandidateInfusionDurationDisplay(
  candidate: ModelCandidateResult | null,
): number | null {
  return candidate?.curveDisplay?.kind === 'iv-infusion'
    ? candidate.curveDisplay.infusionDuration
    : null;
}

/** Pure selector deriving whether an Extravascular candidate exhibits flip-flop kinetics (ka < ke). */
export function isCandidateFlipFlop(candidate: ModelCandidateResult | null): boolean {
  return (
    candidate?.curveBase?.kind === 'extravascular-1comp' &&
    candidate.curveBase.ka < candidate.curveBase.ke
  );
}

/**
 * Unit zero-order infusion response per bolus-equivalent intercept A = D/V:
 * g(rate, t, T_inf) = ((1 - exp(-rate * min(t, T_inf))) / (rate * T_inf)) * exp(-rate * max(0, t - T_inf)).
 */
export function evaluateInfusionBasis(rate: number, time: number, tInf: number): number {
  if (time <= 0 || tInf <= 0) {
    return 0;
  }
  const tIn = Math.min(time, tInf);
  const tPost = Math.max(0, time - tInf);
  const x = rate * tIn;
  const u = x > 1e-7 ? -Math.expm1(-x) / rate : tIn * (1 - 0.5 * x + (x * x) / 6);
  return (u / tInf) * Math.exp(-rate * tPost);
}

/** Exact partial derivative d/d(rate) of evaluateInfusionBasis(rate, time, tInf). */
export function evaluateInfusionBasisDerivative(rate: number, time: number, tInf: number): number {
  if (time <= 0 || tInf <= 0) {
    return 0;
  }
  const tIn = Math.min(time, tInf);
  const tPost = Math.max(0, time - tInf);
  const x = rate * tIn;
  const expIn = Math.exp(-x);
  const expPost = Math.exp(-rate * tPost);
  let u: number;
  let duDr: number;
  if (x > 1e-5) {
    u = -Math.expm1(-x) / rate;
    duDr = (tIn * expIn - u) / rate;
  } else {
    u = tIn * (1 - 0.5 * x + (x * x) / 6 - (x * x * x) / 24);
    duDr = tIn * tIn * (-0.5 + x / 3 - (x * x) / 8);
  }
  return ((duDr - tPost * u) * expPost) / tInf;
}

/**
 * Dimensionless Bateman factor: (ka / (ka - ke)) * (exp(-ke * t) - exp(-ka * t)),
 * smoothly handling the confluent limit ka -> ke via Taylor expansion.
 */
export function evaluateBatemanFactor(ka: number, ke: number, time: number): number {
  if (time <= 0) {
    return 0;
  }
  const delta = ka - ke;
  const expKe = Math.exp(-ke * time);
  const deltaT = delta * time;
  if (Math.abs(deltaT) < 1e-6) {
    const h =
      time * expKe * (1 - 0.5 * deltaT + (deltaT * deltaT) / 6 - (deltaT * deltaT * deltaT) / 24);
    return ka * h;
  }
  return (ka / delta) * expKe * -Math.expm1(-deltaT);
}

export function evaluateCurveParameters(curve: ModelCurveParameters, time: number): number {
  if (time < 0) {
    return 0;
  }
  switch (curve.kind) {
    case 'iv-bolus': {
      const first = curve.A * Math.exp(-curve.alpha * time);
      if (curve.B !== null && curve.beta !== null) {
        return first + curve.B * Math.exp(-curve.beta * time);
      }
      return first;
    }
    case 'iv-infusion': {
      const first = curve.A * evaluateInfusionBasis(curve.alpha, time, curve.infusionDuration);
      if (curve.B !== null && curve.beta !== null) {
        return first + curve.B * evaluateInfusionBasis(curve.beta, time, curve.infusionDuration);
      }
      return first;
    }
    case 'extravascular-1comp': {
      return curve.doseOverVd * evaluateBatemanFactor(curve.ka, curve.ke, time);
    }
  }
}

/**
 * Pure helper to evaluate a fitted candidate's predicted concentration at a display time.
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
 * Pure PK helper returning the fitted candidate's analytical peak concentration in display units
 * (C(0) for IV Bolus, C(T_inf) for IV Infusion, C(T_max) for 1-Comp Extravascular).
 * Keeps plot scaling decoupled from compartmental math (ADR-0003).
 */
export function getCandidatePeakHintDisplay(candidate: ModelCandidateResult): number | null {
  const curve = candidate.curveDisplay;
  if (candidate.status !== 'fitted' || !curve) {
    return null;
  }
  switch (curve.kind) {
    case 'iv-bolus':
      return evaluateCandidateDisplay(candidate, 0);
    case 'iv-infusion':
      return evaluateCandidateDisplay(candidate, curve.infusionDuration);
    case 'extravascular-1comp': {
      const delta = curve.ka - curve.ke;
      const tPeak =
        Math.abs(delta) > 1e-6
          ? Math.log(curve.ka / curve.ke) / delta
          : 1 / Math.max(curve.ke, 1e-6);
      return tPeak > 0 && Number.isFinite(tPeak) ? evaluateCandidateDisplay(candidate, tPeak) : null;
    }
  }
}

export function buildDiagnosticWarnings(
  parameterList: readonly ParameterEstimate[],
  singularJacobian: boolean,
  collapsedPhaseReason: string | null,
  metrics: ModelFitMetrics,
  runsTest: RunsTestResult,
  extraWarnings: readonly ModelWarning[] = [],
): { readonly warnings: readonly ModelWarning[]; readonly identifiable: boolean } {
  const warnings: ModelWarning[] = [...extraWarnings];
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
  };
}

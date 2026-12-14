import { type DerivationTrace } from '../core/derivationTraceTypes';
import { type TerminalPhaseResult, type TerminalPhaseWarningCode } from './terminalPhase';
import {
  DEFAULT_TRAPEZOIDAL_RULE,
  TRAPEZOIDAL_RULES,
  type AdministrationRoute,
  type TrapezoidalRule,
} from '../core/types';

export { DEFAULT_TRAPEZOIDAL_RULE, TRAPEZOIDAL_RULES };

export const HIGH_AUC_EXTRAP_THRESHOLD_PCT = 20;
export const STEADY_STATE_HALF_LIFE_THRESHOLD = 5;
export const WELL_SAMPLED_INTERVAL_MIN_OBS = 3;

export function isTrapezoidalRule(value: unknown): value is TrapezoidalRule {
  return typeof value === 'string' && (TRAPEZOIDAL_RULES as readonly string[]).includes(value);
}

export type NcaAnalysisMode = 'single-dose' | 'steady-state-interval' | 'dosing-history';

export type NcaTauBoundaryMethod =
  | 'observed'
  | 'interpolated'
  | 'extrapolated'
  | 'unavailable';

export type NcaSteadyStateStatus =
  | 'declared-mode'
  | 'elapsed-5-half-lives'
  | 'user-confirmed'
  | 'unconfirmed';

export type NcaTroughSource =
  | 'observed-end'
  | 'observed-start'
  | 'interpolated-end'
  | 'extrapolated-end'
  | 'unavailable';

export type NcaWarningCode =
  | TerminalPhaseWarningCode
  | 'HIGH_AUC_EXTRAPOLATION'
  | 'TAU_EXTRAPOLATION_LAMBDA_Z_UNAVAILABLE'
  | 'STEADY_STATE_UNCONFIRMED_CLSS'
  | 'MISSING_INTERVAL_START_TROUGH';

export interface NcaWarning {
  readonly code: NcaWarningCode;
  readonly severity: 'warning' | 'error';
  readonly message: string;
}

export interface NcaMetricValue {
  readonly base: number | null;
  readonly display: number | null;
  readonly unit: string;
}

export type TrapezoidalSegmentMethod = 'linear' | 'log-down';

export interface TrapezoidalSegment {
  readonly tStartBase: number;
  readonly tEndBase: number;
  readonly cStartBase: number;
  readonly cEndBase: number;
  readonly method: TrapezoidalSegmentMethod;
  readonly aucBase: number;
  readonly aumcBase: number;
  readonly tStartDisplay: number;
  readonly tEndDisplay: number;
  readonly cStartDisplay: number;
  readonly cEndDisplay: number;
  readonly aucDisplay: number;
  readonly aumcDisplay: number;
}

export interface NcaMetrics {
  readonly cMax: NcaMetricValue;
  readonly tMax: NcaMetricValue;
  readonly cLast: NcaMetricValue;
  readonly tLast: NcaMetricValue;
  readonly aucLast: NcaMetricValue;
  readonly aucInf: NcaMetricValue;
  readonly percentAucExtrap: NcaMetricValue;
  readonly aumcLast: NcaMetricValue;
  readonly aumcInf: NcaMetricValue;
  readonly mrt: NcaMetricValue;
  readonly lambdaZ: NcaMetricValue;
  readonly halfLife: NcaMetricValue;
  readonly cl: NcaMetricValue;
  readonly vz: NcaMetricValue;
  readonly vss: NcaMetricValue;
  readonly aucTau: NcaMetricValue;
  readonly aumcTau: NcaMetricValue;
  readonly cMin: NcaMetricValue;
  readonly cTrough: NcaMetricValue;
  readonly cAvg: NcaMetricValue;
  readonly ptf: NcaMetricValue;
  readonly swing: NcaMetricValue;
  readonly clSs: NcaMetricValue;
  readonly vzSs: NcaMetricValue;
  readonly racAuc: NcaMetricValue;
  readonly racCMax: NcaMetricValue;
}

export interface NcaIntervalSummary {
  readonly index: number;
  readonly doseNumber: number;
  readonly label: string;
  readonly doseEventId: string;
  readonly doseAmountMg: number;
  readonly doseAmountDisplay: number;
  readonly startTimeBase: number;
  readonly endTimeBase: number;
  readonly tauBase: number;
  readonly startTimeDisplay: number;
  readonly endTimeDisplay: number;
  readonly tauDisplay: number;
  readonly activeObservationCount: number;
  readonly wellSampled: boolean;
  readonly sampled: boolean;
  readonly isDefault: boolean;
}

export interface NcaAccumulationMetrics {
  readonly referenceIntervalIndex: number;
  readonly targetIntervalIndex: number;
  readonly referenceAucTauBase: number | null;
  readonly referenceAucTauDisplay: number | null;
  readonly referenceCMaxBase: number | null;
  readonly referenceCMaxDisplay: number | null;
  readonly racAuc: NcaMetricValue;
  readonly racCMax: NcaMetricValue;
  readonly doseMismatch: boolean;
}

export interface NcaMultiDoseContext {
  readonly mode: 'steady-state-interval' | 'dosing-history';
  readonly intervals: readonly NcaIntervalSummary[];
  readonly sampledIntervals: readonly NcaIntervalSummary[];
  readonly activeIntervalIndex: number;
  readonly defaultIntervalIndex: number;
  readonly activeInterval: NcaIntervalSummary;
  readonly tauBoundaryMethod: NcaTauBoundaryMethod;
  readonly cTauBase: number | null;
  readonly cTauDisplay: number | null;
  readonly troughSource: NcaTroughSource;
  readonly steadyStateStatus: NcaSteadyStateStatus;
  readonly steadyStateConfirmed: boolean;
  readonly elapsedTimeSinceFirstDoseBase: number;
  readonly elapsedTimeSinceFirstDoseDisplay: number;
  readonly elapsedHalfLives: number | null;
  readonly steadyStateThresholdHalfLives: number;
  readonly accumulation: NcaAccumulationMetrics | null;
  readonly activeIntervalObservationIds: readonly string[];
  readonly activeIntervalTimeRangeDisplay: readonly [number, number];
}

export interface NcaResult {
  readonly analysisMode: NcaAnalysisMode;
  readonly multiDose: NcaMultiDoseContext | null;
  readonly trapezoidalRule: TrapezoidalRule;
  readonly apparentParameters: boolean;
  readonly extravascularRoute: boolean;
  readonly infusionMrtAdjusted: boolean;
  readonly c0BackExtrapolatedBase: number | null;
  readonly c0BackExtrapolatedDisplay: number | null;
  readonly zeroAnchorInserted: boolean;
  readonly terminalPhase: TerminalPhaseResult;
  readonly segments: readonly TrapezoidalSegment[];
  readonly metrics: NcaMetrics;
  readonly warnings: readonly NcaWarning[];
  readonly derivationTrace: DerivationTrace;
}

export interface ComputeNcaOptions {
  readonly trapezoidalRule?: TrapezoidalRule;
  /** Inferred Administration Route used when profile.dosingEvents[0].route is omitted. */
  readonly inferredRoute?: AdministrationRoute;
  /** Inferred IV Infusion duration (hours) used when route is iv-infusion and infusionDuration is omitted. */
  readonly inferredInfusionDurationHours?: number;
  /** Optional 0-based Dosing Event interval index override for Dosing History NCA. */
  readonly intervalIndex?: number | null;
  /** Optional explicit user confirmation that the active Dosing History interval is at steady state. */
  readonly confirmSteadyState?: boolean;
}

export function makeNcaMetric(
  base: number | null,
  fromBase: (value: number) => number,
  unit: string,
): NcaMetricValue {
  if (base === null || !Number.isFinite(base)) {
    return { base: null, display: null, unit };
  }
  return {
    base,
    display: fromBase(base),
    unit,
  };
}

/**
 * Selects the headline NCA exposure metric for summary surfaces (AUC₀→τ in multi-dose / steady-state,
 * AUC₀→∞ in single-dose profiles).
 */
export function getPrimaryNcaExposure(nca: NcaResult): {
  readonly label: 'AUC₀→τ' | 'AUC₀→∞';
  readonly metric: NcaMetricValue;
} {
  return nca.multiDose
    ? { label: 'AUC₀→τ', metric: nca.metrics.aucTau }
    : { label: 'AUC₀→∞', metric: nca.metrics.aucInf };
}

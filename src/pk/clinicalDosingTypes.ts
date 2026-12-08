import { type DerivationTrace } from './derivationTraceTypes';
import {
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type ProfileUnits,
  type StructuralModelId,
} from './types';

export const LINEAR_DOSING_MODES = ['target-css', 'peak-trough', 'dose-adjustment'] as const;
export type LinearDosingMode = (typeof LINEAR_DOSING_MODES)[number];

export const CLINICAL_DOSING_MODES = [
  'target-css',
  'peak-trough',
  'dose-adjustment',
  'michaelis-menten',
] as const;
export type ClinicalDosingMode = (typeof CLINICAL_DOSING_MODES)[number];

export const STANDALONE_PARAM_MODES = ['cl-vd', 'ke-vd', 'thalf-vd', 'cl-thalf'] as const;
export type StandaloneParamMode = (typeof STANDALONE_PARAM_MODES)[number];

export type DosingRegimenStyle = 'intermittent' | 'continuous-infusion';

export type DosingSourceKind = 'linked' | 'standalone';

export const CLINICAL_DOSING_DISCLAIMER =
  'Educational & clinical decision-support tool only — not a substitute for clinical judgment, therapeutic drug monitoring (TDM), or institution-approved dosing protocols. Always verify patient-specific organ function, drug interactions, salt/formulation factors, and assay timing before prescribing.';

export interface LinearDosingQuantity {
  readonly base: number;
  readonly display: number;
  readonly unit: string;
}

export interface LinearDosingWarning {
  readonly code:
    | 'NON_LINEAR_PROFILE'
    | 'APPARENT_PARAMETERS'
    | 'TWO_COMP_APPROXIMATION'
    | 'THREE_COMP_APPROXIMATION'
    | 'ORAL_ABSORPTION_BLUNTING'
    | 'INFEASIBLE_WINDOW'
    | 'IMPRACTICAL_INTERVAL'
    | 'MISSING_PK_FOR_PREVIEW'
    | 'HIGH_FLUCTUATION';
  readonly severity: 'info' | 'warning' | 'error';
  readonly message: string;
}

export interface ResolvedLinearPkParameters {
  readonly source: DosingSourceKind;
  readonly sourceLabel: string;
  readonly sourceModelId: StructuralModelId | null;
  readonly route: AdministrationRoute;
  readonly units: ProfileUnits;
  readonly bodyWeightKg: number | null;
  readonly molecularWeightGPerMol: number | null;
  readonly displayUnits: DerivedDisplayUnits;
  readonly apparentParameters: boolean;
  /** True clearance (L/h) or apparent CL/F (L/h) when apparentParameters is true. */
  readonly clBase: number;
  /** True volume (L) or apparent Vd/F (L) when apparentParameters is true. */
  readonly vdBase: number;
  /** Elimination rate constant ke = CL / Vd (h^-1). */
  readonly keBase: number;
  /** Elimination half-life t1/2 = ln(2) / ke (h). */
  readonly tHalfBase: number;
  /** Effective bioavailability F in (0, 1] applied in dosing equations (1 when apparentParameters is true or IV). */
  readonly bioavailability: number;
  /** Optional absorption rate constant ka (h^-1) for extravascular regimen simulation. */
  readonly kaBase: number | null;
  /** Optional intermittent IV infusion duration T_inf (h). */
  readonly infusionDurationBase: number | null;
  /** Whether linked from a 2-compartment fit (uses terminal Vd,beta & beta for 1-comp dosing approximation). */
  readonly approximatedFromTwoComp: boolean;
  /** Whether linked from a multi-compartment (2- or 3-compartment) fit under a 1-comp dosing approximation. */
  readonly approximatedFromMultiComp: boolean;
  readonly notes: readonly LinearDosingWarning[];
}

export interface LinkedLinearExtractionResult {
  readonly status: 'ready' | 'no-profile' | 'non-linear-profile' | 'unfitted';
  readonly params: ResolvedLinearPkParameters | null;
  readonly message: string | null;
  readonly sourceModelId: StructuralModelId | null;
  readonly sourceModelLabel: string | null;
}

export interface StandaloneLinearPkInput {
  readonly paramMode: StandaloneParamMode;
  readonly route: AdministrationRoute;
  readonly units: ProfileUnits;
  readonly bodyWeightKg?: number | null;
  readonly molecularWeightGPerMol?: number | null;
  /** Value in display clearance units (required for 'cl-vd' and 'cl-thalf'). */
  readonly clDisplay?: number | null;
  /** Value in display volume units (required for 'cl-vd', 'ke-vd', 'thalf-vd'). */
  readonly vdDisplay?: number | null;
  /** Value in display rate constant units (required for 'ke-vd'). */
  readonly keDisplay?: number | null;
  /** Value in display time units (required for 'thalf-vd' and 'cl-thalf'). */
  readonly tHalfDisplay?: number | null;
  /** Bioavailability F in (0, 1]; defaults to 1 for IV routes. */
  readonly bioavailability?: number | null;
  /** Optional intermittent IV infusion duration in display time units. */
  readonly infusionDurationDisplay?: number | null;
  /** Optional absorption rate constant ka in display rate constant units. */
  readonly kaDisplay?: number | null;
}

export interface StandaloneParameterResolutionResult {
  readonly valid: boolean;
  readonly params: ResolvedLinearPkParameters | null;
  readonly errors: readonly string[];
}

export interface TargetCssQuery {
  readonly targetCssDisplay: number | null;
  readonly regimenStyle: DosingRegimenStyle;
  /** Required when regimenStyle === 'intermittent', in display time units. */
  readonly intervalDisplay?: number | null;
  /** Optional intermittent IV infusion duration override, in display time units. */
  readonly infusionDurationDisplay?: number | null;
  readonly includeLoadingDose: boolean;
}

export interface TargetCssSolution {
  readonly status: 'ok' | 'invalid';
  readonly errors: readonly string[];
  readonly warnings: readonly LinearDosingWarning[];
  readonly assumptions: readonly string[];
  readonly disclaimer: string;
  readonly regimenStyle: DosingRegimenStyle;
  readonly targetCss: LinearDosingQuantity | null;
  readonly interval: LinearDosingQuantity | null;
  readonly infusionDuration: LinearDosingQuantity | null;
  /** Maintenance dose per interval (intermittent mode). */
  readonly maintenanceDose: LinearDosingQuantity | null;
  /** Continuous IV infusion rate R0 (continuous-infusion mode) or average rate MD/tau (intermittent). */
  readonly infusionRate: LinearDosingQuantity | null;
  /** Equivalent daily dose rate (displayDose / day) for bedside readability. */
  readonly dailyDose: LinearDosingQuantity | null;
  /** Loading dose LD = Vd * Css / F. */
  readonly loadingDose: LinearDosingQuantity | null;
  readonly includeLoadingDose: boolean;
  /** Steady-state accumulation factor 1 / (1 - exp(-ke * tau)) for intermittent regimens. */
  readonly accumulationFactor: number | null;
  readonly predictedSteadyStatePeak: LinearDosingQuantity | null;
  readonly predictedSteadyStateTrough: LinearDosingQuantity | null;
  readonly timeToSteadyStateMin: LinearDosingQuantity | null;
  readonly timeToSteadyStateMax: LinearDosingQuantity | null;
  readonly derivationTrace: DerivationTrace;
}

export interface TargetPeakTroughQuery {
  readonly targetPeakDisplay: number | null;
  readonly targetTroughDisplay: number | null;
  /** Optional manual dosing interval in display time units; if null, uses practical suggested interval. */
  readonly intervalDisplay?: number | null;
  /** Optional intermittent IV infusion duration in display time units. */
  readonly infusionDurationDisplay?: number | null;
  readonly includeLoadingDose: boolean;
}

export interface TargetPeakTroughSolution {
  readonly status: 'ok' | 'infeasible' | 'invalid';
  readonly errors: readonly string[];
  readonly warnings: readonly LinearDosingWarning[];
  readonly assumptions: readonly string[];
  readonly disclaimer: string;
  readonly targetPeak: LinearDosingQuantity | null;
  readonly targetTrough: LinearDosingQuantity | null;
  readonly tauMax: LinearDosingQuantity | null;
  readonly suggestedInterval: LinearDosingQuantity | null;
  readonly selectedInterval: LinearDosingQuantity | null;
  readonly usingSuggestedInterval: boolean;
  readonly infusionDuration: LinearDosingQuantity | null;
  /** Recommended peak-anchored maintenance dose MD. */
  readonly maintenanceDose: LinearDosingQuantity | null;
  /** Minimum feasible maintenance dose keeping C_ss,trough >= C_trough,target. */
  readonly maintenanceDoseMin: LinearDosingQuantity | null;
  /** Maximum feasible maintenance dose keeping C_ss,peak <= C_peak,target. */
  readonly maintenanceDoseMax: LinearDosingQuantity | null;
  /** Loading dose LD = MD / (1 - exp(-ke * tau)) achieving target peak on dose 1. */
  readonly loadingDose: LinearDosingQuantity | null;
  readonly includeLoadingDose: boolean;
  readonly predictedSteadyStatePeak: LinearDosingQuantity | null;
  readonly predictedSteadyStateTrough: LinearDosingQuantity | null;
  readonly predictedSteadyStateAvg: LinearDosingQuantity | null;
  readonly timeToSteadyStateMin: LinearDosingQuantity | null;
  readonly timeToSteadyStateMax: LinearDosingQuantity | null;
  readonly derivationTrace: DerivationTrace;
}

export interface DoseAdjustmentQuery {
  readonly regimenStyle: DosingRegimenStyle;
  /** Current maintenance dose per interval (intermittent) or infusion rate (continuous-infusion). */
  readonly currentDoseOrRateDisplay: number | null;
  /** Current interval (required when regimenStyle === 'intermittent'), in display time units. */
  readonly currentIntervalDisplay?: number | null;
  /** Optional new interval for intermittent regimen; defaults to currentIntervalDisplay. */
  readonly targetIntervalDisplay?: number | null;
  readonly observedCssDisplay: number | null;
  readonly targetCssDisplay: number | null;
  readonly includeLoadingBoost: boolean;
  /** Units used when no ResolvedLinearPkParameters are supplied. */
  readonly fallbackUnits?: ProfileUnits;
  readonly fallbackBodyWeightKg?: number | null;
  readonly fallbackMolecularWeightGPerMol?: number | null;
}

export interface DoseAdjustmentSolution {
  readonly status: 'ok' | 'invalid';
  readonly errors: readonly string[];
  readonly warnings: readonly LinearDosingWarning[];
  readonly assumptions: readonly string[];
  readonly disclaimer: string;
  readonly regimenStyle: DosingRegimenStyle;
  readonly currentDoseOrRate: LinearDosingQuantity | null;
  readonly newDoseOrRate: LinearDosingQuantity | null;
  /** Exact signed delta (new - current) in display dose or rate units. */
  readonly signedDelta: LinearDosingQuantity | null;
  /** Human-readable signed delta string, e.g., "+150 mg q12h" or "-10 mg/h". */
  readonly formattedSignedDelta: string | null;
  /** Human-readable new regimen string, e.g., "450 mg q12h" or "40 mg/h". */
  readonly formattedNewRegimen: string | null;
  readonly percentChange: number | null;
  readonly currentInterval: LinearDosingQuantity | null;
  readonly targetInterval: LinearDosingQuantity | null;
  readonly observedCss: LinearDosingQuantity | null;
  readonly targetCss: LinearDosingQuantity | null;
  /** Implied patient clearance from observed steady-state level. */
  readonly impliedClearance: LinearDosingQuantity | null;
  /** Incremental catch-up loading boost when C_target > C_obs and Vd is known. */
  readonly catchUpLoadingBoost: LinearDosingQuantity | null;
  /** Estimated hold/washout duration before restarting lower regimen when C_target < C_obs and ke is known. */
  readonly washoutHoldTime: LinearDosingQuantity | null;
  readonly timeToSteadyStateMin: LinearDosingQuantity | null;
  readonly timeToSteadyStateMax: LinearDosingQuantity | null;
  readonly derivationTrace: DerivationTrace;
}

export interface RegimenSimulationPoint {
  readonly timeHours: number;
  readonly timeDisplay: number;
  readonly concentrationBase: number;
  readonly concentrationDisplay: number;
}

export interface RegimenTargetOverlay {
  readonly kind: 'single-target' | 'window';
  readonly targetDisplay?: number;
  readonly observedDisplay?: number;
  readonly peakTargetDisplay?: number;
  readonly troughTargetDisplay?: number;
  /** Optional shaded therapeutic concentration band rendered alongside a single target line. */
  readonly bandLowDisplay?: number;
  readonly bandHighDisplay?: number;
  readonly bandLabel?: string;
}

export interface LinearRegimenSimulationInput {
  readonly params: ResolvedLinearPkParameters;
  readonly regimenStyle: DosingRegimenStyle;
  /** Maintenance dose (mg) for intermittent, or infusion rate R0 (mg/h) for continuous infusion. */
  readonly maintenanceDoseOrRateBase: number;
  /** Dosing interval in hours (required for intermittent). */
  readonly intervalHours?: number;
  /** Optional intermittent IV infusion duration in hours (< intervalHours). */
  readonly infusionDurationHours?: number | null;
  /** Optional loading dose in mg given at t = 0. */
  readonly loadingDoseBase?: number | null;
  readonly useLoadingDose: boolean;
  /** Optional pre-existing baseline plasma concentration in base units (e.g., C_obs in Dose Adjustment). */
  readonly initialConcentrationBase?: number;
  /** Optional explicit number of intervals (intermittent) or simulation horizon in hours. */
  readonly doseCount?: number;
  readonly targetOverlay: RegimenTargetOverlay;
}

export interface LinearRegimenSimulationResult {
  readonly points: readonly RegimenSimulationPoint[];
  readonly doseTimesDisplay: readonly number[];
  readonly horizonDisplay: number;
  readonly doseCount: number;
  readonly usedLoadingDose: boolean;
  readonly steadyStatePeakDisplay: number;
  readonly steadyStateTroughDisplay: number;
  readonly steadyStateAvgDisplay: number;
  readonly firstDosePeakDisplay: number;
  readonly targetOverlay: RegimenTargetOverlay;
  readonly timeUnit: string;
  readonly concentrationUnit: string;
  /** Optional subtitle tag displayed in the plot header (e.g., "RK4 Michaelis–Menten"). */
  readonly subtitleNote?: string;
}

export type RegimenSimulationResult = LinearRegimenSimulationResult;

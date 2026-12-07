import {
  type DosingRegimenStyle,
  type DosingSourceKind,
  type LinearDosingQuantity,
  type RegimenTargetOverlay,
} from './clinicalDosingTypes';
import {
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type ProfileUnits,
  type StructuralModelId,
} from './types';

export const MM_STANDALONE_PARAM_MODES = ['two-point', 'manual-vmax-km'] as const;
export type MmStandaloneParamMode = (typeof MM_STANDALONE_PARAM_MODES)[number];

export const MM_VMAX_INPUT_PERIODS = ['day', 'time-unit'] as const;
export type MmVmaxInputPeriod = (typeof MM_VMAX_INPUT_PERIODS)[number];

export type MmEstimationMethod = 'linked-curve' | 'two-point' | 'manual';

export type MmDosingWarningCode =
  | 'EXTREME_SATURATION'
  | 'APPROACHING_SATURATION'
  | 'MODERATE_NONLINEARITY'
  | 'PRACTICAL_DOSE_OVERSHOOT'
  | 'APPARENT_PARAMETERS'
  | 'MISSING_VD_FOR_SIMULATION'
  | 'LINEAR_PROFILE_LINKED';

export interface MmDosingWarning {
  readonly code: MmDosingWarningCode;
  readonly severity: 'info' | 'warning' | 'error';
  readonly message: string;
}

export interface MmSteadyStatePairRecord {
  readonly dailyDoseDisplay: number;
  readonly dailyDoseBaseMg: number;
  readonly effectiveRateBaseMgPerHour: number;
  readonly cssDisplay: number;
  readonly cssBase: number;
}

export interface ResolvedMmPkParameters {
  readonly source: DosingSourceKind;
  readonly sourceLabel: string;
  readonly sourceModelId: StructuralModelId | null;
  readonly estimationMethod: MmEstimationMethod;
  readonly route: AdministrationRoute;
  readonly units: ProfileUnits;
  readonly bodyWeightKg: number | null;
  readonly molecularWeightGPerMol: number | null;
  readonly displayUnits: DerivedDisplayUnits;
  readonly apparentParameters: boolean;
  /** Maximum active-drug elimination rate Vmax (mg/h; or Vmax/F when apparentParameters is true). */
  readonly vmaxBase: number;
  /** Michaelis constant Km in base concentration units (mg/L). */
  readonly kmBase: number;
  /** Volume of distribution Vd in base volume units (L; or Vd/F when apparentParameters is true). Optional for dose math, required for t90% & RK4 simulation. */
  readonly vdBase: number | null;
  /** Salt factor S in (0, 1] (e.g., 0.92 for sodium phenytoin capsules/IV, 1.0 for free acid). */
  readonly saltFactor: number;
  /** Effective bioavailability F in (0, 1] applied in dosing equations (1 when apparentParameters is true or IV). */
  readonly bioavailability: number;
  /** Optional absorption rate constant ka (h^-1) for extravascular RK4 simulation. */
  readonly kaBase: number | null;
  /** Optional intermittent IV infusion duration T_inf (h) for RK4 simulation. */
  readonly infusionDurationBase: number | null;
  /** The two steady-state pairs in user entry order when estimationMethod === 'two-point'. */
  readonly referencePairs: readonly [MmSteadyStatePairRecord, MmSteadyStatePairRecord] | null;
  readonly notes: readonly MmDosingWarning[];
}

export interface LinkedMmExtractionResult {
  readonly status: 'ready' | 'no-profile' | 'linear-profile' | 'unfitted';
  readonly params: ResolvedMmPkParameters | null;
  readonly message: string | null;
  readonly sourceModelId: StructuralModelId | null;
  readonly sourceModelLabel: string | null;
}

export interface MmTwoPointInput {
  readonly route: AdministrationRoute;
  readonly units: ProfileUnits;
  readonly bodyWeightKg?: number | null;
  readonly molecularWeightGPerMol?: number | null;
  /** Prescribed daily dose 1 in display dose units per day (e.g., 300 mg/day). */
  readonly dailyDose1Display: number | null;
  /** Steady-state concentration 1 in display concentration units (e.g., 10 mg/L). */
  readonly css1Display: number | null;
  /** Prescribed daily dose 2 in display dose units per day (e.g., 400 mg/day). */
  readonly dailyDose2Display: number | null;
  /** Steady-state concentration 2 in display concentration units (e.g., 20 mg/L). */
  readonly css2Display: number | null;
  /** Salt factor S in (0, 1]; defaults to 1. */
  readonly saltFactor?: number | null;
  /** Bioavailability F in (0, 1]; defaults to 1 (always 1 for IV). */
  readonly bioavailability?: number | null;
  /** Optional volume of distribution Vd in display volume units (for t90% and RK4 simulation). */
  readonly vdDisplay?: number | null;
  /** Optional absorption rate constant ka in display rate constant units. */
  readonly kaDisplay?: number | null;
  /** Optional intermittent IV infusion duration T_inf in display time units. */
  readonly infusionDurationDisplay?: number | null;
}

export interface MmManualInput {
  readonly route: AdministrationRoute;
  readonly units: ProfileUnits;
  readonly bodyWeightKg?: number | null;
  readonly molecularWeightGPerMol?: number | null;
  readonly vmaxPeriod: MmVmaxInputPeriod;
  /** Vmax in display dose/day (when vmaxPeriod === 'day') or display vmax unit (when 'time-unit'). */
  readonly vmaxDisplay: number | null;
  /** Km in display concentration units. */
  readonly kmDisplay: number | null;
  /** Optional volume of distribution Vd in display volume units. */
  readonly vdDisplay?: number | null;
  /** Salt factor S in (0, 1]; defaults to 1. */
  readonly saltFactor?: number | null;
  /** Bioavailability F in (0, 1]; defaults to 1 (always 1 for IV). */
  readonly bioavailability?: number | null;
  /** Optional absorption rate constant ka in display rate constant units. */
  readonly kaDisplay?: number | null;
  /** Optional intermittent IV infusion duration T_inf in display time units. */
  readonly infusionDurationDisplay?: number | null;
}

export interface MmParameterResolutionResult {
  readonly valid: boolean;
  readonly params: ResolvedMmPkParameters | null;
  readonly errors: readonly string[];
}

export interface MmTargetDoseQuery {
  readonly targetCssDisplay: number | null;
  readonly regimenStyle: DosingRegimenStyle;
  /** Dosing interval in display time units (required when regimenStyle === 'intermittent'). */
  readonly intervalDisplay?: number | null;
  /** Optional current prescribed daily dose (display dose/day); defaults to Pair 2 in 2-point mode. */
  readonly currentDailyDoseDisplay?: number | null;
  /** Optional current steady-state concentration (display conc); defaults to Pair 2 in 2-point mode. */
  readonly currentCssDisplay?: number | null;
  /** Optional therapeutic band lower bound in display concentration units. */
  readonly targetBandLowDisplay?: number | null;
  /** Optional therapeutic band upper bound in display concentration units. */
  readonly targetBandHighDisplay?: number | null;
  readonly includeLoadingDose: boolean;
}

export interface MmSensitivityMetrics {
  /** Saturation fraction f_sat = R / Vmax = C_target / (Km + C_target) in (0, 1). */
  readonly saturationFraction: number;
  readonly saturationPercent: number;
  /** Instantaneous local elasticity E = (dC/C)/(dR/R) = 1 + C_target / Km = 1 / (1 - f_sat). */
  readonly localElasticity: number;
  /** Finite probe dose increase percentage (default 10%). */
  readonly probeDoseIncreasePercent: number;
  /** Finite concentration percentage increase for the +10% dose probe, or null if probe >= Vmax. */
  readonly probeConcIncreasePercent: number | null;
  readonly probeExceedsVmax: boolean;
  readonly probeSensitivityRatio: number | null;
  readonly probeSummary: string;
  /** Actual regimen-change sensitivity when a current steady-state pair is available. */
  readonly actualDoseChangePercent: number | null;
  readonly actualConcChangePercent: number | null;
  readonly actualSensitivityRatio: number | null;
  readonly actualSummary: string | null;
}

export interface MmTargetDoseSolution {
  readonly status: 'ok' | 'invalid';
  readonly errors: readonly string[];
  readonly warnings: readonly MmDosingWarning[];
  readonly assumptions: readonly string[];
  readonly disclaimer: string;
  readonly regimenStyle: DosingRegimenStyle;
  readonly vmaxHourly: LinearDosingQuantity | null;
  readonly vmaxDaily: LinearDosingQuantity | null;
  readonly km: LinearDosingQuantity | null;
  readonly vd: LinearDosingQuantity | null;
  readonly saltFactor: number;
  readonly bioavailability: number;
  readonly targetCss: LinearDosingQuantity | null;
  /** Active-drug steady-state dosing rate R = Vmax * Css / (Km + Css) in display dose/time. */
  readonly requiredActiveRate: LinearDosingQuantity | null;
  /** Active-drug daily rate in display dose/day. */
  readonly requiredActiveDailyRate: LinearDosingQuantity | null;
  /** Prescribed (salt & F adjusted) dosing rate in display dose/time. */
  readonly requiredPrescribedRate: LinearDosingQuantity | null;
  /** Exact required prescribed daily dose = R_daily / (S * F) in display dose/day. */
  readonly requiredDailyDose: LinearDosingQuantity | null;
  /** Practical clinically rounded daily dose in display dose/day. */
  readonly practicalDailyDose: LinearDosingQuantity | null;
  /** Predicted Css achieved by practicalDailyDose, or null if practical dose >= Vmax / (S * F). */
  readonly practicalPredictedCss: LinearDosingQuantity | null;
  readonly interval: LinearDosingQuantity | null;
  readonly maintenanceDosePerInterval: LinearDosingQuantity | null;
  readonly formattedRegimen: string | null;
  readonly currentDailyDose: LinearDosingQuantity | null;
  readonly currentCss: LinearDosingQuantity | null;
  readonly signedDeltaDailyDose: LinearDosingQuantity | null;
  readonly formattedSignedDelta: string | null;
  readonly dosePercentChange: number | null;
  readonly loadingDose: LinearDosingQuantity | null;
  readonly includeLoadingDose: boolean;
  readonly sensitivity: MmSensitivityMetrics | null;
  readonly timeTo90PercentSteadyState: LinearDosingQuantity | null;
  readonly timeTo90PercentSteadyStateDays: number | null;
  readonly targetBandLowDisplay: number | null;
  readonly targetBandHighDisplay: number | null;
  readonly targetBandIsDefault: boolean;
}

export interface MmRegimenSimulationInput {
  readonly params: ResolvedMmPkParameters;
  readonly regimenStyle: DosingRegimenStyle;
  /** Prescribed maintenance dose per interval (mg) for intermittent, or prescribed infusion rate (mg/h) for continuous infusion. */
  readonly maintenanceDoseOrRateBase: number;
  /** Dosing interval in hours (required when regimenStyle === 'intermittent'). */
  readonly intervalHours?: number;
  /** Optional intermittent IV infusion duration in hours (< intervalHours). */
  readonly infusionDurationHours?: number | null;
  /** Optional prescribed loading dose in mg given at t = 0. */
  readonly loadingDoseBase?: number | null;
  readonly useLoadingDose: boolean;
  /** Optional pre-existing baseline plasma concentration in base units (e.g., current Css). */
  readonly initialConcentrationBase?: number;
  /** Analytical t90% in hours (used to choose an informative simulation horizon). */
  readonly timeTo90SteadyStateHours?: number | null;
  /** Optional explicit number of intervals (intermittent) or horizon hours (continuous). */
  readonly doseCount?: number;
  readonly targetOverlay: RegimenTargetOverlay;
}

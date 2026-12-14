export const TIME_UNITS = ['min', 'h', 'day'] as const;
export type TimeUnit = (typeof TIME_UNITS)[number];

export const CONCENTRATION_UNITS = ['ng/mL', 'µg/mL', 'mg/L', 'µg/L', 'nmol/L'] as const;
export type ConcentrationUnit = (typeof CONCENTRATION_UNITS)[number];

export const DOSE_UNITS = ['µg', 'mg', 'g', 'mg/kg', 'µg/kg'] as const;
export type DoseUnit = (typeof DOSE_UNITS)[number];

export type CanonicalConcentrationUnit = 'mg/L' | 'nmol/L';
export type ConcentrationDimension = 'mass-per-volume' | 'molar';

export const DOSING_MODES = ['single', 'steady-state-interval', 'dosing-history'] as const;
export type DosingMode = (typeof DOSING_MODES)[number];
export const DEFAULT_DOSING_MODE: DosingMode = 'single';

export const DOSING_MODE_LABELS: Readonly<Record<DosingMode, string>> = {
  single: 'Single Dose',
  'steady-state-interval': 'Steady-State Interval',
  'dosing-history': 'Multiple Doses',
};

export function isDosingMode(value: unknown): value is DosingMode {
  return typeof value === 'string' && (DOSING_MODES as readonly string[]).includes(value);
}

export const ADMINISTRATION_ROUTES = ['iv-bolus', 'iv-infusion', 'extravascular'] as const;
export type AdministrationRoute = (typeof ADMINISTRATION_ROUTES)[number];

export const ADMINISTRATION_ROUTE_LABELS: Readonly<Record<AdministrationRoute, string>> = {
  'iv-bolus': 'IV Bolus',
  'iv-infusion': 'IV Infusion',
  extravascular: 'Extravascular',
};

export function isAdministrationRoute(value: unknown): value is AdministrationRoute {
  return (
    typeof value === 'string' && (ADMINISTRATION_ROUTES as readonly string[]).includes(value)
  );
}

/** Type guard for a positive finite number (> 0). */
export function isPositiveFinite(value: number | null | undefined): value is number {
  return value !== undefined && value !== null && Number.isFinite(value) && value > 0;
}

/** Shared validator for positive finite administered doses (> 0). */
export function resolveValidPositiveDose(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/** Shared validator for positive finite infusion durations (> 0). */
export function resolveValidInfusionDuration(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : null;
}

/** Shared validator for positive finite Steady-State Interval tau (> 0). */
export function resolveValidSteadyStateInterval(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/** Shared validator for bioavailability F in (0, 1]. */
export function resolveValidBioavailability(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) && value > 0 && value <= 1 ? value : null;
}

export const BLQ_POLICIES = ['regulatory', 'omit-all'] as const;
export type BlqPolicy = (typeof BLQ_POLICIES)[number];
export const DEFAULT_BLQ_POLICY: BlqPolicy = 'regulatory';

export const TRAPEZOIDAL_RULES = ['linear-up-log-down', 'linear'] as const;
export type TrapezoidalRule = (typeof TRAPEZOIDAL_RULES)[number];
export const DEFAULT_TRAPEZOIDAL_RULE: TrapezoidalRule = 'linear-up-log-down';

export const WEIGHTING_SCHEMES = ['1/c2', '1/c', '1'] as const;
export type WeightingScheme = (typeof WEIGHTING_SCHEMES)[number];
export const DEFAULT_WEIGHTING_SCHEME: WeightingScheme = '1/c2';

export const LAG_TIME_MODES = ['auto', 'include', 'exclude'] as const;
export type LagTimeMode = (typeof LAG_TIME_MODES)[number];
export const DEFAULT_LAG_TIME_MODE: LagTimeMode = 'auto';

export function isLagTimeMode(value: unknown): value is LagTimeMode {
  return typeof value === 'string' && (LAG_TIME_MODES as readonly string[]).includes(value);
}

export const STRUCTURAL_MODEL_IDS = [
  '1comp-iv-bolus',
  '2comp-iv-bolus',
  '3comp-iv-bolus',
  '1comp-mm-iv-bolus',
  '1comp-iv-infusion',
  '2comp-iv-infusion',
  '3comp-iv-infusion',
  '1comp-mm-iv-infusion',
  '1comp-extravascular',
  '1comp-extravascular-tlag',
  '2comp-extravascular',
  '2comp-extravascular-tlag',
  '1comp-mm-extravascular',
  '1comp-mm-extravascular-tlag',
] as const;
export type StructuralModelId = (typeof STRUCTURAL_MODEL_IDS)[number];

export function isStructuralModelId(value: unknown): value is StructuralModelId {
  return (
    typeof value === 'string' && (STRUCTURAL_MODEL_IDS as readonly string[]).includes(value)
  );
}

export type BlqObservationPosition =
  | 'leading'
  | 'embedded-pre-tmax'
  | 'embedded-post-tmax'
  | 'trailing'
  | 'quantifiable'
  | 'excluded'
  | 'incomplete';

export type BlqDisposition =
  | 'active'
  | 'blq-zero-for-auc'
  | 'blq-omitted'
  | 'excluded'
  | 'incomplete';

export type TerminalPhaseOverride = 'include' | 'exclude' | null;

export const PROFILE_SCHEMA_VERSION = 2 as const;

export interface ObservationStatusFlags {
  readonly blq: boolean;
  readonly excluded: boolean;
  readonly terminalOverride: TerminalPhaseOverride;
}

export interface Observation {
  readonly id: string;
  readonly time: number;
  readonly concentration: number | null;
  readonly rawConcentration?: string;
  readonly flags: ObservationStatusFlags;
}

export interface DosingEvent {
  readonly id: string;
  readonly time: number;
  readonly amount: number | null;
  readonly route?: AdministrationRoute;
  readonly infusionDuration?: number;
  readonly bioavailability?: number;
}

export type CovariateValue = number | string | boolean;
export type Covariates = Readonly<Record<string, CovariateValue>>;

export interface ProfileUnits {
  readonly time: TimeUnit;
  readonly concentration: ConcentrationUnit;
  readonly dose: DoseUnit;
}

export interface ConcentrationTimeProfile {
  readonly schemaVersion: typeof PROFILE_SCHEMA_VERSION;
  readonly id: string;
  readonly subjectId: string;
  readonly label?: string;
  readonly units: ProfileUnits;
  readonly blqPolicy: BlqPolicy;
  readonly trapezoidalRule?: TrapezoidalRule;
  readonly weightingScheme?: WeightingScheme;
  readonly lagTimeMode?: LagTimeMode;
  readonly dosingMode: DosingMode;
  readonly steadyStateInterval?: number | null;
  readonly dosingEvents: readonly DosingEvent[];
  readonly bodyWeightKg: number | null;
  readonly molecularWeightGPerMol?: number | null;
  readonly observations: readonly Observation[];
  readonly covariates: Covariates;
}

export type GateRequirementCode =
  | 'EXPLICIT_UNITS'
  | 'POSITIVE_DOSE'
  | 'MIN_DOSING_EVENTS'
  | 'INVALID_DOSING_EVENTS'
  | 'STEADY_STATE_INTERVAL_REQUIRED'
  | 'STEADY_STATE_OBSERVATION_OUT_OF_RANGE'
  | 'BODY_WEIGHT_REQUIRED'
  | 'MIN_OBSERVATIONS'
  | 'VALID_OBSERVATION_TIMES';

export interface GateIssue {
  readonly code: GateRequirementCode;
  readonly message: string;
}

export type ProfileWarningCode = 'PRE_DOSE_CARRYOVER';

export interface ProfileWarning {
  readonly code: ProfileWarningCode;
  readonly observationIds: readonly string[];
  readonly message: string;
}

export interface ProfileGateResult {
  readonly ready: boolean;
  readonly activeObservationCount: number;
  readonly requiresBodyWeight: boolean;
  readonly issues: readonly GateIssue[];
  readonly warnings: readonly ProfileWarning[];
}

export interface DisplayUnitConversion {
  readonly label: string;
  readonly fromBase: (baseValue: number) => number;
  readonly toBase: (displayValue: number) => number;
}

export interface DerivedDisplayUnits {
  readonly time: DisplayUnitConversion;
  readonly concentration: DisplayUnitConversion;
  readonly dose: DisplayUnitConversion;
  readonly auc: DisplayUnitConversion;
  readonly aumc: DisplayUnitConversion;
  readonly clearance: DisplayUnitConversion;
  readonly volume: DisplayUnitConversion;
  readonly vmax: DisplayUnitConversion;
  readonly rateConstant: DisplayUnitConversion;
  readonly halfLife: DisplayUnitConversion;
}

export interface NormalizedObservation {
  readonly id: string;
  readonly timeHours: number;
  readonly concentrationBase: number | null;
  readonly concentrationUnit: CanonicalConcentrationUnit;
  readonly flags: ObservationStatusFlags;
  readonly blqDisposition: BlqDisposition;
  readonly preDoseTrough: boolean;
  readonly dosingIntervalIndex: number;
}

export interface NormalizedDosingEvent {
  readonly id: string;
  readonly timeHours: number;
  readonly amountMg: number;
  readonly route?: AdministrationRoute;
  readonly infusionDurationHours?: number;
  readonly bioavailability?: number;
}

export interface NormalizedProfile {
  readonly profileId: string;
  readonly subjectId: string;
  readonly dosingMode: DosingMode;
  readonly steadyStateIntervalHours: number | null;
  readonly blqPolicy: BlqPolicy;
  readonly canonicalUnits: {
    readonly time: 'h';
    readonly dose: 'mg';
    readonly concentration: CanonicalConcentrationUnit;
  };
  readonly dosingEvents: readonly NormalizedDosingEvent[];
  readonly observations: readonly NormalizedObservation[];
  readonly warnings: readonly ProfileWarning[];
  readonly displayUnits: DerivedDisplayUnits;
}

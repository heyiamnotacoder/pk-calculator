import {
  createBlankProfile,
  DEFAULT_BLQ_POLICY,
  DEFAULT_LAG_TIME_MODE,
  DEFAULT_TRAPEZOIDAL_RULE,
  DEFAULT_WEIGHTING_SCHEME,
  PROFILE_SCHEMA_VERSION,
  type AdministrationRoute,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type Covariates,
  type DosingEvent,
  type LagTimeMode,
  type PresetId,
  type ProfileUnits,
  type StructuralModelId,
  type TabularColumnMapping,
  type TerminalPhaseSelectionSnapshot,
  type TrapezoidalRule,
  type WeightingScheme,
} from '../../pk';
import { type WorkspaceSnapshot } from '../../export/workspaceSnapshot';
import {
  createInitialClinicalDosingState,
  type ClinicalDosingAction,
  type ClinicalDosingState,
} from './clinicalDosingReducer';
import { type ActiveTabularImport } from './TabularImportPanel';
import { type WorkbenchStageId } from './WorkbenchShell';
import {
  createStarterDrafts,
  draftsToObservations,
  hasPopulatedDrafts,
  observationsToDrafts,
  type ObservationDraft,
} from './observationDrafts';

export interface ProfileMetaState {
  readonly id: string;
  readonly subjectId: string;
  readonly label?: string;
  readonly units: ProfileUnits;
  readonly blqPolicy: BlqPolicy;
  readonly trapezoidalRule: TrapezoidalRule;
  readonly weightingScheme: WeightingScheme;
  readonly lagTimeMode: LagTimeMode;
  readonly dosingEvents: readonly DosingEvent[];
  readonly molecularWeightGPerMol?: number | null;
  readonly covariates: Covariates;
}

export type ObservationInputMode = 'manual' | 'file' | 'paste' | 'presets';

export interface SnapshotFeedback {
  readonly kind: 'info' | 'error';
  readonly message: string;
}

export interface WorkbenchState {
  readonly showLanding: boolean;
  readonly activeStage: WorkbenchStageId;
  readonly observationInputMode: ObservationInputMode;
  readonly meta: ProfileMetaState;
  readonly doseInput: string;
  readonly bodyWeightInput: string;
  readonly infusionDurationInput: string;
  readonly bioavailabilityInput: string;
  readonly flipFlopMode: boolean;
  readonly drafts: readonly ObservationDraft[];
  readonly activePresetId: PresetId | null;
  /** Monotonic count of SELECT_PRESET loads; keys the Presets-tab table arrival & fill highlight without remounting on edits. */
  readonly presetFillRevision: number;
  readonly activeImport: ActiveTabularImport | null;
  readonly selectedModelOverride: StructuralModelId | null;
  readonly showFeatheringOverlay: boolean;
  readonly clinicalDosing: ClinicalDosingState;
  readonly printReportOpen: boolean;
  readonly snapshotFeedback: SnapshotFeedback | null;
}

export type WorkbenchAction =
  | { readonly type: 'OPEN_LANDING' }
  | { readonly type: 'SELECT_STAGE'; readonly stage: WorkbenchStageId }
  | { readonly type: 'SET_OBSERVATION_INPUT_MODE'; readonly mode: ObservationInputMode }
  | { readonly type: 'IMPORT_RAW_TEXT'; readonly rawText: string; readonly sourceName?: string }
  | { readonly type: 'UPDATE_IMPORT_MAPPING'; readonly patch: Partial<TabularColumnMapping> }
  | { readonly type: 'SELECT_IMPORT_SUBJECT_ID'; readonly subjectId: string }
  | { readonly type: 'DISMISS_IMPORT' }
  | { readonly type: 'SELECT_PRESET'; readonly presetId: PresetId }
  | { readonly type: 'SET_BLQ_POLICY'; readonly blqPolicy: BlqPolicy }
  | { readonly type: 'SET_TRAPEZOIDAL_RULE'; readonly trapezoidalRule: TrapezoidalRule }
  | { readonly type: 'SET_WEIGHTING_SCHEME'; readonly weightingScheme: WeightingScheme }
  | { readonly type: 'SET_LAG_TIME_MODE'; readonly lagTimeMode: LagTimeMode }
  | { readonly type: 'SET_MODEL_OVERRIDE'; readonly modelId: StructuralModelId | null }
  | { readonly type: 'SET_ROUTE_OVERRIDE'; readonly route: AdministrationRoute | null }
  | { readonly type: 'SET_INFUSION_DURATION_INPUT'; readonly raw: string }
  | { readonly type: 'RESET_INFUSION_DURATION' }
  | { readonly type: 'SET_BIOAVAILABILITY_INPUT'; readonly raw: string }
  | { readonly type: 'RESET_BIOAVAILABILITY' }
  | { readonly type: 'TOGGLE_FLIP_FLOP_MODE' }
  | { readonly type: 'TOGGLE_FEATHERING_OVERLAY' }
  | { readonly type: 'SET_SUBJECT_ID'; readonly subjectId: string }
  | { readonly type: 'SET_DOSE_INPUT'; readonly raw: string }
  | { readonly type: 'SET_BODY_WEIGHT_INPUT'; readonly raw: string }
  | { readonly type: 'UPDATE_UNITS'; readonly patch: Partial<ProfileUnits> }
  | {
      readonly type: 'UPDATE_DRAFT';
      readonly id: string;
      readonly patch: Partial<Pick<ObservationDraft, 'timeInput' | 'concentrationInput' | 'excluded'>>;
    }
  | { readonly type: 'ADD_OBSERVATION'; readonly afterId?: string }
  | { readonly type: 'DELETE_OBSERVATION'; readonly id: string }
  | { readonly type: 'SORT_OBSERVATIONS' }
  | { readonly type: 'TOGGLE_OBSERVATION_EXCLUSION'; readonly id: string }
  | {
      readonly type: 'TOGGLE_OBSERVATION_TERMINAL_PHASE';
      readonly id: string;
      readonly selection: TerminalPhaseSelectionSnapshot;
    }
  | { readonly type: 'RESET_TERMINAL_PHASE' }
  | { readonly type: 'REINCLUDE_ALL_EXCLUDED' }
  | { readonly type: 'CLINICAL_DOSING'; readonly action: ClinicalDosingAction }
  | { readonly type: 'RESTORE_SNAPSHOT'; readonly snapshot: WorkspaceSnapshot }
  | { readonly type: 'SET_PRINT_REPORT_OPEN'; readonly open: boolean }
  | { readonly type: 'TOGGLE_PRINT_REPORT' }
  | { readonly type: 'SET_SNAPSHOT_FEEDBACK'; readonly feedback: SnapshotFeedback | null }
  | { readonly type: 'RESET_PROFILE' };

/**
 * Exhaustive compile-time map governing preset mode: editing any profile field or importing
 * tabular data clears activePresetId; navigation and analysis-policy toggles preserve it.
 */
export const CLEARS_ACTIVE_PRESET: Readonly<Record<WorkbenchAction['type'], boolean>> = {
  OPEN_LANDING: false,
  SELECT_STAGE: false,
  SET_OBSERVATION_INPUT_MODE: false,
  IMPORT_RAW_TEXT: true,
  UPDATE_IMPORT_MAPPING: true,
  SELECT_IMPORT_SUBJECT_ID: true,
  DISMISS_IMPORT: false,
  SELECT_PRESET: false,
  SET_BLQ_POLICY: false,
  SET_TRAPEZOIDAL_RULE: false,
  SET_WEIGHTING_SCHEME: false,
  SET_LAG_TIME_MODE: false,
  SET_MODEL_OVERRIDE: false,
  SET_ROUTE_OVERRIDE: false,
  SET_INFUSION_DURATION_INPUT: false,
  RESET_INFUSION_DURATION: false,
  SET_BIOAVAILABILITY_INPUT: false,
  RESET_BIOAVAILABILITY: false,
  TOGGLE_FLIP_FLOP_MODE: false,
  TOGGLE_FEATHERING_OVERLAY: false,
  SET_SUBJECT_ID: true,
  SET_DOSE_INPUT: true,
  SET_BODY_WEIGHT_INPUT: true,
  UPDATE_UNITS: true,
  UPDATE_DRAFT: true,
  ADD_OBSERVATION: true,
  DELETE_OBSERVATION: true,
  SORT_OBSERVATIONS: false,
  TOGGLE_OBSERVATION_EXCLUSION: false,
  TOGGLE_OBSERVATION_TERMINAL_PHASE: false,
  RESET_TERMINAL_PHASE: false,
  REINCLUDE_ALL_EXCLUDED: false,
  CLINICAL_DOSING: false,
  RESTORE_SNAPSHOT: false,
  SET_PRINT_REPORT_OPEN: false,
  TOGGLE_PRINT_REPORT: false,
  SET_SNAPSHOT_FEEDBACK: false,
  RESET_PROFILE: true,
};

export function parseOptionalFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseOptionalPositiveNumber(raw: string): number | null {
  const parsed = parseOptionalFiniteNumber(raw);
  return parsed !== null && parsed > 0 ? parsed : null;
}

export function parseOptionalBioavailability(raw: string): number | null {
  const parsed = parseOptionalFiniteNumber(raw);
  return parsed !== null && parsed > 0 && parsed <= 1 ? parsed : null;
}

export function profileToMeta(profile: ConcentrationTimeProfile): ProfileMetaState {
  return {
    id: profile.id,
    subjectId: profile.subjectId,
    ...(profile.label !== undefined ? { label: profile.label } : {}),
    units: { ...profile.units },
    blqPolicy: profile.blqPolicy ?? DEFAULT_BLQ_POLICY,
    trapezoidalRule: profile.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE,
    weightingScheme: profile.weightingScheme ?? DEFAULT_WEIGHTING_SCHEME,
    lagTimeMode: profile.lagTimeMode ?? DEFAULT_LAG_TIME_MODE,
    dosingEvents: profile.dosingEvents,
    ...(profile.molecularWeightGPerMol !== undefined
      ? { molecularWeightGPerMol: profile.molecularWeightGPerMol }
      : {}),
    covariates: profile.covariates,
  };
}

function hydrateInputsFromProfile(profile: ConcentrationTimeProfile) {
  const primaryDose = profile.dosingEvents[0];
  const primaryAmount = primaryDose?.amount ?? null;
  return {
    meta: profileToMeta(profile),
    doseInput: primaryAmount !== null ? String(primaryAmount) : '',
    bodyWeightInput: profile.bodyWeightKg !== null ? String(profile.bodyWeightKg) : '',
    infusionDurationInput:
      primaryDose?.infusionDuration !== undefined ? String(primaryDose.infusionDuration) : '',
    bioavailabilityInput:
      primaryDose?.bioavailability !== undefined ? String(primaryDose.bioavailability) : '',
    drafts: observationsToDrafts(profile.observations),
  };
}

export function createInitialWorkbenchState(
  persisted: ConcentrationTimeProfile | null,
  options?: { readonly showLanding?: boolean },
): WorkbenchState {
  if (persisted) {
    return {
      showLanding: false,
      activeStage: 'input-dose',
      observationInputMode: 'manual',
      ...hydrateInputsFromProfile(persisted),
      flipFlopMode: false,
      activePresetId: null,
      presetFillRevision: 0,
      activeImport: null,
      selectedModelOverride: null,
      showFeatheringOverlay: false,
      clinicalDosing: createInitialClinicalDosingState(),
      printReportOpen: false,
      snapshotFeedback: null,
    };
  }

  return {
    showLanding: options?.showLanding ?? true,
    activeStage: 'input-dose',
    observationInputMode: 'manual',
    meta: profileToMeta(createBlankProfile()),
    doseInput: '',
    bodyWeightInput: '',
    infusionDurationInput: '',
    bioavailabilityInput: '',
    flipFlopMode: false,
    drafts: createStarterDrafts(1),
    activePresetId: null,
    presetFillRevision: 0,
    activeImport: null,
    selectedModelOverride: null,
    showFeatheringOverlay: false,
    clinicalDosing: createInitialClinicalDosingState(),
    printReportOpen: false,
    snapshotFeedback: null,
  };
}

export function createWorkbenchStateFromSnapshot(snapshot: WorkspaceSnapshot): WorkbenchState {
  const { profile, overrides, clinicalDosing } = snapshot;
  return {
    showLanding: false,
    activeStage: overrides.activeStage,
    observationInputMode: 'manual',
    ...hydrateInputsFromProfile(profile),
    flipFlopMode: overrides.flipFlopMode,
    activePresetId: overrides.activePresetId,
    presetFillRevision: 0,
    activeImport: null,
    selectedModelOverride: overrides.selectedModelOverride,
    showFeatheringOverlay: overrides.showFeatheringOverlay,
    clinicalDosing,
    printReportOpen: false,
    snapshotFeedback: {
      kind: 'info',
      message: `Restored deterministic snapshot for ${profile.subjectId} (${profile.observations.length} Observations).`,
    },
  };
}

/**
 * Pure selector reporting whether the user has entered or loaded any profile or dosing data.
 * Prevents offering "Export JSON" on a completely empty blank workspace.
 */
export function selectHasWorkspaceData(state: WorkbenchState): boolean {
  if (
    state.activePresetId !== null ||
    state.activeImport !== null ||
    state.doseInput.trim() !== '' ||
    state.bodyWeightInput.trim() !== '' ||
    state.meta.subjectId.trim() !== 'SUBJ-01'
  ) {
    return true;
  }
  return hasPopulatedDrafts(state.drafts);
}

export type ActiveProfileInputs = Pick<
  WorkbenchState,
  'meta' | 'doseInput' | 'bodyWeightInput' | 'infusionDurationInput' | 'bioavailabilityInput' | 'drafts'
>;

/**
 * Pure selector deriving the single authoritative ConcentrationTimeProfile from WorkbenchState.
 * Each fact (dose text, body weight text, observation drafts, metadata) lives in exactly one place.
 */
export function selectActiveProfile(state: ActiveProfileInputs): ConcentrationTimeProfile {
  const primaryAmount = parseOptionalFiniteNumber(state.doseInput);
  const parsedInfusionDuration = parseOptionalPositiveNumber(state.infusionDurationInput);
  const parsedBioavailability = parseOptionalBioavailability(state.bioavailabilityInput);
  const [firstDose, ...restDoses] = state.meta.dosingEvents;
  const primaryDoseEvent: DosingEvent = {
    id: firstDose?.id ?? 'dose-1',
    time: firstDose?.time ?? 0,
    amount: primaryAmount,
    ...(firstDose?.route !== undefined ? { route: firstDose.route } : {}),
    ...(parsedInfusionDuration !== null ? { infusionDuration: parsedInfusionDuration } : {}),
    ...(parsedBioavailability !== null ? { bioavailability: parsedBioavailability } : {}),
  };

  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    id: state.meta.id,
    subjectId: state.meta.subjectId,
    ...(state.meta.label !== undefined ? { label: state.meta.label } : {}),
    units: state.meta.units,
    blqPolicy: state.meta.blqPolicy,
    trapezoidalRule: state.meta.trapezoidalRule,
    weightingScheme: state.meta.weightingScheme,
    lagTimeMode: state.meta.lagTimeMode,
    dosingEvents: [primaryDoseEvent, ...restDoses],
    bodyWeightKg: parseOptionalFiniteNumber(state.bodyWeightInput),
    ...(state.meta.molecularWeightGPerMol !== undefined
      ? { molecularWeightGPerMol: state.meta.molecularWeightGPerMol }
      : {}),
    observations: draftsToObservations(state.drafts),
    covariates: state.meta.covariates,
  };
}

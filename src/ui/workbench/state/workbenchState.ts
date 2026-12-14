import {
  type AdministrationRoute,
  type BlqPolicy,
  type Covariates,
  type DosingMode,
  type LagTimeMode,
  type PresetId,
  type ProfileUnits,
  type StructuralModelId,
  type TabularColumnMapping,
  type TerminalPhaseSelectionSnapshot,
  type TrapezoidalRule,
  type WeightingScheme,
} from '../../../pk';
import { type WorkspaceSnapshot } from '../../../export/workspaceSnapshot';
import { type ClinicalDosingAction, type ClinicalDosingState } from './clinicalDosingReducer';
import { type DosingEventDraft, type QuickRepeatDraft } from './dosingDrafts';
import { type DosingWorkbenchAction } from './dosingReducer';
import { type ObservationDraft } from './observationDrafts';
import { type ActiveTabularImport } from '../inputDose/TabularImportPanel';
import { type WorkbenchStageId } from '../WorkbenchShell';

export {
  createInitialWorkbenchState,
  createWorkbenchStateFromSnapshot,
  hydrateInputsFromProfile,
  profileToMeta,
  selectActiveProfile,
  selectHasWorkspaceData,
  type ActiveProfileInputs,
} from './workbenchSelectors';

export interface ProfileMetaState {
  readonly id: string;
  readonly subjectId: string;
  readonly label?: string;
  readonly units: ProfileUnits;
  readonly blqPolicy: BlqPolicy;
  readonly trapezoidalRule: TrapezoidalRule;
  readonly weightingScheme: WeightingScheme;
  readonly lagTimeMode: LagTimeMode;
  readonly dosingMode: DosingMode;
  readonly sharedRoute?: AdministrationRoute;
  readonly primaryDoseTime: number;
  readonly molecularWeightGPerMol?: number | null;
  readonly covariates: Covariates;
}

export type ObservationInputMode = 'manual' | 'file' | 'paste' | 'presets';

export interface SnapshotFeedback {
  readonly kind: 'info' | 'error';
  readonly message: string;
}

export const DEFAULT_NCA_UI_STATE = {
  selectedNcaIntervalIndex: null as number | null,
  confirmNcaSteadyState: false,
} as const;

export interface WorkbenchState {
  readonly showLanding: boolean;
  readonly activeStage: WorkbenchStageId;
  readonly observationInputMode: ObservationInputMode;
  readonly meta: ProfileMetaState;
  readonly doseInput: string;
  readonly steadyStateIntervalInput: string;
  readonly dosingDrafts: readonly DosingEventDraft[];
  readonly quickRepeat: QuickRepeatDraft;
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
  readonly selectedNcaIntervalIndex: number | null;
  readonly confirmNcaSteadyState: boolean;
  readonly clinicalDosing: ClinicalDosingState;
  readonly printReportOpen: boolean;
  readonly snapshotFeedback: SnapshotFeedback | null;
}

export type WorkbenchAction =
  | DosingWorkbenchAction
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
  | { readonly type: 'SET_NCA_INTERVAL_INDEX'; readonly intervalIndex: number | null }
  | { readonly type: 'TOGGLE_NCA_STEADY_STATE_CONFIRMATION' }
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
  SET_NCA_INTERVAL_INDEX: false,
  TOGGLE_NCA_STEADY_STATE_CONFIRMATION: false,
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
  SET_DOSING_MODE: true,
  SET_STEADY_STATE_INTERVAL_INPUT: true,
  UPDATE_QUICK_REPEAT_DRAFT: false,
  APPLY_QUICK_REPEAT_SCHEDULE: true,
  UPDATE_DOSING_DRAFT: true,
  ADD_DOSING_EVENT: true,
  DELETE_DOSING_EVENT: true,
  SORT_DOSING_EVENTS: false,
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

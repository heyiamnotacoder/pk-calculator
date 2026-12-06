import {
  createBlankProfile,
  DEFAULT_BLQ_POLICY,
  DEFAULT_TRAPEZOIDAL_RULE,
  DEFAULT_WEIGHTING_SCHEME,
  PROFILE_SCHEMA_VERSION,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type Covariates,
  type DosingEvent,
  type PresetId,
  type ProfileUnits,
  type StructuralModelId,
  type TabularColumnMapping,
  type TerminalPhaseSelectionSnapshot,
  type TrapezoidalRule,
  type WeightingScheme,
} from '../../pk';
import { type ActiveTabularImport } from './TabularImportPanel';
import { type WorkbenchStageId } from './WorkbenchShell';
import {
  createStarterDrafts,
  draftsToObservations,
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
  readonly dosingEvents: readonly DosingEvent[];
  readonly molecularWeightGPerMol?: number | null;
  readonly covariates: Covariates;
}

export interface WorkbenchState {
  readonly activeStage: WorkbenchStageId;
  readonly meta: ProfileMetaState;
  readonly doseInput: string;
  readonly bodyWeightInput: string;
  readonly drafts: readonly ObservationDraft[];
  readonly activePresetId: PresetId | null;
  readonly activeImport: ActiveTabularImport | null;
  readonly selectedModelOverride: StructuralModelId | null;
  readonly showFeatheringOverlay: boolean;
}

export type WorkbenchAction =
  | { readonly type: 'SELECT_STAGE'; readonly stage: WorkbenchStageId }
  | { readonly type: 'IMPORT_RAW_TEXT'; readonly rawText: string; readonly sourceName?: string }
  | { readonly type: 'UPDATE_IMPORT_MAPPING'; readonly patch: Partial<TabularColumnMapping> }
  | { readonly type: 'SELECT_IMPORT_SUBJECT_ID'; readonly subjectId: string }
  | { readonly type: 'DISMISS_IMPORT' }
  | { readonly type: 'SELECT_PRESET'; readonly presetId: PresetId }
  | { readonly type: 'SET_BLQ_POLICY'; readonly blqPolicy: BlqPolicy }
  | { readonly type: 'SET_TRAPEZOIDAL_RULE'; readonly trapezoidalRule: TrapezoidalRule }
  | { readonly type: 'SET_WEIGHTING_SCHEME'; readonly weightingScheme: WeightingScheme }
  | { readonly type: 'SET_MODEL_OVERRIDE'; readonly modelId: StructuralModelId | null }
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
  | { readonly type: 'RESET_PROFILE' };

export function parseOptionalFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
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
    dosingEvents: profile.dosingEvents,
    ...(profile.molecularWeightGPerMol !== undefined
      ? { molecularWeightGPerMol: profile.molecularWeightGPerMol }
      : {}),
    covariates: profile.covariates,
  };
}

export function createInitialWorkbenchState(
  persisted: ConcentrationTimeProfile | null,
): WorkbenchState {
  if (persisted) {
    const primaryAmount = persisted.dosingEvents[0]?.amount ?? null;
    return {
      activeStage: 'input-dose',
      meta: profileToMeta(persisted),
      doseInput: primaryAmount !== null ? String(primaryAmount) : '',
      bodyWeightInput: persisted.bodyWeightKg !== null ? String(persisted.bodyWeightKg) : '',
      drafts: observationsToDrafts(persisted.observations),
      activePresetId: null,
      activeImport: null,
      selectedModelOverride: null,
      showFeatheringOverlay: false,
    };
  }

  return {
    activeStage: 'input-dose',
    meta: profileToMeta(createBlankProfile()),
    doseInput: '',
    bodyWeightInput: '',
    drafts: createStarterDrafts(1),
    activePresetId: null,
    activeImport: null,
    selectedModelOverride: null,
    showFeatheringOverlay: false,
  };
}

/**
 * Pure selector deriving the single authoritative ConcentrationTimeProfile from WorkbenchState.
 * Each fact (dose text, body weight text, observation drafts, metadata) lives in exactly one place.
 */
export function selectActiveProfile(state: WorkbenchState): ConcentrationTimeProfile {
  const primaryAmount = parseOptionalFiniteNumber(state.doseInput);
  const [firstDose, ...restDoses] = state.meta.dosingEvents;
  const primaryDoseEvent: DosingEvent = firstDose
    ? { ...firstDose, amount: primaryAmount }
    : { id: 'dose-1', time: 0, amount: primaryAmount };

  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    id: state.meta.id,
    subjectId: state.meta.subjectId,
    ...(state.meta.label !== undefined ? { label: state.meta.label } : {}),
    units: state.meta.units,
    blqPolicy: state.meta.blqPolicy,
    trapezoidalRule: state.meta.trapezoidalRule,
    weightingScheme: state.meta.weightingScheme,
    dosingEvents: [primaryDoseEvent, ...restDoses],
    bodyWeightKg: parseOptionalFiniteNumber(state.bodyWeightInput),
    ...(state.meta.molecularWeightGPerMol !== undefined
      ? { molecularWeightGPerMol: state.meta.molecularWeightGPerMol }
      : {}),
    observations: draftsToObservations(state.drafts),
    covariates: state.meta.covariates,
  };
}

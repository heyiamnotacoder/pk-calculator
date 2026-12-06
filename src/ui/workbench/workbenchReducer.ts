import {
  buildProfileFromTable,
  computeNextTerminalOverride,
  createBlankProfile,
  DEFAULT_BLQ_POLICY,
  DEFAULT_TRAPEZOIDAL_RULE,
  loadPresetProfile,
  parseDelimitedTable,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type Covariates,
  type DosingEvent,
  type PresetId,
  type ProfileUnits,
  type TabularColumnMapping,
  type TrapezoidalRule,
} from '../../pk';
import { type ActiveTabularImport } from './TabularImportPanel';
import { type WorkbenchStageId } from './WorkbenchShell';
import {
  createEmptyDraft,
  createStarterDrafts,
  draftsToObservations,
  getNextObservationId,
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
      readonly currentSelectedIds: readonly string[];
      readonly autoSelectedIds: readonly string[];
    }
  | { readonly type: 'RESET_TERMINAL_PHASE' }
  | { readonly type: 'REINCLUDE_ALL_EXCLUDED' }
  | { readonly type: 'RESET_PROFILE' };

function parseOptionalFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function profileToMeta(profile: ConcentrationTimeProfile): ProfileMetaState {
  return {
    id: profile.id,
    subjectId: profile.subjectId,
    ...(profile.label !== undefined ? { label: profile.label } : {}),
    units: { ...profile.units },
    blqPolicy: profile.blqPolicy ?? DEFAULT_BLQ_POLICY,
    trapezoidalRule: profile.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE,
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
    schemaVersion: 1,
    id: state.meta.id,
    subjectId: state.meta.subjectId,
    ...(state.meta.label !== undefined ? { label: state.meta.label } : {}),
    units: state.meta.units,
    blqPolicy: state.meta.blqPolicy,
    trapezoidalRule: state.meta.trapezoidalRule,
    dosingEvents: [primaryDoseEvent, ...restDoses],
    bodyWeightKg: parseOptionalFiniteNumber(state.bodyWeightInput),
    ...(state.meta.molecularWeightGPerMol !== undefined
      ? { molecularWeightGPerMol: state.meta.molecularWeightGPerMol }
      : {}),
    observations: draftsToObservations(state.drafts),
    covariates: state.meta.covariates,
  };
}

function applyTabularBuild(
  state: WorkbenchState,
  table: ActiveTabularImport['table'],
  mapping: TabularColumnMapping,
  selectedSubjectId: string | null,
): WorkbenchState {
  // Never carry prior profile's dose or subjectId across an import, subject switch, or unmapping
  const built = buildProfileFromTable(table, {
    mapping,
    selectedSubjectId,
    fallbackUnits: state.meta.units,
    fallbackSubjectId: 'SUBJ-01',
    fallbackDose: null,
    blqPolicy: state.meta.blqPolicy,
    trapezoidalRule: state.meta.trapezoidalRule,
  });

  const primaryAmount = built.profile.dosingEvents[0]?.amount ?? null;
  return {
    ...state,
    meta: profileToMeta(built.profile),
    doseInput: primaryAmount !== null ? String(primaryAmount) : '',
    bodyWeightInput:
      built.profile.bodyWeightKg !== null ? String(built.profile.bodyWeightKg) : '',
    drafts: observationsToDrafts(built.profile.observations),
    activePresetId: null,
    activeImport: {
      table: built.table,
      mapping,
      availableSubjects: built.availableSubjects,
      selectedSubjectId: built.selectedSubjectId,
      importedRowCount: built.importedRowCount,
      skippedRowCount: built.skippedRowCount,
      warnings: built.warnings,
    },
  };
}

export function workbenchReducer(
  state: WorkbenchState,
  action: WorkbenchAction,
): WorkbenchState {
  switch (action.type) {
    case 'SELECT_STAGE':
      return { ...state, activeStage: action.stage };

    case 'IMPORT_RAW_TEXT': {
      const parsed = parseDelimitedTable(action.rawText, action.sourceName);
      return applyTabularBuild(state, parsed, parsed.suggestedMapping, null);
    }

    case 'UPDATE_IMPORT_MAPPING': {
      if (!state.activeImport) {
        return state;
      }
      const nextMapping: TabularColumnMapping = { ...state.activeImport.mapping, ...action.patch };
      return applyTabularBuild(
        state,
        state.activeImport.table,
        nextMapping,
        state.activeImport.selectedSubjectId,
      );
    }

    case 'SELECT_IMPORT_SUBJECT_ID': {
      if (!state.activeImport) {
        return state;
      }
      return applyTabularBuild(
        state,
        state.activeImport.table,
        state.activeImport.mapping,
        action.subjectId,
      );
    }

    case 'DISMISS_IMPORT':
      return { ...state, activeImport: null };

    case 'SELECT_PRESET': {
      const presetProfile = loadPresetProfile(action.presetId);
      const primaryAmount = presetProfile.dosingEvents[0]?.amount ?? null;
      return {
        ...state,
        meta: {
          ...profileToMeta(presetProfile),
          trapezoidalRule: state.meta.trapezoidalRule,
        },
        doseInput: primaryAmount !== null ? String(primaryAmount) : '',
        bodyWeightInput:
          presetProfile.bodyWeightKg !== null ? String(presetProfile.bodyWeightKg) : '',
        drafts: observationsToDrafts(presetProfile.observations),
        activePresetId: action.presetId,
        activeImport: null,
      };
    }

    case 'SET_BLQ_POLICY':
      return {
        ...state,
        meta: { ...state.meta, blqPolicy: action.blqPolicy },
      };

    case 'SET_TRAPEZOIDAL_RULE':
      return {
        ...state,
        meta: { ...state.meta, trapezoidalRule: action.trapezoidalRule },
      };

    case 'SET_SUBJECT_ID':
      return {
        ...state,
        activePresetId: null,
        meta: { ...state.meta, subjectId: action.subjectId },
      };

    case 'SET_DOSE_INPUT':
      return {
        ...state,
        activePresetId: null,
        doseInput: action.raw,
      };

    case 'SET_BODY_WEIGHT_INPUT':
      return {
        ...state,
        activePresetId: null,
        bodyWeightInput: action.raw,
      };

    case 'UPDATE_UNITS':
      return {
        ...state,
        activePresetId: null,
        meta: {
          ...state.meta,
          units: { ...state.meta.units, ...action.patch },
        },
      };

    case 'UPDATE_DRAFT':
      return {
        ...state,
        activePresetId: null,
        drafts: state.drafts.map((draft) =>
          draft.id === action.id ? { ...draft, ...action.patch } : draft,
        ),
      };

    case 'ADD_OBSERVATION': {
      const newDraft = createEmptyDraft(getNextObservationId(state.drafts));
      const nextDrafts = [...state.drafts];
      if (action.afterId === undefined) {
        nextDrafts.push(newDraft);
      } else {
        const idx = nextDrafts.findIndex((draft) => draft.id === action.afterId);
        if (idx === -1) {
          nextDrafts.push(newDraft);
        } else {
          nextDrafts.splice(idx + 1, 0, newDraft);
        }
      }
      return {
        ...state,
        activePresetId: null,
        drafts: nextDrafts,
      };
    }

    case 'DELETE_OBSERVATION': {
      const remaining = state.drafts.filter((draft) => draft.id !== action.id);
      return {
        ...state,
        activePresetId: null,
        drafts: remaining.length > 0 ? remaining : [createEmptyDraft('obs-1')],
      };
    }

    case 'SORT_OBSERVATIONS': {
      const sorted = [...state.drafts].sort((a, b) => {
        const aNum = parseOptionalFiniteNumber(a.timeInput);
        const bNum = parseOptionalFiniteNumber(b.timeInput);
        if (aNum === null && bNum === null) return 0;
        if (aNum === null) return 1;
        if (bNum === null) return -1;
        return aNum - bNum;
      });
      return { ...state, drafts: sorted };
    }

    case 'TOGGLE_OBSERVATION_EXCLUSION':
      return {
        ...state,
        drafts: state.drafts.map((draft) =>
          draft.id === action.id ? { ...draft, excluded: !draft.excluded } : draft,
        ),
      };

    case 'TOGGLE_OBSERVATION_TERMINAL_PHASE': {
      const nextOverride = computeNextTerminalOverride(
        action.id,
        action.currentSelectedIds,
        action.autoSelectedIds,
      );
      return {
        ...state,
        drafts: state.drafts.map((draft) =>
          draft.id === action.id ? { ...draft, terminalOverride: nextOverride } : draft,
        ),
      };
    }

    case 'RESET_TERMINAL_PHASE':
      return {
        ...state,
        drafts: state.drafts.map((draft) =>
          draft.terminalOverride === null ? draft : { ...draft, terminalOverride: null },
        ),
      };

    case 'REINCLUDE_ALL_EXCLUDED':
      return {
        ...state,
        drafts: state.drafts.map((draft) =>
          draft.excluded ? { ...draft, excluded: false } : draft,
        ),
      };

    case 'RESET_PROFILE':
      return createInitialWorkbenchState(null);
  }
}

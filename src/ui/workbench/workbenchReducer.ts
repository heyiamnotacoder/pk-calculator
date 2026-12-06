import {
  buildProfileFromTable,
  computeNextTerminalOverride,
  loadPresetProfile,
  parseDelimitedTable,
  type TabularColumnMapping,
} from '../../pk';
import { type ActiveTabularImport } from './TabularImportPanel';
import { clinicalDosingReducer } from './clinicalDosingReducer';
import {
  createEmptyDraft,
  getNextObservationId,
  observationsToDrafts,
} from './observationDrafts';
import {
  createInitialWorkbenchState,
  parseOptionalFiniteNumber,
  parseOptionalPositiveNumber,
  profileToMeta,
  selectActiveProfile,
  type ProfileMetaState,
  type WorkbenchAction,
  type WorkbenchState,
} from './workbenchState';

export {
  createInitialWorkbenchState,
  selectActiveProfile,
  type ProfileMetaState,
  type WorkbenchAction,
  type WorkbenchState,
};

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
    weightingScheme: state.meta.weightingScheme,
  });

  const primaryAmount = built.profile.dosingEvents[0]?.amount ?? null;
  return {
    ...state,
    meta: profileToMeta(built.profile),
    doseInput: primaryAmount !== null ? String(primaryAmount) : '',
    bodyWeightInput:
      built.profile.bodyWeightKg !== null ? String(built.profile.bodyWeightKg) : '',
    infusionDurationInput: '',
    bioavailabilityInput: '',
    flipFlopMode: false,
    drafts: observationsToDrafts(built.profile.observations),
    selectedModelOverride: null,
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

/**
 * Exhaustive compile-time map governing preset mode: editing any profile field or importing
 * tabular data clears activePresetId; navigation and analysis-policy toggles preserve it.
 */
const CLEARS_ACTIVE_PRESET: Readonly<Record<WorkbenchAction['type'], boolean>> = {
  SELECT_STAGE: false,
  IMPORT_RAW_TEXT: true,
  UPDATE_IMPORT_MAPPING: true,
  SELECT_IMPORT_SUBJECT_ID: true,
  DISMISS_IMPORT: false,
  SELECT_PRESET: false,
  SET_BLQ_POLICY: false,
  SET_TRAPEZOIDAL_RULE: false,
  SET_WEIGHTING_SCHEME: false,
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
  RESET_PROFILE: true,
};

function applyWorkbenchTransition(
  state: WorkbenchState,
  action: WorkbenchAction,
): WorkbenchState {
  switch (action.type) {
    case 'SELECT_STAGE':
      return { ...state, activeStage: action.stage };

    case 'IMPORT_RAW_TEXT': {
      const parsed = parseDelimitedTable(action.rawText, action.sourceName);
      return applyTabularBuild(
        { ...state, clinicalDosing: { ...state.clinicalDosing, sourcePreference: null } },
        parsed,
        parsed.suggestedMapping,
        null,
      );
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
          weightingScheme: state.meta.weightingScheme,
        },
        doseInput: primaryAmount !== null ? String(primaryAmount) : '',
        bodyWeightInput:
          presetProfile.bodyWeightKg !== null ? String(presetProfile.bodyWeightKg) : '',
        infusionDurationInput: '',
        bioavailabilityInput: '',
        flipFlopMode: false,
        drafts: observationsToDrafts(presetProfile.observations),
        activePresetId: action.presetId,
        activeImport: null,
        selectedModelOverride: null,
        clinicalDosing: { ...state.clinicalDosing, sourcePreference: null },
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

    case 'SET_WEIGHTING_SCHEME':
      return {
        ...state,
        meta: { ...state.meta, weightingScheme: action.weightingScheme },
      };

    case 'SET_MODEL_OVERRIDE':
      return {
        ...state,
        selectedModelOverride: action.modelId,
      };

    case 'SET_ROUTE_OVERRIDE': {
      const [firstDose, ...restDoses] = state.meta.dosingEvents;
      const baseDose = firstDose ?? { id: 'dose-1', time: 0, amount: null };
      const { route: _prevRoute, ...doseWithoutRoute } = baseDose;
      void _prevRoute;
      const nextPrimary =
        action.route !== null ? { ...doseWithoutRoute, route: action.route } : doseWithoutRoute;
      return {
        ...state,
        meta: {
          ...state.meta,
          dosingEvents: [nextPrimary, ...restDoses],
        },
        infusionDurationInput: action.route === 'iv-infusion' ? state.infusionDurationInput : '',
        bioavailabilityInput: action.route === 'extravascular' ? state.bioavailabilityInput : '',
        flipFlopMode: action.route === 'extravascular' ? state.flipFlopMode : false,
        selectedModelOverride: null,
      };
    }

    case 'SET_INFUSION_DURATION_INPUT': {
      const [firstDose, ...restDoses] = state.meta.dosingEvents;
      const baseDose = firstDose ?? { id: 'dose-1', time: 0, amount: null };
      const shouldConfirmInfusionRoute =
        baseDose.route === undefined && parseOptionalPositiveNumber(action.raw) !== null;
      return {
        ...state,
        infusionDurationInput: action.raw,
        ...(shouldConfirmInfusionRoute
          ? {
              meta: {
                ...state.meta,
                dosingEvents: [{ ...baseDose, route: 'iv-infusion' as const }, ...restDoses],
              },
            }
          : {}),
      };
    }

    case 'RESET_INFUSION_DURATION':
      return {
        ...state,
        infusionDurationInput: '',
      };

    case 'SET_BIOAVAILABILITY_INPUT':
      return {
        ...state,
        bioavailabilityInput: action.raw,
      };

    case 'RESET_BIOAVAILABILITY':
      return {
        ...state,
        bioavailabilityInput: '',
      };

    case 'TOGGLE_FLIP_FLOP_MODE':
      return {
        ...state,
        flipFlopMode: !state.flipFlopMode,
      };

    case 'TOGGLE_FEATHERING_OVERLAY':
      return {
        ...state,
        showFeatheringOverlay: !state.showFeatheringOverlay,
      };

    case 'SET_SUBJECT_ID':
      return {
        ...state,
        meta: { ...state.meta, subjectId: action.subjectId },
      };

    case 'SET_DOSE_INPUT':
      return {
        ...state,
        doseInput: action.raw,
      };

    case 'SET_BODY_WEIGHT_INPUT':
      return {
        ...state,
        bodyWeightInput: action.raw,
      };

    case 'UPDATE_UNITS':
      return {
        ...state,
        meta: {
          ...state.meta,
          units: { ...state.meta.units, ...action.patch },
        },
      };

    case 'UPDATE_DRAFT':
      return {
        ...state,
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
      return { ...state, drafts: nextDrafts };
    }

    case 'DELETE_OBSERVATION': {
      const remaining = state.drafts.filter((draft) => draft.id !== action.id);
      return {
        ...state,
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
      const nextOverride = computeNextTerminalOverride(action.id, action.selection);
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

    case 'CLINICAL_DOSING':
      return {
        ...state,
        clinicalDosing: clinicalDosingReducer(state.clinicalDosing, action.action),
      };

    case 'RESET_PROFILE':
      return createInitialWorkbenchState(null);
  }
}

export function workbenchReducer(
  state: WorkbenchState,
  action: WorkbenchAction,
): WorkbenchState {
  const next = applyWorkbenchTransition(state, action);
  if (next === state) {
    return state;
  }
  if (CLEARS_ACTIVE_PRESET[action.type] && next.activePresetId !== null) {
    return { ...next, activePresetId: null };
  }
  return next;
}

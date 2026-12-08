import {
  computeNextTerminalOverride,
  DEFAULT_LAG_TIME_MODE,
  loadPresetProfile,
  parseDelimitedTable,
  type TabularColumnMapping,
} from '../../pk';
import { clinicalDosingReducer } from './clinicalDosingReducer';
import { applyDosingWorkbenchAction } from './dosingReducer';
import { createEmptyDraft, getNextObservationId } from './observationDrafts';
import { applyTabularBuild } from './tabularImportTransition';
import {
  CLEARS_ACTIVE_PRESET,
  createInitialWorkbenchState,
  createWorkbenchStateFromSnapshot,
  hydrateInputsFromProfile,
  parseOptionalFiniteNumber,
  parseOptionalPositiveNumber,
  selectActiveProfile,
  selectHasWorkspaceData,
  type ObservationInputMode,
  type ProfileMetaState,
  type WorkbenchAction,
  type WorkbenchState,
} from './workbenchState';

export {
  createInitialWorkbenchState,
  selectActiveProfile,
  selectHasWorkspaceData,
  type ObservationInputMode,
  type ProfileMetaState,
  type WorkbenchAction,
  type WorkbenchState,
};

function applyWorkbenchTransition(
  state: WorkbenchState,
  action: WorkbenchAction,
): WorkbenchState {
  switch (action.type) {
    case 'OPEN_LANDING':
      return { ...state, showLanding: true, printReportOpen: false };

    case 'SELECT_STAGE':
      return { ...state, showLanding: false, activeStage: action.stage, printReportOpen: false };

    case 'SET_OBSERVATION_INPUT_MODE':
      return { ...state, observationInputMode: action.mode };

    case 'IMPORT_RAW_TEXT': {
      const parsed = parseDelimitedTable(action.rawText, action.sourceName);
      return applyTabularBuild(
        {
          ...state,
          showLanding: false,
          presetFillRevision: 0,
          clinicalDosing: {
            ...state.clinicalDosing,
            sourcePreference: null,
            mmSourcePreference: null,
          },
        },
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
      const hydrated = hydrateInputsFromProfile(presetProfile);
      return {
        ...state,
        showLanding: false,
        ...hydrated,
        meta: {
          ...hydrated.meta,
          trapezoidalRule: state.meta.trapezoidalRule,
          weightingScheme: state.meta.weightingScheme,
        },
        infusionDurationInput: '',
        bioavailabilityInput: '',
        flipFlopMode: false,
        activePresetId: action.presetId,
        presetFillRevision: state.presetFillRevision + 1,
        activeImport: null,
        selectedModelOverride: null,
        selectedNcaIntervalIndex: null,
        confirmNcaSteadyState: false,
        clinicalDosing: {
          ...state.clinicalDosing,
          sourcePreference: null,
          mmSourcePreference: null,
        },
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

    case 'SET_NCA_INTERVAL_INDEX':
      return {
        ...state,
        selectedNcaIntervalIndex: action.intervalIndex,
        confirmNcaSteadyState: false,
      };

    case 'TOGGLE_NCA_STEADY_STATE_CONFIRMATION':
      return {
        ...state,
        confirmNcaSteadyState: !state.confirmNcaSteadyState,
      };

    case 'SET_WEIGHTING_SCHEME':
      return {
        ...state,
        meta: { ...state.meta, weightingScheme: action.weightingScheme },
      };

    case 'SET_LAG_TIME_MODE':
      return {
        ...state,
        meta: { ...state.meta, lagTimeMode: action.lagTimeMode },
        selectedModelOverride: null,
      };

    case 'SET_MODEL_OVERRIDE':
      return {
        ...state,
        selectedModelOverride: action.modelId,
      };

    case 'SET_ROUTE_OVERRIDE': {
      const { sharedRoute: _prevRoute, ...metaWithoutRoute } = state.meta;
      void _prevRoute;
      return {
        ...state,
        meta: {
          ...metaWithoutRoute,
          ...(action.route !== null ? { sharedRoute: action.route } : {}),
          lagTimeMode:
            action.route === 'extravascular' || action.route === null
              ? state.meta.lagTimeMode
              : DEFAULT_LAG_TIME_MODE,
        },
        infusionDurationInput: action.route === 'iv-infusion' ? state.infusionDurationInput : '',
        bioavailabilityInput: action.route === 'extravascular' ? state.bioavailabilityInput : '',
        flipFlopMode: action.route === 'extravascular' ? state.flipFlopMode : false,
        selectedModelOverride: null,
      };
    }

    case 'SET_INFUSION_DURATION_INPUT': {
      const shouldConfirmInfusionRoute =
        state.meta.sharedRoute === undefined && parseOptionalPositiveNumber(action.raw) !== null;
      return {
        ...state,
        infusionDurationInput: action.raw,
        ...(shouldConfirmInfusionRoute
          ? {
              meta: {
                ...state.meta,
                sharedRoute: 'iv-infusion' as const,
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

    case 'SET_DOSING_MODE':
    case 'SET_STEADY_STATE_INTERVAL_INPUT':
    case 'UPDATE_QUICK_REPEAT_DRAFT':
    case 'APPLY_QUICK_REPEAT_SCHEDULE':
    case 'UPDATE_DOSING_DRAFT':
    case 'ADD_DOSING_EVENT':
    case 'DELETE_DOSING_EVENT':
    case 'SORT_DOSING_EVENTS':
      return applyDosingWorkbenchAction(state, action);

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

    case 'RESTORE_SNAPSHOT':
      return createWorkbenchStateFromSnapshot(action.snapshot);

    case 'SET_PRINT_REPORT_OPEN':
      return {
        ...state,
        printReportOpen: action.open,
      };

    case 'TOGGLE_PRINT_REPORT':
      return {
        ...state,
        printReportOpen: !state.printReportOpen,
      };

    case 'SET_SNAPSHOT_FEEDBACK':
      return {
        ...state,
        snapshotFeedback: action.feedback,
      };

    case 'RESET_PROFILE':
      return createInitialWorkbenchState(null, { showLanding: false });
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

import { generateQuickRepeatDosingEvents, type DosingMode } from '../../pk';
import {
  createEmptyDosingDraft,
  createStarterDosingDrafts,
  dosingEventsToDrafts,
  getNextDosingEventId,
  parseQuickRepeatDraft,
  type DosingEventDraft,
  type QuickRepeatDraft,
} from './dosingDrafts';
import {
  parseOptionalBioavailability,
  parseOptionalFiniteNumber,
  type WorkbenchState,
} from './workbenchState';

export type DosingWorkbenchAction =
  | { readonly type: 'SET_DOSING_MODE'; readonly mode: DosingMode }
  | { readonly type: 'SET_STEADY_STATE_INTERVAL_INPUT'; readonly raw: string }
  | { readonly type: 'UPDATE_QUICK_REPEAT_DRAFT'; readonly patch: Partial<QuickRepeatDraft> }
  | { readonly type: 'APPLY_QUICK_REPEAT_SCHEDULE' }
  | {
      readonly type: 'UPDATE_DOSING_DRAFT';
      readonly id: string;
      readonly patch: Partial<
        Pick<DosingEventDraft, 'timeInput' | 'amountInput' | 'infusionDurationInput'>
      >;
    }
  | { readonly type: 'ADD_DOSING_EVENT'; readonly afterId?: string }
  | { readonly type: 'DELETE_DOSING_EVENT'; readonly id: string }
  | { readonly type: 'SORT_DOSING_EVENTS' };

export function applyDosingWorkbenchAction(
  state: WorkbenchState,
  action: DosingWorkbenchAction,
): WorkbenchState {
  switch (action.type) {
    case 'SET_DOSING_MODE': {
      if (action.mode === state.meta.dosingMode) {
        return state;
      }

      if (action.mode === 'dosing-history') {
        const nextDrafts =
          state.dosingDrafts.length >= 2
            ? state.dosingDrafts.map((draft, idx) =>
                idx === 0 && draft.amountInput.trim() === '' && state.doseInput.trim() !== ''
                  ? { ...draft, amountInput: state.doseInput }
                  : draft,
              )
            : createStarterDosingDrafts(state.doseInput, state.steadyStateIntervalInput);

        const nextQuickRepeat: QuickRepeatDraft = {
          ...state.quickRepeat,
          maintenanceDoseInput:
            state.quickRepeat.maintenanceDoseInput.trim() === '' && state.doseInput.trim() !== ''
              ? state.doseInput
              : state.quickRepeat.maintenanceDoseInput,
          intervalInput:
            state.quickRepeat.intervalInput.trim() === '' &&
            state.steadyStateIntervalInput.trim() !== ''
              ? state.steadyStateIntervalInput
              : state.quickRepeat.intervalInput,
        };

        return {
          ...state,
          meta: { ...state.meta, dosingMode: 'dosing-history' },
          dosingDrafts: nextDrafts,
          quickRepeat: nextQuickRepeat,
          selectedModelOverride: null,
          selectedNcaIntervalIndex: null,
          confirmNcaSteadyState: false,
        };
      }

      // Transitioning from dosing-history to single or steady-state-interval: sync first dose amount if present
      const firstHistoryAmount =
        state.meta.dosingMode === 'dosing-history'
          ? (state.dosingDrafts[0]?.amountInput ?? '')
          : '';
      const nextDoseInput =
        firstHistoryAmount.trim() !== '' ? firstHistoryAmount : state.doseInput;

      return {
        ...state,
        meta: { ...state.meta, dosingMode: action.mode },
        doseInput: nextDoseInput,
        selectedModelOverride: null,
        selectedNcaIntervalIndex: null,
        confirmNcaSteadyState: false,
      };
    }

    case 'SET_STEADY_STATE_INTERVAL_INPUT':
      return {
        ...state,
        steadyStateIntervalInput: action.raw,
      };

    case 'UPDATE_QUICK_REPEAT_DRAFT':
      return {
        ...state,
        quickRepeat: { ...state.quickRepeat, ...action.patch },
      };

    case 'APPLY_QUICK_REPEAT_SCHEDULE': {
      const spec = parseQuickRepeatDraft(state.quickRepeat, {
        ...(state.meta.sharedRoute !== undefined ? { route: state.meta.sharedRoute } : {}),
        bioavailability: parseOptionalBioavailability(state.bioavailabilityInput),
      });
      if (!spec) {
        return state;
      }
      const events = generateQuickRepeatDosingEvents(spec);
      const nextDrafts = dosingEventsToDrafts(events);
      return {
        ...state,
        meta: { ...state.meta, dosingMode: 'dosing-history' },
        dosingDrafts: nextDrafts,
        selectedModelOverride: null,
        selectedNcaIntervalIndex: null,
        confirmNcaSteadyState: false,
      };
    }

    case 'UPDATE_DOSING_DRAFT':
      return {
        ...state,
        dosingDrafts: state.dosingDrafts.map((draft) =>
          draft.id === action.id ? { ...draft, ...action.patch } : draft,
        ),
      };

    case 'ADD_DOSING_EVENT': {
      const nextId = getNextDosingEventId(state.dosingDrafts);
      const lastDraft = state.dosingDrafts[state.dosingDrafts.length - 1];
      const newDraft = createEmptyDosingDraft(
        nextId,
        '',
        lastDraft?.amountInput ?? '',
        lastDraft?.infusionDurationInput ?? '',
      );
      const nextDrafts = [...state.dosingDrafts];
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
      return { ...state, dosingDrafts: nextDrafts };
    }

    case 'DELETE_DOSING_EVENT': {
      const remaining = state.dosingDrafts.filter((draft) => draft.id !== action.id);
      return {
        ...state,
        dosingDrafts: remaining.length > 0 ? remaining : [createEmptyDosingDraft('dose-1', '0', '')],
        selectedNcaIntervalIndex: null,
        confirmNcaSteadyState: false,
      };
    }

    case 'SORT_DOSING_EVENTS': {
      const sorted = [...state.dosingDrafts].sort((a, b) => {
        const aNum = parseOptionalFiniteNumber(a.timeInput);
        const bNum = parseOptionalFiniteNumber(b.timeInput);
        if (aNum === null && bNum === null) return 0;
        if (aNum === null) return 1;
        if (bNum === null) return -1;
        return aNum - bNum;
      });
      return { ...state, dosingDrafts: sorted };
    }
  }
}

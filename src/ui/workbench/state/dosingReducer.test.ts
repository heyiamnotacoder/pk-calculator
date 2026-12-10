import { describe, expect, it } from 'vitest';
import {
  createWorkspaceSnapshot,
  parseWorkspaceSnapshot,
  serializeWorkspaceSnapshot,
} from '../../../export/workspaceSnapshot';
import {
  createInitialWorkbenchState,
  selectActiveProfile,
  selectHasWorkspaceData,
  workbenchReducer,
} from './workbenchReducer';

describe('Multi-Dose Workbench Reducer Actions (Seam 1)', () => {
  it('defaults to Single Dose mode with empty workspace status', () => {
    const state = createInitialWorkbenchState(null);
    expect(selectActiveProfile(state).dosingMode).toBe('single');
    expect(selectHasWorkspaceData(state)).toBe(false);
  });

  it('switches into Steady-State Interval mode and derives steadyStateInterval from input', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_DOSE_INPUT', raw: '500' });
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'steady-state-interval' });
    state = workbenchReducer(state, { type: 'SET_STEADY_STATE_INTERVAL_INPUT', raw: '12' });

    const profile = selectActiveProfile(state);
    expect(profile.dosingMode).toBe('steady-state-interval');
    expect(profile.steadyStateInterval).toBe(12);
    expect(profile.dosingEvents).toEqual([{ id: 'dose-1', time: 0, amount: 500 }]);
  });

  it('seeds starter Dosing History drafts and quick-repeat defaults when switching into Multiple Doses', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_DOSE_INPUT', raw: '500' });
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'steady-state-interval' });
    state = workbenchReducer(state, { type: 'SET_STEADY_STATE_INTERVAL_INPUT', raw: '12' });
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'dosing-history' });

    expect(state.dosingDrafts).toHaveLength(2);
    expect(state.dosingDrafts[0]?.timeInput).toBe('0');
    expect(state.dosingDrafts[0]?.amountInput).toBe('500');
    expect(state.dosingDrafts[1]?.timeInput).toBe('12');
    expect(state.quickRepeat.maintenanceDoseInput).toBe('500');
    expect(state.quickRepeat.intervalInput).toBe('12');
  });

  it('generates a loading plus maintenance Dosing History via APPLY_QUICK_REPEAT_SCHEDULE', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'dosing-history' });
    state = workbenchReducer(state, {
      type: 'UPDATE_QUICK_REPEAT_DRAFT',
      patch: {
        loadingDoseInput: '1000',
        maintenanceDoseInput: '500',
        intervalInput: '12',
        doseCountInput: '3',
        infusionDurationInput: '1',
      },
    });
    state = workbenchReducer(state, { type: 'APPLY_QUICK_REPEAT_SCHEDULE' });

    const profile = selectActiveProfile(state);
    expect(profile.dosingMode).toBe('dosing-history');
    expect(profile.dosingEvents.map((e) => [e.time, e.amount, e.infusionDuration])).toEqual([
      [0, 1000, 1],
      [12, 500, 1],
      [24, 500, 1],
    ]);
  });

  it('adds, edits, sorts, and deletes individual Dosing Events via pure reducer actions', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'dosing-history' });
    state = workbenchReducer(state, {
      type: 'UPDATE_QUICK_REPEAT_DRAFT',
      patch: { maintenanceDoseInput: '500', intervalInput: '12', doseCountInput: '2' },
    });
    state = workbenchReducer(state, { type: 'APPLY_QUICK_REPEAT_SCHEDULE' });
    state = workbenchReducer(state, { type: 'ADD_DOSING_EVENT' });
    const addedId = state.dosingDrafts[2]!.id;
    state = workbenchReducer(state, {
      type: 'UPDATE_DOSING_DRAFT',
      id: addedId,
      patch: { timeInput: '6', amountInput: '250', infusionDurationInput: '0.5' },
    });
    state = workbenchReducer(state, { type: 'SORT_DOSING_EVENTS' });
    expect(state.dosingDrafts.map((d) => d.timeInput)).toEqual(['0', '6', '12']);

    state = workbenchReducer(state, { type: 'DELETE_DOSING_EVENT', id: addedId });
    expect(selectActiveProfile(state).dosingEvents.map((e) => [e.time, e.amount])).toEqual([
      [0, 500],
      [12, 500],
    ]);
  });

  it('propagates shared Administration Route and optional bioavailability across all Dosing History events', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'dosing-history' });
    state = workbenchReducer(state, {
      type: 'UPDATE_QUICK_REPEAT_DRAFT',
      patch: { maintenanceDoseInput: '400', intervalInput: '8', doseCountInput: '3' },
    });
    state = workbenchReducer(state, { type: 'APPLY_QUICK_REPEAT_SCHEDULE' });
    state = workbenchReducer(state, { type: 'SET_ROUTE_OVERRIDE', route: 'extravascular' });
    state = workbenchReducer(state, { type: 'SET_BIOAVAILABILITY_INPUT', raw: '0.75' });

    const profile = selectActiveProfile(state);
    expect(profile.dosingEvents).toHaveLength(3);
    expect(profile.dosingEvents.every((e) => e.route === 'extravascular')).toBe(true);
    expect(profile.dosingEvents.every((e) => e.bioavailability === 0.75)).toBe(true);
  });

  it('clears activePresetId when switching dosing modes', () => {
    const presetState = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    const switched = workbenchReducer(presetState, {
      type: 'SET_DOSING_MODE',
      mode: 'steady-state-interval',
    });
    expect(switched.activePresetId).toBeNull();
  });

  it('round-trips a Dosing History workspace snapshot deterministically', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'dosing-history' });
    state = workbenchReducer(state, {
      type: 'UPDATE_QUICK_REPEAT_DRAFT',
      patch: {
        loadingDoseInput: '800',
        maintenanceDoseInput: '400',
        intervalInput: '12',
        doseCountInput: '3',
      },
    });
    state = workbenchReducer(state, { type: 'APPLY_QUICK_REPEAT_SCHEDULE' });

    const serialized = serializeWorkspaceSnapshot(state);
    const parsed = parseWorkspaceSnapshot(serialized);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const restored = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'RESTORE_SNAPSHOT',
      snapshot: parsed.snapshot,
    });
    expect(createWorkspaceSnapshot(restored).profile).toEqual(
      createWorkspaceSnapshot(state).profile,
    );
  });

  it('switches active NCA dosing interval via SET_NCA_INTERVAL_INDEX and resets steady-state confirmation', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_NCA_INTERVAL_INDEX', intervalIndex: 2 });
    expect(state.selectedNcaIntervalIndex).toBe(2);
    expect(state.confirmNcaSteadyState).toBe(false);

    state = workbenchReducer(state, { type: 'TOGGLE_NCA_STEADY_STATE_CONFIRMATION' });
    expect(state.confirmNcaSteadyState).toBe(true);

    // Switching to another interval clears user steady-state confirmation so Dose 1 is never misconfirmed
    state = workbenchReducer(state, { type: 'SET_NCA_INTERVAL_INDEX', intervalIndex: 0 });
    expect(state.selectedNcaIntervalIndex).toBe(0);
    expect(state.confirmNcaSteadyState).toBe(false);
  });

  it('resets selectedNcaIntervalIndex and confirmNcaSteadyState when switching dosing modes', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'dosing-history' });
    state = workbenchReducer(state, { type: 'SET_NCA_INTERVAL_INDEX', intervalIndex: 1 });
    state = workbenchReducer(state, { type: 'TOGGLE_NCA_STEADY_STATE_CONFIRMATION' });

    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'steady-state-interval' });
    expect(state.selectedNcaIntervalIndex).toBeNull();
    expect(state.confirmNcaSteadyState).toBe(false);
  });

  it('resets selectedNcaIntervalIndex and confirmNcaSteadyState when Dosing Event times are edited or sorted', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'dosing-history' });
    state = workbenchReducer(state, { type: 'SET_NCA_INTERVAL_INDEX', intervalIndex: 1 });
    state = workbenchReducer(state, { type: 'TOGGLE_NCA_STEADY_STATE_CONFIRMATION' });

    const secondId = state.dosingDrafts[1]!.id;
    state = workbenchReducer(state, {
      type: 'UPDATE_DOSING_DRAFT',
      id: secondId,
      patch: { timeInput: '24' },
    });
    expect(state.selectedNcaIntervalIndex).toBeNull();
    expect(state.confirmNcaSteadyState).toBe(false);

    state = workbenchReducer(state, { type: 'SET_NCA_INTERVAL_INDEX', intervalIndex: 1 });
    state = workbenchReducer(state, { type: 'TOGGLE_NCA_STEADY_STATE_CONFIRMATION' });
    state = workbenchReducer(state, { type: 'SORT_DOSING_EVENTS' });
    expect(state.selectedNcaIntervalIndex).toBeNull();
    expect(state.confirmNcaSteadyState).toBe(false);
  });
});

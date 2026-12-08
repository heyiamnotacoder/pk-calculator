import { describe, expect, it } from 'vitest';
import { createWorkspaceSnapshot, parseWorkspaceSnapshot, serializeWorkspaceSnapshot } from '../../export/workspaceSnapshot';
import {
  createInitialWorkbenchState,
  selectActiveProfile,
  selectHasWorkspaceData,
  workbenchReducer,
} from './workbenchReducer';

describe('Multi-Dose Workbench Reducer Actions (Seam 1)', () => {
  it('defaults to Single Dose mode and switches cleanly across Single Dose, Steady-State Interval, and Multiple Doses', () => {
    let state = createInitialWorkbenchState(null);
    expect(selectActiveProfile(state).dosingMode).toBe('single');
    expect(selectHasWorkspaceData(state)).toBe(false);

    state = workbenchReducer(state, { type: 'SET_DOSE_INPUT', raw: '500' });
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'steady-state-interval' });
    state = workbenchReducer(state, { type: 'SET_STEADY_STATE_INTERVAL_INPUT', raw: '12' });

    const ssProfile = selectActiveProfile(state);
    expect(ssProfile.dosingMode).toBe('steady-state-interval');
    expect(ssProfile.steadyStateInterval).toBe(12);
    expect(ssProfile.dosingEvents).toEqual([{ id: 'dose-1', time: 0, amount: 500 }]);

    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'dosing-history' });
    expect(state.dosingDrafts).toHaveLength(2);
    expect(state.dosingDrafts[0]?.timeInput).toBe('0');
    expect(state.dosingDrafts[0]?.amountInput).toBe('500');
    expect(state.dosingDrafts[1]?.timeInput).toBe('12');
    expect(state.quickRepeat.maintenanceDoseInput).toBe('500');
    expect(state.quickRepeat.intervalInput).toBe('12');

    // Switching back to Single Dose preserves first dose amount cleanly
    state = workbenchReducer(state, { type: 'SET_DOSING_MODE', mode: 'single' });
    expect(selectActiveProfile(state).dosingMode).toBe('single');
    expect(selectActiveProfile(state).dosingEvents).toHaveLength(1);
    expect(selectActiveProfile(state).dosingEvents[0]?.amount).toBe(500);
  });

  it('generates a loading + maintenance Dosing History via APPLY_QUICK_REPEAT_SCHEDULE and supports add/edit/sort/delete', () => {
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

    let profile = selectActiveProfile(state);
    expect(profile.dosingMode).toBe('dosing-history');
    expect(profile.dosingEvents.map((e) => [e.time, e.amount, e.infusionDuration])).toEqual([
      [0, 1000, 1],
      [12, 500, 1],
      [24, 500, 1],
    ]);

    // Add a late/out-of-order dose, edit it, sort drafts, and delete one
    state = workbenchReducer(state, { type: 'ADD_DOSING_EVENT' });
    const addedId = state.dosingDrafts[3]!.id;
    state = workbenchReducer(state, {
      type: 'UPDATE_DOSING_DRAFT',
      id: addedId,
      patch: { timeInput: '6', amountInput: '250', infusionDurationInput: '0.5' },
    });
    state = workbenchReducer(state, { type: 'SORT_DOSING_EVENTS' });
    expect(state.dosingDrafts.map((d) => d.timeInput)).toEqual(['0', '6', '12', '24']);

    state = workbenchReducer(state, { type: 'DELETE_DOSING_EVENT', id: addedId });
    profile = selectActiveProfile(state);
    expect(profile.dosingEvents.map((e) => [e.time, e.amount])).toEqual([
      [0, 1000],
      [12, 500],
      [24, 500],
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

  it('clears activePresetId when switching dosing modes or editing multi-dose schedules', () => {
    const presetState = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    expect(presetState.activePresetId).toBe('1comp-iv-bolus');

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
      patch: { loadingDoseInput: '800', maintenanceDoseInput: '400', intervalInput: '12', doseCountInput: '3' },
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
});

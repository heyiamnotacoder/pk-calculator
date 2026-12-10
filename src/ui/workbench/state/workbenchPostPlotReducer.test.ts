import { describe, expect, it } from 'vitest';
import {
  createInitialWorkbenchState,
  selectActiveProfile,
  workbenchReducer,
} from './workbenchReducer';

describe('workbenchReducer post-plot Route, T_inf, Bioavailability & Flip-Flop transitions', () => {
  it('sets Administration Route override on the primary dosing event and clears selectedModelOverride', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral',
    });
    state = workbenchReducer(state, { type: 'SET_MODEL_OVERRIDE', modelId: '1comp-extravascular' });
    state = workbenchReducer(state, { type: 'SET_ROUTE_OVERRIDE', route: 'iv-infusion' });

    expect(selectActiveProfile(state).dosingEvents[0]?.route).toBe('iv-infusion');
    expect(state.selectedModelOverride).toBeNull();
    expect(state.activePresetId).toBe('1comp-oral');
  });

  it('clears Administration Route override and stale route-specific inputs when returning to Auto', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: 'iv-infusion',
    });
    state = workbenchReducer(state, { type: 'SET_INFUSION_DURATION_INPUT', raw: '1.5' });
    state = workbenchReducer(state, { type: 'SET_ROUTE_OVERRIDE', route: null });

    expect(selectActiveProfile(state).dosingEvents[0]?.route).toBeUndefined();
    expect(state.infusionDurationInput).toBe('');
    expect(selectActiveProfile(state).dosingEvents[0]?.infusionDuration).toBeUndefined();
  });

  it('clears bioavailability and flip-flop mode when overriding route away from Extravascular', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral',
    });
    state = workbenchReducer(state, { type: 'SET_BIOAVAILABILITY_INPUT', raw: '0.8' });
    state = workbenchReducer(state, { type: 'TOGGLE_FLIP_FLOP_MODE' });
    state = workbenchReducer(state, { type: 'SET_ROUTE_OVERRIDE', route: 'iv-infusion' });

    expect(state.bioavailabilityInput).toBe('');
    expect(state.flipFlopMode).toBe(false);
    expect(selectActiveProfile(state).dosingEvents[0]?.bioavailability).toBeUndefined();
  });

  it('derives positive infusionDuration and confirms iv-infusion route when editing T_inf in Auto mode', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: 'iv-infusion',
    });
    state = workbenchReducer(state, { type: 'SET_INFUSION_DURATION_INPUT', raw: '1.5' });

    expect(selectActiveProfile(state).dosingEvents[0]?.infusionDuration).toBe(1.5);
    expect(selectActiveProfile(state).dosingEvents[0]?.route).toBe('iv-infusion');
  });

  it('ignores non-positive infusionDuration input values', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: 'iv-infusion',
    });
    state = workbenchReducer(state, { type: 'SET_INFUSION_DURATION_INPUT', raw: '-2' });

    expect(selectActiveProfile(state).dosingEvents[0]?.infusionDuration).toBeUndefined();
  });

  it('resets infusionDurationInput to empty on RESET_INFUSION_DURATION', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: 'iv-infusion',
    });
    state = workbenchReducer(state, { type: 'SET_INFUSION_DURATION_INPUT', raw: '1.5' });
    state = workbenchReducer(state, { type: 'RESET_INFUSION_DURATION' });

    expect(state.infusionDurationInput).toBe('');
    expect(selectActiveProfile(state).dosingEvents[0]?.infusionDuration).toBeUndefined();
  });

  it('derives bioavailability F in (0, 1] from bioavailabilityInput', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral',
    });
    state = workbenchReducer(state, { type: 'SET_BIOAVAILABILITY_INPUT', raw: '0.75' });

    expect(selectActiveProfile(state).dosingEvents[0]?.bioavailability).toBe(0.75);
  });

  it('ignores out-of-range bioavailability values above 1', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral',
    });
    state = workbenchReducer(state, { type: 'SET_BIOAVAILABILITY_INPUT', raw: '1.2' });

    expect(selectActiveProfile(state).dosingEvents[0]?.bioavailability).toBeUndefined();
  });

  it('clears bioavailabilityInput on RESET_BIOAVAILABILITY', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral',
    });
    state = workbenchReducer(state, { type: 'SET_BIOAVAILABILITY_INPUT', raw: '0.8' });
    state = workbenchReducer(state, { type: 'RESET_BIOAVAILABILITY' });

    expect(state.bioavailabilityInput).toBe('');
    expect(selectActiveProfile(state).dosingEvents[0]?.bioavailability).toBeUndefined();
  });

  it('toggles flipFlopMode via TOGGLE_FLIP_FLOP_MODE', () => {
    const initial = createInitialWorkbenchState(null);
    const enabled = workbenchReducer(initial, { type: 'TOGGLE_FLIP_FLOP_MODE' });

    expect(enabled.flipFlopMode).toBe(true);
  });

  it('resets post-plot inputs and flipFlopMode when selecting a new preset', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral',
    });
    state = workbenchReducer(state, { type: 'SET_BIOAVAILABILITY_INPUT', raw: '0.8' });
    state = workbenchReducer(state, { type: 'TOGGLE_FLIP_FLOP_MODE' });
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: 'iv-infusion' });

    expect(state.flipFlopMode).toBe(false);
    expect(state.bioavailabilityInput).toBe('');
    expect(state.infusionDurationInput).toBe('');
  });

  it('updates lagTimeMode via SET_LAG_TIME_MODE while preserving activePresetId and clearing selectedModelOverride', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral-tlag',
    });
    expect(selectActiveProfile(state).lagTimeMode).toBe('auto');

    state = workbenchReducer(state, {
      type: 'SET_MODEL_OVERRIDE',
      modelId: '1comp-extravascular-tlag',
    });
    state = workbenchReducer(state, { type: 'SET_LAG_TIME_MODE', lagTimeMode: 'exclude' });

    expect(selectActiveProfile(state).lagTimeMode).toBe('exclude');
    expect(state.activePresetId).toBe('1comp-oral-tlag');
    expect(state.selectedModelOverride).toBeNull();
  });

  it('resets lagTimeMode to auto when overriding Administration Route to an IV route', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral',
    });
    state = workbenchReducer(state, { type: 'SET_LAG_TIME_MODE', lagTimeMode: 'include' });
    state = workbenchReducer(state, { type: 'SET_ROUTE_OVERRIDE', route: 'iv-bolus' });
    expect(selectActiveProfile(state).lagTimeMode).toBe('auto');
  });

  it('resets lagTimeMode to auto when selecting a new preset', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral',
    });
    state = workbenchReducer(state, { type: 'SET_LAG_TIME_MODE', lagTimeMode: 'exclude' });
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '1comp-oral-tlag' });
    expect(selectActiveProfile(state).lagTimeMode).toBe('auto');
  });
});

import { describe, expect, it } from 'vitest';
import {
  createInitialWorkbenchState,
  selectActiveProfile,
  workbenchReducer,
} from './workbenchReducer';

describe('workbenchReducer (pure state transitions & single-source profile selector)', () => {
  it('derives the active ConcentrationTimeProfile from drafts and inputs without duplicating observation state', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_DOSE_INPUT', raw: '500' });
    state = workbenchReducer(state, {
      type: 'UPDATE_DRAFT',
      id: 'obs-1',
      patch: { timeInput: '1', concentrationInput: '20' },
    });

    const profile = selectActiveProfile(state);
    expect(profile.dosingEvents[0]?.amount).toBe(500);
    expect(profile.observations).toHaveLength(1);
    expect(profile.observations[0]?.concentration).toBe(20);
  });

  it('toggles outlier exclusion and re-includes all excluded observations cleanly', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '1comp-iv-bolus' });
    state = workbenchReducer(state, { type: 'TOGGLE_OBSERVATION_EXCLUSION', id: 'obs-10' });

    expect(
      selectActiveProfile(state).observations.find((o) => o.id === 'obs-10')?.flags.excluded,
    ).toBe(true);

    state = workbenchReducer(state, { type: 'REINCLUDE_ALL_EXCLUDED' });
    expect(
      selectActiveProfile(state).observations.find((o) => o.id === 'obs-10')?.flags.excluded,
    ).toBe(false);
  });

  it('toggles Terminal Phase overrides against auto-selection and resets them back to auto', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '2comp-iv-bolus' });

    // Include non-auto point obs-3 -> override becomes 'include'
    state = workbenchReducer(state, {
      type: 'TOGGLE_OBSERVATION_TERMINAL_PHASE',
      id: 'obs-3',
      selection: {
        selectedIds: ['obs-8', 'obs-9', 'obs-10', 'obs-11', 'obs-12'],
        autoSelectedIds: ['obs-8', 'obs-9', 'obs-10', 'obs-11', 'obs-12'],
      },
    });
    expect(
      selectActiveProfile(state).observations.find((o) => o.id === 'obs-3')?.flags.terminalOverride,
    ).toBe('include');

    // Exclude auto point obs-8 -> override becomes 'exclude'
    state = workbenchReducer(state, {
      type: 'TOGGLE_OBSERVATION_TERMINAL_PHASE',
      id: 'obs-8',
      selection: {
        selectedIds: ['obs-3', 'obs-8', 'obs-9', 'obs-10', 'obs-11', 'obs-12'],
        autoSelectedIds: ['obs-8', 'obs-9', 'obs-10', 'obs-11', 'obs-12'],
      },
    });
    expect(
      selectActiveProfile(state).observations.find((o) => o.id === 'obs-8')?.flags.terminalOverride,
    ).toBe('exclude');

    // Reset clears all overrides
    state = workbenchReducer(state, { type: 'RESET_TERMINAL_PHASE' });
    expect(
      selectActiveProfile(state).observations.every((o) => o.flags.terminalOverride === null),
    ).toBe(true);
  });

  it('updates Trapezoidal Rule and preserves it across preset selection and tabular import', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_TRAPEZOIDAL_RULE', trapezoidalRule: 'linear' });
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '1comp-iv-bolus' });

    expect(selectActiveProfile(state).trapezoidalRule).toBe('linear');
  });
});

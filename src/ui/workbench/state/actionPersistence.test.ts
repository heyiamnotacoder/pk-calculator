import { describe, expect, it } from 'vitest';
import { PROFILE_PERSISTENCE_BY_ACTION, selectProfilePersistence } from './actionPersistence';

describe('selectProfilePersistence', () => {
  it('clears the stored profile on reset', () => {
    expect(selectProfilePersistence({ type: 'RESET_PROFILE' })).toBe('clear');
  });

  it('skips persistence for navigation-only actions', () => {
    expect(selectProfilePersistence({ type: 'SELECT_STAGE', stage: 'plot-model-id' })).toBe('skip');
  });

  it('persists after a profile edit', () => {
    expect(
      selectProfilePersistence({ type: 'UPDATE_DRAFT', id: 'obs-1', patch: { timeInput: '1' } }),
    ).toBe('persist');
  });

  it('skips exactly the actions App skipped before the table existed', () => {
    const skipped = Object.entries(PROFILE_PERSISTENCE_BY_ACTION)
      .filter(([, persistence]) => persistence === 'skip')
      .map(([type]) => type)
      .sort();

    expect(skipped).toEqual(
      [
        'OPEN_LANDING',
        'SELECT_STAGE',
        'SET_OBSERVATION_INPUT_MODE',
        'DISMISS_IMPORT',
        'SET_MODEL_OVERRIDE',
        'SET_NCA_INTERVAL_INDEX',
        'TOGGLE_NCA_STEADY_STATE_CONFIRMATION',
        'TOGGLE_FEATHERING_OVERLAY',
        'TOGGLE_FLIP_FLOP_MODE',
        'UPDATE_QUICK_REPEAT_DRAFT',
        'CLINICAL_DOSING',
        'SET_PRINT_REPORT_OPEN',
        'TOGGLE_PRINT_REPORT',
        'SET_SNAPSHOT_FEEDBACK',
      ].sort(),
    );
  });
});

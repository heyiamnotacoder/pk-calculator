import { describe, expect, it } from 'vitest';
import {
  createInitialWorkbenchState,
  hasPopulatedDrafts,
  workbenchReducer,
} from './workbenchReducer';

describe('workbenchReducer preset form-fill tracking & draft population selector', () => {
  it('starts presetLoadSeq at 0 on a fresh workspace', () => {
    expect(createInitialWorkbenchState(null).presetLoadSeq).toBe(0);
  });

  it('increments presetLoadSeq on each SELECT_PRESET call', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '1comp-iv-bolus' });
    expect(state.presetLoadSeq).toBe(1);

    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '2comp-iv-bolus' });
    expect(state.presetLoadSeq).toBe(2);
  });

  it('keeps presetLoadSeq stable when editing a preset-populated draft so the table never remounts', () => {
    const loaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '2comp-iv-bolus',
    });
    const firstId = loaded.drafts[0]!.id;
    const edited = workbenchReducer(loaded, {
      type: 'UPDATE_DRAFT',
      id: firstId,
      patch: { concentrationInput: '42' },
    });

    expect(edited.activePresetId).toBeNull();
    expect(edited.presetLoadSeq).toBe(1);
  });

  it('resets presetLoadSeq to 0 on RESET_PROFILE', () => {
    const loaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    const reset = workbenchReducer(loaded, { type: 'RESET_PROFILE' });

    expect(reset.presetLoadSeq).toBe(0);
  });

  it('reports false from hasPopulatedDrafts for blank starter drafts and true once any value is entered', () => {
    const blank = createInitialWorkbenchState(null);
    expect(hasPopulatedDrafts(blank.drafts)).toBe(false);

    const withTime = workbenchReducer(blank, {
      type: 'UPDATE_DRAFT',
      id: blank.drafts[0]!.id,
      patch: { timeInput: '0.5' },
    });
    expect(hasPopulatedDrafts(withTime.drafts)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { hasPopulatedDrafts } from './observationDrafts';
import { createInitialWorkbenchState, workbenchReducer } from './workbenchReducer';

describe('workbenchReducer preset form-fill revision & draft population selector', () => {
  it('starts presetFillRevision at 0 on a fresh workspace', () => {
    expect(createInitialWorkbenchState(null).presetFillRevision).toBe(0);
  });

  it('increments presetFillRevision on each SELECT_PRESET call', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '1comp-iv-bolus' });
    expect(state.presetFillRevision).toBe(1);

    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '2comp-iv-bolus' });
    expect(state.presetFillRevision).toBe(2);
  });

  it('keeps presetFillRevision stable when editing a preset-populated draft so the table never remounts', () => {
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
    expect(edited.presetFillRevision).toBe(1);
  });

  it('resets presetFillRevision to 0 on IMPORT_RAW_TEXT so non-preset imports do not replay preset fill', () => {
    const loaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    const imported = workbenchReducer(loaded, {
      type: 'IMPORT_RAW_TEXT',
      rawText: 'Time,Conc\n1,20\n2,10\n4,5',
    });

    expect(imported.presetFillRevision).toBe(0);
  });

  it('resets presetFillRevision to 0 on RESET_PROFILE', () => {
    const loaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    const reset = workbenchReducer(loaded, { type: 'RESET_PROFILE' });

    expect(reset.presetFillRevision).toBe(0);
  });

  it('reports false from hasPopulatedDrafts for blank starter drafts', () => {
    const blank = createInitialWorkbenchState(null);
    expect(hasPopulatedDrafts(blank.drafts)).toBe(false);
  });

  it('reports true from hasPopulatedDrafts once any draft value is entered', () => {
    const blank = createInitialWorkbenchState(null);
    const withTime = workbenchReducer(blank, {
      type: 'UPDATE_DRAFT',
      id: blank.drafts[0]!.id,
      patch: { timeInput: '0.5' },
    });

    expect(hasPopulatedDrafts(withTime.drafts)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import {
  createInitialWorkbenchState,
  selectActiveProfile,
  workbenchReducer,
  type WorkbenchAction,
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

  it('applies two sequential actions without losing either update', () => {
    const initial = createInitialWorkbenchState(null);
    const afterTwo = [
      { type: 'SET_SUBJECT_ID', subjectId: 'PT-99' } as const,
      { type: 'SET_DOSE_INPUT', raw: '750' } as const,
    ].reduce(workbenchReducer, initial);

    const profile = selectActiveProfile(afterTwo);
    expect(profile.subjectId).toBe('PT-99');
    expect(profile.dosingEvents[0]?.amount).toBe(750);
  });

  it('clears activePresetId when any profile-editing action is dispatched', () => {
    const presetLoaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    expect(presetLoaded.activePresetId).toBe('1comp-iv-bolus');

    const editingActions: readonly WorkbenchAction[] = [
      { type: 'SET_SUBJECT_ID', subjectId: 'CUSTOM-1' },
      { type: 'SET_DOSE_INPUT', raw: '600' },
      { type: 'SET_BODY_WEIGHT_INPUT', raw: '72' },
      { type: 'UPDATE_UNITS', patch: { time: 'min' } },
      { type: 'UPDATE_DRAFT', id: 'obs-1', patch: { concentrationInput: '15' } },
      { type: 'ADD_OBSERVATION' },
      { type: 'DELETE_OBSERVATION', id: 'obs-1' },
      { type: 'IMPORT_RAW_TEXT', rawText: 'time,conc\n1,10\n2,5\n4,2' },
      { type: 'RESET_PROFILE' },
    ];

    for (const action of editingActions) {
      const next = workbenchReducer(presetLoaded, action);
      expect(next.activePresetId).toBeNull();
    }
  });

  it('preserves activePresetId when switching stage or analysis policies', () => {
    const presetLoaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });

    const afterStage = workbenchReducer(presetLoaded, {
      type: 'SELECT_STAGE',
      stage: 'plot-model-id',
    });
    const afterBlq = workbenchReducer(afterStage, {
      type: 'SET_BLQ_POLICY',
      blqPolicy: 'omit-all',
    });
    const afterRule = workbenchReducer(afterBlq, {
      type: 'SET_TRAPEZOIDAL_RULE',
      trapezoidalRule: 'linear',
    });

    expect(afterRule.activePresetId).toBe('1comp-iv-bolus');
    expect(afterRule.activeStage).toBe('plot-model-id');
    expect(selectActiveProfile(afterRule).blqPolicy).toBe('omit-all');
    expect(selectActiveProfile(afterRule).trapezoidalRule).toBe('linear');
  });

  it('imports tabular text, updates column mapping, switches subjects, and dismisses the import panel', () => {
    const csv = 'ID,time,conc_a,conc_b\nS1,1,20,10\nS1,2,10,5\nS2,1,40,20\nS2,2,20,10';
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'IMPORT_RAW_TEXT',
      rawText: csv,
      sourceName: 'study.csv',
    });

    expect(state.activeImport?.selectedSubjectId).toBe('S1');
    expect(selectActiveProfile(state).observations[0]?.concentration).toBe(20);

    state = workbenchReducer(state, { type: 'SELECT_IMPORT_SUBJECT_ID', subjectId: 'S2' });
    expect(selectActiveProfile(state).subjectId).toBe('S2');
    expect(selectActiveProfile(state).observations[0]?.concentration).toBe(40);

    state = workbenchReducer(state, { type: 'UPDATE_IMPORT_MAPPING', patch: { concColumn: 3 } });
    expect(selectActiveProfile(state).observations[0]?.concentration).toBe(20);

    state = workbenchReducer(state, { type: 'DISMISS_IMPORT' });
    expect(state.activeImport).toBeNull();
  });

  it('adds, deletes, and sorts observation drafts cleanly', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, {
      type: 'UPDATE_DRAFT',
      id: 'obs-1',
      patch: { timeInput: '6', concentrationInput: '4' },
    });
    state = workbenchReducer(state, {
      type: 'UPDATE_DRAFT',
      id: 'obs-2',
      patch: { timeInput: '1', concentrationInput: '20' },
    });
    state = workbenchReducer(state, { type: 'ADD_OBSERVATION', afterId: 'obs-1' });
    expect(state.drafts[1]?.id).toBe('obs-4');

    state = workbenchReducer(state, { type: 'DELETE_OBSERVATION', id: 'obs-4' });
    expect(state.drafts.find((d) => d.id === 'obs-4')).toBeUndefined();

    state = workbenchReducer(state, { type: 'SORT_OBSERVATIONS' });
    expect(state.drafts[0]?.timeInput).toBe('1');
    expect(state.drafts[1]?.timeInput).toBe('6');
  });

  it('toggles outlier exclusion and re-includes all excluded observations cleanly', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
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
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '2comp-iv-bolus',
    });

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

    state = workbenchReducer(state, { type: 'RESET_TERMINAL_PHASE' });
    expect(
      selectActiveProfile(state).observations.every((o) => o.flags.terminalOverride === null),
    ).toBe(true);
  });

  it('resets the entire workbench back to a clean blank state on RESET_PROFILE', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    state = workbenchReducer(state, { type: 'SELECT_STAGE', stage: 'plot-model-id' });
    state = workbenchReducer(state, { type: 'RESET_PROFILE' });

    expect(state.activeStage).toBe('input-dose');
    expect(state.activePresetId).toBeNull();
    expect(state.doseInput).toBe('');
    expect(selectActiveProfile(state).observations).toHaveLength(0);
  });
});

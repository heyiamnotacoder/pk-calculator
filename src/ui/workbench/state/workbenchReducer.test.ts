import { describe, expect, it } from 'vitest';
import { createWorkspaceSnapshot } from '../../../export/workspaceSnapshot';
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

  it('updates bodyWeightKg via SET_BODY_WEIGHT_INPUT', () => {
    const state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SET_BODY_WEIGHT_INPUT',
      raw: '72.5',
    });

    expect(state.bodyWeightInput).toBe('72.5');
    expect(selectActiveProfile(state).bodyWeightKg).toBe(72.5);
  });

  it('updates profile units via UPDATE_UNITS', () => {
    const state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'UPDATE_UNITS',
      patch: { time: 'min', concentration: 'ng/mL', dose: 'mg/kg' },
    });

    expect(selectActiveProfile(state).units).toEqual({
      time: 'min',
      concentration: 'ng/mL',
      dose: 'mg/kg',
    });
  });

  it('clears activePresetId when any profile-editing action changes state', () => {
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
      expect(workbenchReducer(presetLoaded, action).activePresetId).toBeNull();
    }
  });

  it('preserves activePresetId on no-op import actions when no import is active', () => {
    const presetLoaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });

    const afterMappingNoop = workbenchReducer(presetLoaded, {
      type: 'UPDATE_IMPORT_MAPPING',
      patch: { concColumn: 2 },
    });
    const afterSubjectNoop = workbenchReducer(presetLoaded, {
      type: 'SELECT_IMPORT_SUBJECT_ID',
      subjectId: 'S2',
    });

    expect(afterMappingNoop).toBe(presetLoaded);
    expect(afterSubjectNoop).toBe(presetLoaded);
    expect(afterMappingNoop.activePresetId).toBe('1comp-iv-bolus');
  });

  it('switches stages via SELECT_STAGE without clearing activePresetId', () => {
    const presetLoaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    const next = workbenchReducer(presetLoaded, { type: 'SELECT_STAGE', stage: 'plot-model-id' });

    expect(next.activeStage).toBe('plot-model-id');
    expect(next.activePresetId).toBe('1comp-iv-bolus');
  });

  it('defaults observationInputMode to manual', () => {
    expect(createInitialWorkbenchState(null).observationInputMode).toBe('manual');
  });

  it('updates observationInputMode via SET_OBSERVATION_INPUT_MODE without clearing activePresetId', () => {
    const presetLoaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    const next = workbenchReducer(presetLoaded, {
      type: 'SET_OBSERVATION_INPUT_MODE',
      mode: 'presets',
    });

    expect(next.observationInputMode).toBe('presets');
    expect(next.activePresetId).toBe('1comp-iv-bolus');
  });

  it('resets observationInputMode to manual on RESET_PROFILE', () => {
    const inPresets = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SET_OBSERVATION_INPUT_MODE',
      mode: 'presets',
    });
    const reset = workbenchReducer(inPresets, { type: 'RESET_PROFILE' });

    expect(reset.observationInputMode).toBe('manual');
  });

  it('resets observationInputMode to manual on RESTORE_SNAPSHOT', () => {
    const base = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-iv-bolus',
    });
    const inPaste = workbenchReducer(base, {
      type: 'SET_OBSERVATION_INPUT_MODE',
      mode: 'paste',
    });
    const snapshot = createWorkspaceSnapshot(inPaste);

    const restored = workbenchReducer(inPaste, { type: 'RESTORE_SNAPSHOT', snapshot });
    expect(restored.observationInputMode).toBe('manual');
  });

  it('updates BLQ Policy via SET_BLQ_POLICY without clearing activePresetId', () => {
    const presetLoaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '1comp-oral',
    });
    const next = workbenchReducer(presetLoaded, { type: 'SET_BLQ_POLICY', blqPolicy: 'omit-all' });

    expect(selectActiveProfile(next).blqPolicy).toBe('omit-all');
    expect(next.activePresetId).toBe('1comp-oral');
  });

  it('updates Trapezoidal Rule and preserves it when loading a preset', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'SET_TRAPEZOIDAL_RULE', trapezoidalRule: 'linear' });
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '1comp-iv-bolus' });

    expect(selectActiveProfile(state).trapezoidalRule).toBe('linear');
    expect(state.activePresetId).toBe('1comp-iv-bolus');
  });

  it('imports tabular text via IMPORT_RAW_TEXT', () => {
    const csv = 'ID,time,conc_a,conc_b\nS1,1,20,10\nS1,2,10,5\nS2,1,40,20\nS2,2,20,10';
    const state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'IMPORT_RAW_TEXT',
      rawText: csv,
      sourceName: 'study.csv',
    });

    expect(state.activeImport?.selectedSubjectId).toBe('S1');
    expect(selectActiveProfile(state).observations[0]?.concentration).toBe(20);
  });

  it('switches the active subject on a multi-subject import via SELECT_IMPORT_SUBJECT_ID', () => {
    const csv = 'ID,time,conc\nS1,1,20\nS1,2,10\nS2,1,40\nS2,2,20';
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'IMPORT_RAW_TEXT',
      rawText: csv,
    });
    state = workbenchReducer(state, { type: 'SELECT_IMPORT_SUBJECT_ID', subjectId: 'S2' });

    expect(selectActiveProfile(state).subjectId).toBe('S2');
    expect(selectActiveProfile(state).observations[0]?.concentration).toBe(40);
  });

  it('overrides mapped columns via UPDATE_IMPORT_MAPPING', () => {
    const csv = 'ID,time,conc_a,conc_b\nS1,1,20,10\nS1,2,10,5';
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'IMPORT_RAW_TEXT',
      rawText: csv,
    });
    state = workbenchReducer(state, { type: 'UPDATE_IMPORT_MAPPING', patch: { concColumn: 3 } });

    expect(selectActiveProfile(state).observations[0]?.concentration).toBe(10);
  });

  it('dismisses the active import panel via DISMISS_IMPORT', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'IMPORT_RAW_TEXT',
      rawText: 'time,conc\n1,20\n2,10',
    });
    state = workbenchReducer(state, { type: 'DISMISS_IMPORT' });

    expect(state.activeImport).toBeNull();
  });

  it('inserts an observation draft after a target row via ADD_OBSERVATION', () => {
    const state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'ADD_OBSERVATION',
      afterId: 'obs-1',
    });

    expect(state.drafts[1]?.id).toBe('obs-4');
  });

  it('deletes an observation draft via DELETE_OBSERVATION', () => {
    const state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'DELETE_OBSERVATION',
      id: 'obs-2',
    });

    expect(state.drafts.find((d) => d.id === 'obs-2')).toBeUndefined();
  });

  it('sorts observation drafts ascending by numeric time via SORT_OBSERVATIONS', () => {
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

  it('updates Weighting Scheme via SET_WEIGHTING_SCHEME without clearing activePresetId', () => {
    const loaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '2comp-iv-bolus',
    });
    const next = workbenchReducer(loaded, { type: 'SET_WEIGHTING_SCHEME', weightingScheme: '1/c' });

    expect(selectActiveProfile(next).weightingScheme).toBe('1/c');
    expect(next.activePresetId).toBe('2comp-iv-bolus');
  });

  it('preserves Weighting Scheme when switching presets via SELECT_PRESET', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SET_WEIGHTING_SCHEME',
      weightingScheme: '1/c',
    });
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '1comp-iv-bolus' });

    expect(selectActiveProfile(state).weightingScheme).toBe('1/c');
  });

  it('updates selectedModelOverride via SET_MODEL_OVERRIDE without clearing activePresetId', () => {
    const loaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '2comp-iv-bolus',
    });
    const next = workbenchReducer(loaded, {
      type: 'SET_MODEL_OVERRIDE',
      modelId: '1comp-iv-bolus',
    });

    expect(next.selectedModelOverride).toBe('1comp-iv-bolus');
    expect(next.activePresetId).toBe('2comp-iv-bolus');
  });

  it('resets selectedModelOverride to null when loading a new preset', () => {
    let state = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SET_MODEL_OVERRIDE',
      modelId: '1comp-iv-bolus',
    });
    state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '2comp-iv-bolus' });

    expect(state.selectedModelOverride).toBeNull();
  });

  it('toggles Feathering overlay via TOGGLE_FEATHERING_OVERLAY without clearing activePresetId', () => {
    const loaded = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: '2comp-iv-bolus',
    });
    const enabled = workbenchReducer(loaded, { type: 'TOGGLE_FEATHERING_OVERLAY' });

    expect(enabled.showFeatheringOverlay).toBe(true);
    expect(enabled.activePresetId).toBe('2comp-iv-bolus');
  });
});

import { describe, expect, it } from 'vitest';
import { identifyModels, loadPresetProfile } from '../../pk';
import {
  INITIAL_MODELING_ANALYSIS_STATE,
  modelingAnalysisReducer,
  selectModelingFitStatus,
  type ModelingAnalysisState,
} from './modelingAnalysisReducer';

const MODELING = identifyModels(loadPresetProfile('1comp-iv-bolus'));

function resolvedState(): ModelingAnalysisState {
  const requested = modelingAnalysisReducer(INITIAL_MODELING_ANALYSIS_STATE, {
    type: 'REQUESTED',
    requestId: 1,
  });
  return modelingAnalysisReducer(requested, {
    type: 'RESOLVED',
    requestId: 1,
    outcome: { ok: true, modeling: MODELING },
  });
}

describe('modelingAnalysisReducer', () => {
  it('starts idle with no modeling result', () => {
    expect(selectModelingFitStatus(INITIAL_MODELING_ANALYSIS_STATE)).toBe('idle');
    expect(INITIAL_MODELING_ANALYSIS_STATE.modeling).toBeNull();
  });

  it('stores the modeling result when the latest request resolves', () => {
    const state = resolvedState();

    expect(state.modeling).toBe(MODELING);
    expect(selectModelingFitStatus(state)).toBe('ready');
  });

  it('keeps the previous result on screen while a newer request is pending', () => {
    const state = modelingAnalysisReducer(resolvedState(), { type: 'REQUESTED', requestId: 2 });

    expect(state.modeling).toBe(MODELING);
    expect(selectModelingFitStatus(state)).toBe('pending');
  });

  it('ignores a result for an outdated request', () => {
    const pending = modelingAnalysisReducer(resolvedState(), { type: 'REQUESTED', requestId: 2 });
    const state = modelingAnalysisReducer(pending, {
      type: 'RESOLVED',
      requestId: 1,
      outcome: { ok: false, message: 'late' },
    });

    expect(state).toBe(pending);
  });

  it('clears the result and records the message when the latest fit fails', () => {
    const pending = modelingAnalysisReducer(resolvedState(), { type: 'REQUESTED', requestId: 2 });
    const state = modelingAnalysisReducer(pending, {
      type: 'RESOLVED',
      requestId: 2,
      outcome: { ok: false, message: 'singular Jacobian' },
    });

    expect(state.modeling).toBeNull();
    expect(state.failureMessage).toBe('singular Jacobian');
    expect(selectModelingFitStatus(state)).toBe('failed');
  });

  it('returns to idle when cleared', () => {
    const state = modelingAnalysisReducer(resolvedState(), { type: 'CLEARED' });

    expect(state).toEqual(INITIAL_MODELING_ANALYSIS_STATE);
  });

  it('returns the same state object when clearing an idle state', () => {
    const state = modelingAnalysisReducer(INITIAL_MODELING_ANALYSIS_STATE, { type: 'CLEARED' });

    expect(state).toBe(INITIAL_MODELING_ANALYSIS_STATE);
  });
});

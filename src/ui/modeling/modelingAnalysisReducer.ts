import { type ModelingOutcome } from '../../engine';
import { type ModelIdentificationResult } from '../../pk';

/**
 * Cache of the latest asynchronous Structural Model identification result (ADR-0008).
 * This is derived data, so it lives here rather than in `WorkbenchState` or snapshots.
 */
export interface ModelingAnalysisState {
  /** Id of the request still waiting for its result, or null when nothing is pending. */
  readonly pendingRequestId: number | null;
  readonly modeling: ModelIdentificationResult | null;
  readonly failureMessage: string | null;
}

export type ModelingAnalysisAction =
  | { readonly type: 'REQUESTED'; readonly requestId: number }
  | { readonly type: 'RESOLVED'; readonly requestId: number; readonly outcome: ModelingOutcome }
  | { readonly type: 'CLEARED' };

export type ModelingFitStatus = 'idle' | 'pending' | 'ready' | 'failed';

export const INITIAL_MODELING_ANALYSIS_STATE: ModelingAnalysisState = {
  pendingRequestId: null,
  modeling: null,
  failureMessage: null,
};

export function modelingAnalysisReducer(
  state: ModelingAnalysisState,
  action: ModelingAnalysisAction,
): ModelingAnalysisState {
  switch (action.type) {
    case 'REQUESTED':
      return { ...state, pendingRequestId: action.requestId };

    case 'RESOLVED':
      if (action.requestId !== state.pendingRequestId) {
        return state;
      }
      return action.outcome.ok
        ? { pendingRequestId: null, modeling: action.outcome.modeling, failureMessage: null }
        : { pendingRequestId: null, modeling: null, failureMessage: action.outcome.message };

    case 'CLEARED':
      return INITIAL_MODELING_ANALYSIS_STATE;
  }
}

export function selectModelingFitStatus(state: ModelingAnalysisState): ModelingFitStatus {
  if (state.pendingRequestId !== null) {
    return 'pending';
  }
  if (state.failureMessage !== null) {
    return 'failed';
  }
  return state.modeling ? 'ready' : 'idle';
}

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
  /** The latest fit failed (the hook logs why); the stage shows a failure notice. */
  readonly failed: boolean;
}

export type ModelingAnalysisAction =
  | { readonly type: 'REQUESTED'; readonly requestId: number }
  | { readonly type: 'RESOLVED'; readonly requestId: number; readonly outcome: ModelingOutcome }
  | { readonly type: 'CLEARED' };

export type ModelingFitStatus = 'idle' | 'pending' | 'ready' | 'failed';

export const INITIAL_MODELING_ANALYSIS_STATE: ModelingAnalysisState = {
  pendingRequestId: null,
  modeling: null,
  failed: false,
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
        ? { pendingRequestId: null, modeling: action.outcome.modeling, failed: false }
        : { pendingRequestId: null, modeling: null, failed: true };

    case 'CLEARED':
      return INITIAL_MODELING_ANALYSIS_STATE;
  }
}

export function selectModelingFitStatus(state: ModelingAnalysisState): ModelingFitStatus {
  if (state.pendingRequestId !== null) {
    return 'pending';
  }
  if (state.failed) {
    return 'failed';
  }
  return state.modeling ? 'ready' : 'idle';
}

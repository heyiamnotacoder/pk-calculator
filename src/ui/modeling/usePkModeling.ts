import { useEffect, useReducer, useRef } from 'react';
import { type ModelingRequest, type PkEngine } from '../../engine';
import { type ModelIdentificationResult } from '../../pk';
import {
  INITIAL_MODELING_ANALYSIS_STATE,
  modelingAnalysisReducer,
  selectModelingFitStatus,
  type ModelingFitStatus,
} from './modelingAnalysisReducer';

export interface PkModelingView {
  /** Latest completed result; stays set while a newer request is pending. */
  readonly modeling: ModelIdentificationResult | null;
  readonly fitStatus: ModelingFitStatus;
}

/**
 * Runs Structural Model identification through the injected `PkEngine` whenever `request`
 * changes (pass a memoized request; `null` clears the result). See ADR-0008.
 */
export function usePkModeling(engine: PkEngine, request: ModelingRequest | null): PkModelingView {
  const [state, dispatch] = useReducer(modelingAnalysisReducer, INITIAL_MODELING_ANALYSIS_STATE);
  const lastRequestId = useRef(0);

  useEffect(() => {
    if (!request) {
      dispatch({ type: 'CLEARED' });
      return undefined;
    }
    lastRequestId.current += 1;
    const requestId = lastRequestId.current;
    dispatch({ type: 'REQUESTED', requestId });
    return engine.identifyModels(request, (outcome) => {
      if (!outcome.ok) {
        console.error(`Structural Model identification failed: ${outcome.message}`);
      }
      dispatch({ type: 'RESOLVED', requestId, outcome });
    });
  }, [engine, request]);

  return { modeling: state.modeling, fitStatus: selectModelingFitStatus(state) };
}

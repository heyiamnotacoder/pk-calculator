import {
  identifyModels,
  type ConcentrationTimeProfile,
  type ModelIdentificationResult,
} from '../pk';

/** Input for one Structural Model identification run. Must survive `structuredClone` (ADR-0008). */
export interface ModelingRequest {
  readonly profile: ConcentrationTimeProfile;
  readonly flipFlop: boolean;
}

export type ModelingOutcome =
  | { readonly ok: true; readonly modeling: ModelIdentificationResult }
  | { readonly ok: false; readonly message: string };

/**
 * Seam for running expensive PK fitting (ADR-0008). The browser runs it in a Web Worker;
 * tests and browsers without `Worker` run it in-process.
 */
export interface PkEngine {
  /** Starts a run and returns a cancel function; after cancelling, `onResult` is never called. */
  identifyModels(request: ModelingRequest, onResult: (outcome: ModelingOutcome) => void): () => void;
  /**
   * Stops any running work (terminating a worker) and drops pending requests. The engine stays
   * usable: a later request starts a fresh worker, which React StrictMode's remount relies on.
   */
  dispose(): void;
}

type IdentifyModelsFn = typeof identifyModels;

export function runModelingRequest(
  request: ModelingRequest,
  identify: IdentifyModelsFn = identifyModels,
): ModelingOutcome {
  try {
    return { ok: true, modeling: identify(request.profile, { flipFlop: request.flipFlop }) };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** Runs fitting on the calling thread and reports the outcome synchronously. */
export function createInProcessPkEngine(): PkEngine {
  return {
    identifyModels(request, onResult) {
      onResult(runModelingRequest(request));
      return () => {};
    },
    dispose() {},
  };
}

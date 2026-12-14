import { type ConcentrationTimeProfile, type ModelIdentificationResult } from '../pk';

/** Input for one Structural Model identification run. Must survive `structuredClone` (ADR-0008). */
export interface ModelingRequest {
  readonly profile: ConcentrationTimeProfile;
  readonly flipFlop: boolean;
}

export type ModelingOutcome =
  | { readonly ok: true; readonly modeling: ModelIdentificationResult }
  | { readonly ok: false; readonly message: string };

/** The failed outcome for anything thrown while fitting, posting to a worker or loading an engine. */
export function failedOutcome(error: unknown): ModelingOutcome {
  return { ok: false, message: error instanceof Error ? error.message : String(error) };
}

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

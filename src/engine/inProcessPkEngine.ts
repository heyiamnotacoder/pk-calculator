import { identifyModels } from '../pk';
import { failedOutcome, type ModelingOutcome, type ModelingRequest, type PkEngine } from './pkEngine';

/*
 * The fitting entry points. Only the worker, tests and the lazy no-Worker fallback in `index.ts`
 * (dynamic `import()`) may load this module, so the fitters stay out of the initial JS (ADR-0010).
 */

type IdentifyModelsFn = typeof identifyModels;

export function runModelingRequest(
  request: ModelingRequest,
  identify: IdentifyModelsFn = identifyModels,
): ModelingOutcome {
  try {
    return { ok: true, modeling: identify(request.profile, { flipFlop: request.flipFlop }) };
  } catch (error) {
    return failedOutcome(error);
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

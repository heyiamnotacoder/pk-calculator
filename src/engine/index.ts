import { createLazyPkEngine } from './lazyPkEngine';
import { type PkEngine } from './pkEngine';
import { createWorkerPkEngine } from './workerPkEngine';

/*
 * The in-process engine (`./inProcessPkEngine`) is deliberately not re-exported: it pulls in the
 * Structural Model fitters, which belong in the worker bundle, not in the initial JS (ADR-0010).
 */
export { type ModelingOutcome, type ModelingRequest, type PkEngine } from './pkEngine';
export { createWorkerPkEngine, type WorkerLike } from './workerPkEngine';

/**
 * Web Worker engine where `Worker` exists (browsers). Elsewhere (old browsers, node) the
 * in-process engine, fetched on the first request so its fitters stay out of the initial JS.
 */
export function createBrowserPkEngine(): PkEngine {
  if (typeof Worker === 'undefined') {
    return createLazyPkEngine(() =>
      import('./inProcessPkEngine').then((module) => module.createInProcessPkEngine()),
    );
  }
  return createWorkerPkEngine(
    () => new Worker(new URL('./pkEngine.worker.ts', import.meta.url), { type: 'module' }),
  );
}

import { createInProcessPkEngine, type PkEngine } from './pkEngine';
import { createWorkerPkEngine } from './workerPkEngine';

export {
  createInProcessPkEngine,
  runModelingRequest,
  type ModelingOutcome,
  type ModelingRequest,
  type PkEngine,
} from './pkEngine';
export { createWorkerPkEngine, type WorkerLike } from './workerPkEngine';

/** Web Worker engine where `Worker` exists (browsers); in-process otherwise (jsdom, old browsers). */
export function createBrowserPkEngine(): PkEngine {
  if (typeof Worker === 'undefined') {
    return createInProcessPkEngine();
  }
  return createWorkerPkEngine(
    () => new Worker(new URL('./pkEngine.worker.ts', import.meta.url), { type: 'module' }),
  );
}

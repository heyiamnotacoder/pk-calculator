import { type ModelingOutcome, type ModelingRequest, type PkEngine } from './pkEngine';
import { type WorkerRequestMessage, type WorkerResponseMessage } from './workerProtocol';

/** The part of `Worker` the engine uses, so tests can pass a fake. */
export interface WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponseMessage>) => void) | null;
  postMessage(message: WorkerRequestMessage): void;
  terminate(): void;
}

interface Job {
  readonly id: number;
  readonly request: ModelingRequest;
  readonly onResult: (outcome: ModelingOutcome) => void;
}

/**
 * Worker-backed engine with latest-wins scheduling: at most one job runs in the worker and only
 * the newest waiting job is kept, so a burst of edits costs at most two fits (ADR-0008).
 */
export function createWorkerPkEngine(createWorker: () => WorkerLike): PkEngine {
  let worker: WorkerLike | null = null;
  let nextId = 1;
  let running: Job | null = null;
  let waiting: Job | null = null;
  const cancelled = new Set<number>();

  const startNext = () => {
    running = waiting;
    waiting = null;
    if (running) {
      getWorker().postMessage({ id: running.id, request: running.request });
    }
  };

  const handleResponse = ({ data }: MessageEvent<WorkerResponseMessage>) => {
    const finished = running;
    if (!finished || finished.id !== data.id) {
      return;
    }
    if (!cancelled.delete(finished.id)) {
      finished.onResult(data.outcome);
    }
    startNext();
  };

  const getWorker = (): WorkerLike => {
    if (!worker) {
      worker = createWorker();
      worker.onmessage = handleResponse;
    }
    return worker;
  };

  return {
    identifyModels(request, onResult) {
      const job: Job = { id: nextId++, request, onResult };
      waiting = job;
      if (!running) {
        startNext();
      }
      return () => {
        if (waiting === job) {
          waiting = null;
        } else if (running === job) {
          cancelled.add(job.id);
        }
      };
    },
    dispose() {
      worker?.terminate();
      worker = null;
      running = null;
      waiting = null;
      cancelled.clear();
    },
  };
}

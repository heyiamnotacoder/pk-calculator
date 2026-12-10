import { type ModelingOutcome, type ModelingRequest, type PkEngine } from './pkEngine';
import { type WorkerRequestMessage, type WorkerResponseMessage } from './workerProtocol';

/** The part of `Worker` the engine uses, so tests can pass a fake. */
export interface WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponseMessage>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: WorkerRequestMessage): void;
  terminate(): void;
}

interface Job {
  readonly id: number;
  readonly request: ModelingRequest;
  readonly onResult: (outcome: ModelingOutcome) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Worker-backed engine with latest-wins scheduling: at most one job runs in the worker and only
 * the newest waiting job is kept, so a burst of edits costs at most two fits (ADR-0008).
 * A crashed worker fails its running job and is replaced on the next request.
 */
export function createWorkerPkEngine(createWorker: () => WorkerLike): PkEngine {
  let worker: WorkerLike | null = null;
  let nextId = 1;
  let running: Job | null = null;
  let waiting: Job | null = null;
  const cancelled = new Set<number>();

  const finish = (job: Job, outcome: ModelingOutcome) => {
    running = null;
    if (!cancelled.delete(job.id)) {
      job.onResult(outcome);
    }
    startNext();
  };

  const startNext = () => {
    const job = waiting;
    waiting = null;
    if (!job) {
      return;
    }
    running = job;
    try {
      getWorker().postMessage({ id: job.id, request: job.request });
    } catch (error) {
      finish(job, { ok: false, message: errorMessage(error) });
    }
  };

  const handleResponse = ({ data }: MessageEvent<WorkerResponseMessage>) => {
    if (running && running.id === data.id) {
      finish(running, data.outcome);
    }
  };

  const handleCrash = (event: ErrorEvent) => {
    worker?.terminate();
    worker = null;
    if (running) {
      finish(running, { ok: false, message: event.message || 'PK engine worker crashed' });
    }
  };

  const getWorker = (): WorkerLike => {
    if (!worker) {
      worker = createWorker();
      worker.onmessage = handleResponse;
      worker.onerror = handleCrash;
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

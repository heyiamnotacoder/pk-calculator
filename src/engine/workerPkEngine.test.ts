import { describe, expect, it } from 'vitest';
import { loadPresetProfile } from '../pk';
import { type ModelingOutcome, type ModelingRequest } from './pkEngine';
import { createWorkerPkEngine, type WorkerLike } from './workerPkEngine';
import { type WorkerRequestMessage, type WorkerResponseMessage } from './workerProtocol';

class FakeWorker implements WorkerLike {
  readonly posted: WorkerRequestMessage[] = [];
  terminated = false;
  failNextPost: Error | null = null;
  onmessage: ((event: MessageEvent<WorkerResponseMessage>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;

  postMessage(message: WorkerRequestMessage): void {
    if (this.failNextPost) {
      const error = this.failNextPost;
      this.failNextPost = null;
      throw error;
    }
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  /** Simulates the worker finishing the request with the given message id. */
  respond(id: number, outcome: ModelingOutcome): void {
    this.onmessage?.({ data: { id, outcome } } as MessageEvent<WorkerResponseMessage>);
  }

  /** Simulates the worker script failing to load or crashing. */
  crash(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }
}

function request(flipFlop: boolean): ModelingRequest {
  return { profile: loadPresetProfile('1comp-oral'), flipFlop };
}

const FAILED: ModelingOutcome = { ok: false, message: 'stub' };

function setup() {
  const workers: FakeWorker[] = [];
  const engine = createWorkerPkEngine(() => {
    const created = new FakeWorker();
    workers.push(created);
    return created;
  });
  return { workers, engine };
}

describe('createWorkerPkEngine', () => {
  it('posts the request to the worker', () => {
    const { workers, engine } = setup();

    engine.identifyModels(request(false), () => {});

    expect(workers[0]!.posted[0]!.request).toEqual(request(false));
  });

  it("delivers the worker's response to the caller", () => {
    const { workers, engine } = setup();
    const received: ModelingOutcome[] = [];

    engine.identifyModels(request(false), (outcome) => received.push(outcome));
    workers[0]!.respond(workers[0]!.posted[0]!.id, FAILED);

    expect(received).toEqual([FAILED]);
  });

  it('keeps one request in flight while newer requests wait', () => {
    const { workers, engine } = setup();

    engine.identifyModels(request(false), () => {});
    engine.identifyModels(request(true), () => {});
    engine.identifyModels(request(false), () => {});

    expect(workers[0]!.posted).toHaveLength(1);
  });

  it('sends only the newest waiting request once the running one finishes', () => {
    const { workers, engine } = setup();
    const worker = () => workers[0]!;

    engine.identifyModels(request(false), () => {});
    engine.identifyModels(request(true), () => {});
    engine.identifyModels(request(false), () => {});
    worker().respond(worker().posted[0]!.id, FAILED);

    expect(worker().posted).toHaveLength(2);
    expect(worker().posted[1]!.request).toEqual(request(false));
  });

  it('drops the response of a request that was replaced while queued', () => {
    const { workers, engine } = setup();
    const replaced: ModelingOutcome[] = [];

    engine.identifyModels(request(false), () => {});
    engine.identifyModels(request(true), (outcome) => replaced.push(outcome));
    engine.identifyModels(request(false), () => {});
    const worker = workers[0]!;
    worker.respond(worker.posted[0]!.id, FAILED);
    worker.respond(worker.posted[1]!.id, FAILED);

    expect(replaced).toEqual([]);
  });

  it('does not deliver a response after its request was cancelled', () => {
    const { workers, engine } = setup();
    const received: ModelingOutcome[] = [];

    const cancel = engine.identifyModels(request(false), (outcome) => received.push(outcome));
    cancel();
    workers[0]!.respond(workers[0]!.posted[0]!.id, FAILED);

    expect(received).toEqual([]);
  });

  it('terminates the worker on dispose', () => {
    const { workers, engine } = setup();

    engine.identifyModels(request(false), () => {});
    engine.dispose();

    expect(workers[0]!.terminated).toBe(true);
  });

  it('starts a fresh worker when used again after dispose', () => {
    const { workers, engine } = setup();

    engine.identifyModels(request(false), () => {});
    engine.dispose();
    engine.identifyModels(request(true), () => {});

    expect(workers).toHaveLength(2);
    expect(workers[1]!.posted[0]!.request).toEqual(request(true));
  });

  it('fails the running request when the worker crashes', () => {
    const { workers, engine } = setup();
    const received: ModelingOutcome[] = [];

    engine.identifyModels(request(false), (outcome) => received.push(outcome));
    workers[0]!.crash('script failed to load');

    expect(received).toEqual([{ ok: false, message: 'script failed to load' }]);
  });

  it('runs the waiting request on a fresh worker after a crash', () => {
    const { workers, engine } = setup();

    engine.identifyModels(request(false), () => {});
    engine.identifyModels(request(true), () => {});
    workers[0]!.crash('boom');

    expect(workers[0]!.terminated).toBe(true);
    expect(workers[1]!.posted[0]!.request).toEqual(request(true));
  });

  it('fails a request whose message cannot be sent instead of throwing', () => {
    const { workers, engine } = setup();
    const received: ModelingOutcome[] = [];
    engine.identifyModels(request(false), () => {});
    workers[0]!.respond(workers[0]!.posted[0]!.id, FAILED);
    workers[0]!.failNextPost = new Error('could not be cloned');

    engine.identifyModels(request(true), (outcome) => received.push(outcome));

    expect(received).toEqual([{ ok: false, message: 'could not be cloned' }]);
  });
});

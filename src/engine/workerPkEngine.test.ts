import { describe, expect, it } from 'vitest';
import { loadPresetProfile } from '../pk';
import { type ModelingOutcome, type ModelingRequest } from './pkEngine';
import { createWorkerPkEngine, type WorkerLike } from './workerPkEngine';
import { type WorkerRequestMessage, type WorkerResponseMessage } from './workerProtocol';

class FakeWorker implements WorkerLike {
  readonly posted: WorkerRequestMessage[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent<WorkerResponseMessage>) => void) | null = null;

  postMessage(message: WorkerRequestMessage): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  /** Simulates the worker finishing the request with the given message id. */
  respond(id: number, outcome: ModelingOutcome): void {
    this.onmessage?.({ data: { id, outcome } } as MessageEvent<WorkerResponseMessage>);
  }
}

function request(flipFlop: boolean): ModelingRequest {
  return { profile: loadPresetProfile('1comp-oral'), flipFlop };
}

const FAILED: ModelingOutcome = { ok: false, message: 'stub' };

function setup() {
  const worker = new FakeWorker();
  const engine = createWorkerPkEngine(() => worker);
  return { worker, engine };
}

describe('createWorkerPkEngine', () => {
  it('posts the request to the worker and delivers its response', () => {
    const { worker, engine } = setup();
    const received: ModelingOutcome[] = [];

    engine.identifyModels(request(false), (outcome) => received.push(outcome));
    worker.respond(worker.posted[0]!.id, FAILED);

    expect(worker.posted[0]!.request).toEqual(request(false));
    expect(received).toEqual([FAILED]);
  });

  it('keeps one request in flight and sends only the newest queued request next', () => {
    const { worker, engine } = setup();

    engine.identifyModels(request(false), () => {});
    engine.identifyModels(request(true), () => {});
    engine.identifyModels(request(false), () => {});
    expect(worker.posted).toHaveLength(1);

    worker.respond(worker.posted[0]!.id, FAILED);

    expect(worker.posted).toHaveLength(2);
    expect(worker.posted[1]!.id).not.toBe(worker.posted[0]!.id);
    expect(worker.posted[1]!.request).toEqual(request(false));
  });

  it('drops the response of a request that was replaced while queued', () => {
    const { worker, engine } = setup();
    const replaced: ModelingOutcome[] = [];

    engine.identifyModels(request(false), () => {});
    engine.identifyModels(request(true), (outcome) => replaced.push(outcome));
    engine.identifyModels(request(false), () => {});
    worker.respond(worker.posted[0]!.id, FAILED);
    worker.respond(worker.posted[1]!.id, FAILED);

    expect(replaced).toEqual([]);
  });

  it('does not deliver a response after its request was cancelled', () => {
    const { worker, engine } = setup();
    const received: ModelingOutcome[] = [];

    const cancel = engine.identifyModels(request(false), (outcome) => received.push(outcome));
    cancel();
    worker.respond(worker.posted[0]!.id, FAILED);

    expect(received).toEqual([]);
  });

  it('terminates the worker on dispose', () => {
    const { worker, engine } = setup();

    engine.identifyModels(request(false), () => {});
    engine.dispose();

    expect(worker.terminated).toBe(true);
  });
});

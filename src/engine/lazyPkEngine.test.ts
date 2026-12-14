import { describe, expect, it, vi } from 'vitest';
import { loadPresetProfile } from '../pk';
import { createLazyPkEngine } from './lazyPkEngine';
import { type ModelingOutcome, type ModelingRequest, type PkEngine } from './pkEngine';

const REQUEST: ModelingRequest = { profile: loadPresetProfile('1comp-oral'), flipFlop: false };
/** Whatever the loaded engine answers; a failed outcome only because it is short to build. */
const ENGINE_OUTCOME: ModelingOutcome = { ok: false, message: 'from the loaded engine' };

/** Synchronous engine that answers every request with `ENGINE_OUTCOME`, recording what it was asked. */
function createRecordingEngine() {
  const requests: ModelingRequest[] = [];
  const dispose = vi.fn();
  const engine: PkEngine = {
    identifyModels(request, onResult) {
      requests.push(request);
      onResult(ENGINE_OUTCOME);
      return () => {};
    },
    dispose,
  };
  return { engine, requests, dispose };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createLazyPkEngine', () => {
  it('delivers the outcome from the engine it loads', async () => {
    const { engine } = createRecordingEngine();
    const lazy = createLazyPkEngine(() => Promise.resolve(engine));
    const onResult = vi.fn();

    lazy.identifyModels(REQUEST, onResult);

    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(ENGINE_OUTCOME));
  });

  it('loads the engine once and reuses it for later requests', async () => {
    const { engine, requests } = createRecordingEngine();
    const load = vi.fn(() => Promise.resolve(engine));
    const lazy = createLazyPkEngine(load);

    lazy.identifyModels(REQUEST, () => {});
    lazy.identifyModels(REQUEST, () => {});

    await vi.waitFor(() => expect(requests).toHaveLength(2));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('never reports a request cancelled while the engine is still loading', async () => {
    const { engine, requests } = createRecordingEngine();
    const loading = deferred<PkEngine>();
    const lazy = createLazyPkEngine(() => loading.promise);
    const onResult = vi.fn();

    const cancel = lazy.identifyModels(REQUEST, onResult);
    cancel();
    loading.resolve(engine);
    await loading.promise;
    await Promise.resolve();

    expect(requests).toHaveLength(0);
    expect(onResult).not.toHaveBeenCalled();
  });

  it('cancels the run in the loaded engine when cancelled after it started', async () => {
    const innerCancel = vi.fn();
    const identifyModels = vi.fn(() => innerCancel);
    const engine: PkEngine = { identifyModels, dispose() {} };
    const lazy = createLazyPkEngine(() => Promise.resolve(engine));

    const cancel = lazy.identifyModels(REQUEST, () => {});
    await vi.waitFor(() => expect(identifyModels).toHaveBeenCalled());
    cancel();

    expect(innerCancel).toHaveBeenCalledTimes(1);
  });

  it('reports a failed load as a failed outcome', async () => {
    const lazy = createLazyPkEngine(() => Promise.reject(new Error('chunk missing')));
    const onResult = vi.fn();

    lazy.identifyModels(REQUEST, onResult);

    await vi.waitFor(() =>
      expect(onResult).toHaveBeenCalledWith({ ok: false, message: 'chunk missing' }),
    );
  });

  it('retries loading on the next request after a failed load', async () => {
    const { engine } = createRecordingEngine();
    const load = vi
      .fn<() => Promise<PkEngine>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(engine);
    const lazy = createLazyPkEngine(load);
    const first = vi.fn();
    const second = vi.fn();

    lazy.identifyModels(REQUEST, first);
    await vi.waitFor(() => expect(first).toHaveBeenCalled());
    lazy.identifyModels(REQUEST, second);

    await vi.waitFor(() => expect(second).toHaveBeenCalledWith(ENGINE_OUTCOME));
  });

  it('drops requests still waiting for the engine when disposed', async () => {
    const { engine, requests } = createRecordingEngine();
    const loading = deferred<PkEngine>();
    const lazy = createLazyPkEngine(() => loading.promise);
    const dropped = vi.fn();

    lazy.identifyModels(REQUEST, dropped);
    lazy.dispose();
    loading.resolve(engine);
    await loading.promise;
    await Promise.resolve();

    expect(dropped).not.toHaveBeenCalled();
    expect(requests).toHaveLength(0);
  });

  it('answers requests made after dispose', async () => {
    const { engine } = createRecordingEngine();
    const loading = deferred<PkEngine>();
    const lazy = createLazyPkEngine(() => loading.promise);
    const later = vi.fn();

    lazy.dispose();
    lazy.identifyModels(REQUEST, later);
    loading.resolve(engine);

    await vi.waitFor(() => expect(later).toHaveBeenCalledWith(ENGINE_OUTCOME));
  });

  it('disposes the loaded engine when disposed', async () => {
    const { engine, dispose } = createRecordingEngine();
    const lazy = createLazyPkEngine(() => Promise.resolve(engine));
    const onResult = vi.fn();
    lazy.identifyModels(REQUEST, onResult);
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());

    lazy.dispose();

    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

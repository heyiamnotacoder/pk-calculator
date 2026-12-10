import { failedOutcome, type PkEngine } from './pkEngine';

/**
 * Adapter that loads an engine on the first request (dynamic `import()`), keeping the `PkEngine`
 * contract meanwhile: cancel and `dispose` work before the engine arrives, and a failed load is
 * reported as a failed outcome and retried on the next request (ADR-0008, ADR-0010).
 */
export function createLazyPkEngine(load: () => Promise<PkEngine>): PkEngine {
  let loading: Promise<PkEngine> | null = null;
  let loaded: PkEngine | null = null;
  /** Bumped by `dispose`, so requests made before it never reach the engine. */
  let generation = 0;

  const getEngine = () =>
    (loading ??= load().then(
      (engine) => (loaded = engine),
      (error: unknown) => {
        loading = null;
        throw error;
      },
    ));

  return {
    identifyModels(request, onResult) {
      const requestGeneration = generation;
      let cancelled = false;
      let cancelRun = () => {};
      const isLive = () => !cancelled && requestGeneration === generation;
      void getEngine().then(
        (engine) => {
          if (isLive()) {
            cancelRun = engine.identifyModels(request, onResult);
          }
        },
        (error: unknown) => {
          if (isLive()) {
            onResult(failedOutcome(error));
          }
        },
      );
      return () => {
        cancelled = true;
        cancelRun();
      };
    },
    dispose() {
      generation += 1;
      loaded?.dispose();
    },
  };
}

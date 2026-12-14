import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

/*
 * jsdom has no `Worker`, so App's default engine would fetch the in-process fallback on the first
 * request and answer asynchronously. Seam 2 tests keep their synchronous style by getting the
 * in-process engine directly (ADR-0008). `src/engine/index.test.ts` covers the real fallback.
 */
vi.mock('../engine', async (importOriginal) => {
  const { createInProcessPkEngine } = await import('../engine/inProcessPkEngine');
  return {
    ...(await importOriginal<typeof import('../engine')>()),
    createBrowserPkEngine: createInProcessPkEngine,
  };
});

# 0008: Run Structural Model Identification in a Web Worker behind a `PkEngine` Seam

Extends ADR-0001 (client-side TypeScript PK engine): the engine and its determinism are unchanged; only where Structural Model identification runs changes.

`App` used to call `identifyModels` synchronously inside `useMemo`, so every edit to the Concentration–Time Profile re-ran Feathering, multi-seed weighted LM and RK4 fitting on the main thread. Measured per built-in preset (Node, Apple Silicon): `2comp-oral` 304 ms, `1comp-oral-tlag` 205 ms, `3comp-iv-infusion` 145 ms, which blocks typing in the Observation table. Multi-dose superposition (#45) and Michaelis–Menten periodic shooting (#46) add more fitting work.

Structural Model identification now runs through a `PkEngine` seam (`src/engine/`) injected into `App` like `StorageAdapter` and `ExportAdapter`. The browser uses a Web Worker adapter; tests and browsers without `Worker` use an in-process adapter.

*(Extended by #73.)* `src/engine/pkEngine.ts` holds only the contract (types and the shared `failedOutcome` helper); the in-process adapter lives in `inProcessPkEngine.ts`, which the worker imports and the barrel does not re-export. Browsers without `Worker` get it through `createLazyPkEngine`, which fetches it with dynamic `import()` on the first request, so the fitters stay out of the initial JS (ADR-0010).

## Considered Options

- **Keep synchronous, debounce edits**: Smallest change, but still freezes the page for the whole fit once the debounce fires, and gets worse as #45/#46 land.
- **`useDeferredValue` / `startTransition`**: React can interrupt rendering, not a long synchronous function call. Does not help a 300 ms `identifyModels`.
- **Web Worker for everything (`identifyModels` + NCA + Clinical Dosing simulations)**: Moves the most work, but NCA costs ≤ 1.2 ms per preset and depends on UI selections (NCA interval, steady-state confirmation, model override). A round trip per selector click adds latency and states for no gain.
- **Web Worker for Structural Model identification only, behind an injected seam (chosen)**: Moves the expensive part, keeps cheap derivations synchronous, and keeps tests deterministic by injecting an in-process engine.

## Decision

- `PkEngine.identifyModels(request, onResult)` returns a cancel function. `request` is `{ profile, flipFlop }`; the outcome is `{ ok: true, modeling } | { ok: false, message }`. A callback plus cancel function is used instead of a Promise because a Promise can't be cancelled, and because the in-process engine must be able to answer synchronously (see below).
- **Latest wins.** The worker client keeps at most one request in flight and only the newest waiting request. Cancelled or replaced requests never call back. Typing ten characters during a 300 ms fit costs at most two fits, not ten. `modelingAnalysisReducer` also ignores results whose request id isn't the latest, as a second guard against an engine that breaks the cancel contract.
- **Results stay derived data, not workbench state.** The async cache lives in its own pure, unit-tested reducer (`modelingAnalysisReducer`, `src/ui/modeling/`) owned by the `usePkModeling` hook. `WorkbenchState` and snapshots never store fitting results.
- **While a newer fit is pending, the last completed result stays on screen** with an "Updating model fit…" status, so plots and parameter tables don't flash empty on each keystroke. Before the first result arrives, stages show a "Fitting Structural Models…" state instead of the Locked state.
- **Exports wait for the fit.** While a fit is pending, the visible fit belongs to the previous profile, so Parameters CSV and Print / Save as PDF are disabled until it finishes. JSON snapshots stay enabled; they store inputs only.
- **The in-process engine calls `onResult` synchronously.** Inside React Testing Library's `act`, effects and their state updates flush before assertions, so Seam 2 UI tests keep their synchronous style. Pending and latest-wins behaviour is covered by dedicated tests with a controllable fake engine.
- *(Added by #73.)* jsdom has no `Worker`, and `createBrowserPkEngine`'s no-Worker fallback answers asynchronously because it fetches the in-process engine first. The `ui` Vitest setup (`src/test/setup.ts`) therefore replaces `createBrowserPkEngine` with `createInProcessPkEngine`, so Seam 2 tests keep the synchronous engine. The lazy fallback is covered at the engine seam (`lazyPkEngine.test.ts`, and `index.test.ts` with the real `import()` in Node). `createLazyPkEngine` keeps this contract before the engine arrives: cancel and `dispose` drop waiting requests, and a failed load is a failed outcome, retried on the next request.

## Consequences

- **Worker boundary contract**: every request and outcome must survive `structuredClone`. A test runs this over every built-in preset with `toStrictEqual`, so results may not contain functions or class instances.
- **Enforced by lint**: `src/ui/**` may not import `identifyModels`, `runModelingRequest` or `createInProcessPkEngine`; UI code gets an engine from `createBrowserPkEngine` or the `App` `engine` prop. New expensive fitting entry points get added to the same `no-restricted-imports` rule.
- NCA, gate evaluation and model selection stay synchronous on the main thread. While a refit is pending, NCA uses the route inferred by the previous fit; this lasts at most one fit. Clinical Dosing regimen simulations also stay synchronous; move them behind the seam if a measured case exceeds ~50 ms. *(Extended by ADR-0012: exact multi-compartment Clinical Dosing solves measured ≤ 1.4 ms, so they stay synchronous.)*
- **Failures**: an error thrown inside a fit, a message that can't be sent, or a worker that fails to load or crashes all become a failed outcome for the running request. The hook logs it, and the stages show a failure notice instead of crashing the render tree. A crashed worker is terminated and replaced on the next request.
- `dispose()` terminates the worker but leaves the engine usable; React StrictMode's dev-only unmount/remount relies on this.

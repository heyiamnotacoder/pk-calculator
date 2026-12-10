# 0008: Run Structural Model Identification in a Web Worker behind a `PkEngine` Seam

`App` used to call `identifyModels` synchronously inside `useMemo`, so every edit to the Concentration–Time Profile re-ran Feathering, multi-seed weighted LM and RK4 fitting on the main thread. Measured per built-in preset (Node, Apple Silicon): `2comp-oral` 304 ms, `1comp-oral-tlag` 205 ms, `3comp-iv-infusion` 145 ms, which blocks typing in the Observation table. Multi-dose superposition (#45) and Michaelis–Menten periodic shooting (#46) add more fitting work.

Structural Model identification now runs through a `PkEngine` seam (`src/engine/`) injected into `App` like `StorageAdapter` and `ExportAdapter`. The browser uses a Web Worker adapter; tests and browsers without `Worker` use an in-process adapter. The engine stays the deterministic TypeScript engine from ADR-0001; only where it runs changes.

## Considered Options

- **Keep synchronous, debounce edits**: Smallest change, but still freezes the page for the whole fit once the debounce fires, and gets worse as #45/#46 land.
- **`useDeferredValue` / `startTransition`**: React can interrupt rendering, not a long synchronous function call. Does not help a 300 ms `identifyModels`.
- **Web Worker for everything (`identifyModels` + NCA + Clinical Dosing simulations)**: Moves the most work, but NCA costs ≤ 1.2 ms per preset and depends on UI selections (NCA interval, steady-state confirmation, model override). A round trip per selector click adds latency and states for no gain.
- **Web Worker for Structural Model identification only, behind an injected seam (chosen)**: Moves the expensive part, keeps cheap derivations synchronous, and keeps tests deterministic by injecting an in-process engine.

## Decision

- `PkEngine.identifyModels(request, onResult)` returns a cancel function. `request` is `{ profile, flipFlop }`; the result is `{ ok: true, modeling } | { ok: false, message }`.
- **Latest wins.** The worker client keeps at most one request in flight and only the newest queued request. Results for cancelled or outdated requests are dropped. Typing ten characters during a 300 ms fit costs at most two fits, not ten.
- **Results stay derived data, not workbench state.** The async cache lives in its own pure, unit-tested reducer (`analysisReducer`) owned by the `usePkModeling` hook. `WorkbenchState` and snapshots never store fitting results.
- **While a newer fit is pending, the last completed result stays on screen** with an "Updating model fit…" status, so plots and parameter tables don't flash empty on each keystroke. Before the first result arrives, stages show a "Fitting Structural Models…" state instead of the Locked state.
- **The in-process engine calls `onResult` synchronously.** Inside React Testing Library's `act`, effects and their state updates flush before assertions, so Seam 2 UI tests keep their synchronous style. Pending and latest-wins behaviour is covered by dedicated tests with a controllable fake engine.

## Consequences

- **Worker boundary contract**: every request and result must survive `structuredClone`. A test runs this over every built-in preset; results may not contain functions or class instances.
- **Enforced by lint**: `src/ui/**` may not import `identifyModels`; it must go through `PkEngine`. New expensive fitting entry points get added to the same `no-restricted-imports` rule.
- NCA, gate evaluation and model selection stay synchronous on the main thread. Clinical Dosing regimen simulations also stay synchronous; move them behind the seam if a measured case exceeds ~50 ms.
- A worker error is reported to the console and treated as "no modeling result", matching the previous behaviour when modeling is unavailable, instead of crashing the render tree.

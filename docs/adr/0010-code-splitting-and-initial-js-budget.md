# 0010: Code-Split Late Stages and KaTeX, and Enforce an Initial JS Budget in the Build

The production build shipped one 1,188 kB JavaScript chunk (334 kB gzip), and Vite warned on every build. Every visitor downloaded KaTeX and all four stages just to see the Landing Page (#67).

Measured entry chunk (minified / gzip) as each step was added:

| Step | Entry chunk |
| --- | --- |
| Baseline | 1,188 / 334 kB |
| `React.lazy` Parameters & Proof, Clinical Dosing, Printable Report | 1,044 / 301 kB |
| KaTeX loaded on demand inside `KatexFormula` | 780 / 223 kB |
| `react-vendor` chunk | 554 / 153 kB |
| `pk-engine` chunk | 249 / 70 kB (initial JS in total: 236 KiB gzip) |
| No-Worker fallback engine loaded with `import()`, `pk-engine` chunk removed (#73) | 406 / 115 kB (initial JS in total: 179.9 KiB gzip) |

The `pk-engine` chunk (102 KiB gzip) turned out to hold the Structural Model fitters, which run in the worker. With the in-process fallback engine statically imported and a manual chunk for all of `src/pk`, they shipped to every visitor. Stubbing the fallback out alone cut the initial load to 186.9 KiB; dropping the manual chunk as well, so Rollup splits `src/pk` by actual use, gave 179.9 KiB (#73).

## Considered Options

- **Lazy-load the three late stages only**: KaTeX stayed in the entry chunk, because the Plot & Model ID stage's equation dock also renders a formula.
- **Also lazy-load Plot & Model ID**: Gets the entry to ~490 kB with almost no headroom, and delays the stage users open right after entering data.
- **Raise `build.chunkSizeWarningLimit`**: Silences the warning without changing what ships.
- **Lazy late stages, on-demand KaTeX, and `manualChunks` for React and `src/pk`, with a budget on the whole initial load (chosen)**.

## Decision

- `src/ui/lazyStages.tsx` holds the `React.lazy` wrappers for `ParametersProofStage`, `ClinicalDosingStage` and `PrintableReport`. `App` renders all stages inside one `<Suspense>` boundary with `StageLoadingFallback` (a "Loading stage" region).
- `KatexFormula` is a thin wrapper that lazy-loads `KatexMarkup` (the only module importing `katex`). Until KaTeX arrives it renders an empty, `aria-busy` `KatexSlot` with the same class and `data-latex`. KaTeX's CSS stays in `main.tsx` so its cascade order relative to the theme stylesheets does not change.
- Parameters & Proof and the Printable Report fetch KaTeX in parallel with their own chunk and appear only once both have arrived, so formulas never flash empty and never print empty. Clinical Dosing shows formulas only after a calculation, so it starts the KaTeX fetch without waiting for it.
- **Failed loads stay local.** A chunk that cannot be fetched (offline, or a hashed file gone after a deploy) is caught by `LoadErrorBoundary`. A stage shows `StageLoadErrorFallback` (with a Reload button), keyed to the current view so another stage can still be opened. A formula shows its LaTeX source. Without the boundaries, one failed fetch would unmount the whole app.
- **Enforced by lint**: in `src/ui/**`, static value imports of the three stage modules and of `katex` are errors (`no-restricted-imports`, next to the ADR-0008 rule). Type imports are allowed; `lazyStages.tsx` and `KatexFormula` use dynamic `import()`, which the rule does not cover. `KatexMarkup` carries the one justified disable. The trace-section collector shared by Parameters & Proof and the Printable Report (`collectProfileDerivationTraceSections`) moved into `src/pk` so neither stage imports the other.
- `tooling/chunking.ts` puts React (`react`, `react-dom`, `scheduler`) in `react-vendor`, which changes less often than app code, so browsers keep it cached across releases. *(Amended by #73.)* `src/pk` has no manual chunk: Rollup pulls everything a manual chunk's modules use into it and loads it eagerly, so a `pk-engine` chunk dragged the fitters and the Clinical Dosing calculators into the initial load. Without it, Rollup places PK code by what each chunk uses: main-thread PK code goes in the entry chunk, the fitters in the lazy `inProcessPkEngine` chunk (~40 KiB gzip), and the Clinical Dosing calculators in the lazy Clinical Dosing chunks. PK code no longer gets its own long-lived cache entry; the smaller download outweighs that.
- *(Added by #73.)* `createBrowserPkEngine` loads the in-process engine with dynamic `import()` only when `Worker` is undefined (`createLazyPkEngine`, `src/engine/lazyPkEngine.ts`). The `src/engine` barrel does not re-export `inProcessPkEngine`, so nothing on the main thread imports the fitters statically.
- `tooling/bundleBudgetPlugin.ts` fails `vite build` when the **initial JS load** (the entry chunk plus all chunks it imports statically) exceeds its gzip budget in `vite.config.ts` (250 KiB at first; 191 KiB since #73, ~6% over the 179.9 KiB measured). A static import of the fitters on the main thread would exceed it by ~40 KiB. Measuring the whole static graph, not the entry chunk alone, means moving code into another eagerly loaded chunk cannot pass the budget. The measuring logic is pure and unit-tested in `tooling/bundleBudget.ts`. CI enforces it through the existing `npm run build` step.

## Consequences

- ~~Rollup pulls unassigned dependencies of a manual chunk into it, so the Clinical Dosing calculators loaded with `pk-engine` (~18 KiB gzip) rather than lazily.~~ Resolved by #73: with no `src/pk` manual chunk they load with the Clinical Dosing stage.
- The entry chunk is 406 kB minified, under Vite's 500 kB size warning. If it grows near that, split by what is lazy-loadable, not by adding back an eager manual chunk.
- Opening Parameters & Proof or the report for the first time shows the loading fallback until both the stage chunk and KaTeX (~78 KiB gzip) arrive.
- Seam 2 UI tests call `waitForLazyContent()` (`src/test/workbenchHelpers.ts`) after actions that open a lazy stage or reveal formulas for the first time.
- Raise the budget only on purpose, and say why in the PR. Large new UI or libraries should be lazy-loaded instead.
- Vercel runs `npm run build` too, so a deploy of an over-budget commit fails the same way CI does.

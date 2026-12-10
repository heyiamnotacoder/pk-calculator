# 0009: Group `src/pk` into Domain Folders and Enforce File and Folder Size with Checks

`src/pk/` had grown to 140 files in one folder, grouped only by filename prefix (`nca*`, `michaelisMenten*`, `extravascular*`, `*Trace`). AGENTS.md already asked for files under ~400 lines, but only in prose, and five files had drifted past 400 raw lines. Prose rules depend on the author reading them; checks don't (#64, #66).

## Considered Options

- **Keep the flat folder, rely on prefixes**: No churn, but navigation and ownership stay implicit, and nothing stops the next 50 files.
- **Group by layer (`traces/`, `types/`, `fitters/`)**: Matches how files are named today, but a change to one Structural Model would touch three folders.
- **Group by domain, keep each Derivation Trace next to the model it explains (chosen)**: A change to one model family stays in one folder.

## Decision

- `src/pk/` is split into domain folders: `core/`, `profile/`, `io/`, `nca/`, `fitting/`, `kinetics/`, `feathering/`, `compartmental/`, `iv/`, `extravascular/`, `michaelisMenten/`, `modelIdentification/`, `clinicalDosing/` (plus the existing `publishedStudies/`). The README tree says what each one holds.
- `src/pk/index.ts` stays the public surface. Code outside `src/pk/` imports from the barrel, not from a domain folder.
- **Source files**: ESLint `max-lines` errors above 400 lines for non-test files under `src/`, not counting blank lines and comments.
- **Folders**: `src/folderSize.test.ts` fails when any folder under `src/` holds more than 40 files (tests included, dotfiles ignored, subfolders counted separately). Folders that predate the rule get a recorded ceiling that may only shrink. The test fails once a ceiling is no longer needed, so stale exceptions get removed. `src/ui/workbench` (74 files) was the only such folder when this was recorded. It has since been split (see "Extension: `src/ui/workbench` layout" below), so no ceilings remain.
- The ADR-0008 `no-restricted-imports` guard matches `src/pk` at any depth (`**/pk/**`), so a deep import of `identifyModels` is still blocked.

## Consequences

- The move was pure: only import paths changed, and the public surface of `src/pk/index.ts` is the same set of modules.
- **Known cross-folder cycles, inherited from the flat layout**: `compartmental/compartmentalDerivationTrace.ts` and `compartmental/curveEvaluation.ts` dispatch over the per-model folders (`iv/`, `extravascular/`, `michaelisMenten/`) that also import `compartmental/`; and `extravascular/` and `michaelisMenten/` take `summarizeTrajectoryPeak` / `PeakSummary` from `modelIdentification/routeInference.ts`. Untangling them means moving code, not files, so it is left to a later change. New code should not add more of these.
- Splitting a folder later is a mechanical `git mv` plus import rewrite; the size test says when it is due.

## Extension: `src/ui/workbench` layout

`src/ui/workbench/` was split the same way, by what changes together, but with one layer folder alongside the stage folders:

- `state/` holds every pure reducer and selector that reads or writes `WorkbenchState`: the root reducer, its slice reducers (dosing, Clinical Dosing), drafts, selectors (including the Clinical Dosing view selectors), and action persistence. AGENTS.md requires these to be pure, unit-tested modules that components only dispatch to, so they are one unit of change and test in isolation from React.
- `inputDose/`, `plotModelId/`, `parametersProof/` and `clinicalDosing/` hold the views for each `WORKBENCH_STAGE_IDS` stage, with each Seam 2 workflow test next to the stage it mainly exercises. `derivationTrace/` is the panel shared by stages 3 and 4, with its component-local reducer.
- The root keeps the shell, landing page, print report, and `modelingLabels.ts`, which stages 2–4, the print report and `ui/charts` all use.

Unlike `src/pk`, the UI has a real layer boundary (pure state vs. React views), so a layer folder here does not conflict with the domain-first choice above. **Known leftovers**: `state/` still takes a few types from view files (`ActiveTabularImport` from `inputDose/TabularImportPanel`, `WorkbenchStageId` from `WorkbenchShell`), and `parametersProof/` and `plotModelId/` import from each other. Fixing them means moving code, not files.

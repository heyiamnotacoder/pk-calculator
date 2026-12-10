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
- **Folders**: `src/folderSize.test.ts` fails when any folder under `src/` holds more than 40 files (tests included, dotfiles ignored, subfolders counted separately). Folders that predate the rule get a recorded ceiling that may only shrink. The test fails once a ceiling is no longer needed, so stale exceptions get removed. `src/ui/workbench` (74 files) is the only such folder today.
- **Layers**: the domain folders form a one-way dependency stack. Production code may import from its own folder and from lower layers only, never from a sibling in the same layer or from above:
  1. `core/`
  2. `profile/`
  3. `io/`, `nca/`
  4. `fitting/`
  5. `kinetics/`
  6. `compartmental/`
  7. `feathering/`
  8. `iv/`, `extravascular/`, `michaelisMenten/`
  9. `modelIdentification/`, `clinicalDosing/`

  The `src/pk` root (the `index.ts` barrel) sits above every layer. Tests are exempt, so they can reach up to exercise a seam. `src/pk/domainLayers.test.ts` holds this table and fails on an import that goes sideways or up, and on a domain folder that has no layer.
- The ADR-0008 `no-restricted-imports` guard matches `src/pk` at any depth (`**/pk/**`), so a deep import of `identifyModels` is still blocked.

## Consequences

- The move was pure: only import paths changed, and the public surface of `src/pk/index.ts` is the same set of modules.
- **Breaking the cycles inherited from the flat layout** (#66 follow-up) moved code, not just files:
  - The Michaelis–Menten ODE solvers (`michaelisMentenIvOde.ts`, `michaelisMentenExtravascularOde.ts`) moved down into `kinetics/`, next to the closed-form linear basis, so `compartmental/curveEvaluation.ts` no longer reaches up into `michaelisMenten/`. This is why `kinetics/` sits above `fitting/`: the solvers use its RK4 integrator.
  - `buildCompartmentalDerivationTrace` no longer dispatches over each model's trace steps. It takes a `buildModelSteps` callback, and each fitter in `iv/`, `extravascular/` and `michaelisMenten/` passes its own step builder. `compartmental/` builds only the parts every Structural Model Proof shares: the dose scale, the precision step and the section.
  - `summarizeTrajectoryPeak`, `PeakSummary` and `TrajectoryShape` moved from `modelIdentification/` into `profile/trajectoryPeak.ts`: they summarise observed points and depend on nothing above `profile/`.
- An inverted callback costs each fitter a few lines of wiring, but adding a Structural Model now touches only its own folder and the layer above it.
- Splitting a folder later is a mechanical `git mv` plus import rewrite; the size test says when it is due.

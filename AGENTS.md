## Global Rules
- Never accidentally delete any infrastructure, before deleting always think can this deletion recoverable? If NO ask user for advide.
- Always build code cleanly, modularly, and with proper architecture and separation of concerns. Never simply bolt on a feature because I asked for it. If you can’t find an easy way to build it naturally, and you'd recommend a refactor to make the whole thing cleanly, stop your work ahead of time and say so.
- Before implementing any un-specced future milestone in `docs/roadmap.md` (V3 PopPK & Virtual Trial Simulation, V4 Bayesian Precision Dosing, V5 PBPK), always run `/grill-with-docs` first to lock down requirements, glossary terms, and ADRs.
- Keep repository docs in sync in the same PR whenever a change affects them: update `docs/roadmap.md` and `README.md` when a milestone slice, Structural Model, preset, or user-facing capability ships; `.agents/rules/frontend-design-system.md` when UI layout, primitives, or flows change; `GLOSSARY.md` when domain vocabulary changes; `docs/adr/` when an architectural decision is added, extended, or superseded; `src/pk/publishedStudies/PROVENANCE.md` when benchmark CSV fixtures change; and `docs/release-process.md` when CI or branching workflows change.
- Branching & release model: target all day-to-day feature/fix PRs at `main` (never directly at `production`). `production` is the live Vercel branch and is updated only via versioned promotion PRs from `main` (or `hotfix/*`) using merge commits. See `docs/release-process.md`.

## Code Structure Rules
- UI state changes go in a pure, unit-tested reducer module; components only dispatch actions. Never add handlers that do `setState({ ...state, ... })` from a captured `state`.
- Store each fact once. Never keep two copies of the same data in sync by hand, and never store a value that can be derived (e.g. an observation's `active` flag). Derive it with a selector.
- Before writing a validation, filter or predicate, search `src/pk/` for an existing one and reuse it.
- If a component needs more than ~8 props, group them (a controller object or `dispatch`) instead of adding another callback.
- If a file goes past ~400 lines, split it by responsibility before adding more. Enforced by ESLint `max-lines` (400, blank lines and comments excluded, tests exempt) in `eslint.config.js`.
- Keep each folder under `src/` at or under 40 files; split it by domain before it grows past that (e.g. `src/pk/<domain>/`, re-exported from `src/pk/index.ts`). Enforced by `src/folderSize.test.ts`; folders that predate the rule have a shrink-only ceiling there.
- Parsers for standard formats (CSV and so on) must handle the format's edge cases (quoted delimiters and newlines), each covered by a test.
- One behaviour per test (`it` block) for Seam 1 / pure unit tests; Seam 2 UI tests may cover one coherent user workflow per `it` block.
- Expensive PK work (Structural Model identification, and any fitter or simulator measured above ~50 ms) runs only through the `PkEngine` seam in `src/engine/`, never synchronously in a component or `useMemo`. Enforced by `no-restricted-imports` in `eslint.config.js` (blocks `identifyModels` from `src/pk` at any depth, and `runModelingRequest`, `createInProcessPkEngine`, in `src/ui`); add new expensive entry points to that rule (ADR-0008).
- `src/pk/` domain folders form a one-way layer stack (ADR-0009): production code imports only from its own folder or a lower layer. A new domain folder needs a layer in `src/pk/domainLayers.test.ts`, which enforces this; break a would-be cycle by moving the shared piece down or passing a callback, never by importing sideways or up.
- After structural changes, run [`deslop-please`](https://github.com/deterministic-machines/deslop-please) (`deslop-please --lang ts`) to spot module cycles, field leaks and shallow modules that the checks above miss. Treat it as advice, not a gate: fix findings that point at a real design problem, from first principles rather than by moving code around to hide them, and ignore the rest (`wide-directory` is mostly noise here because tests sit next to the code).
- New action types must be classified in exhaustive `Record<WorkbenchAction['type'], …>` tables (`CLEARS_ACTIVE_PRESET`, `PROFILE_PERSISTENCE_BY_ACTION`), never in hand-written allow/deny lists of action names. (Checked in review: a lint rule can't reliably spot such lists.)
- Keep the initial JS load (entry chunk plus its static imports) within the gzip budget in `vite.config.ts`: lazy-load heavy stages and libraries (`src/ui/lazyStages.tsx`, `KatexFormula`) instead of raising it. Enforced by `tooling/bundleBudgetPlugin.ts`, which fails `npm run build`, and by `no-restricted-imports` in `eslint.config.js` (static value imports of the lazy stages or `katex` in `src/ui`) (ADR-0010).
- Prefer a failing check (type, lint rule, or test) over a prose rule. When you add a rule to this file, add the check that enforces it, or say why it can't be checked.

## Suggestion
- For web searches and scraping live public sites, use Firecrawl MCP (`firecrawl-local` with `FIRECRAWL_CLOUD=search`: scrapes/crawls run locally for 0 credits, web searches use cloud).
- write/design tests first then write code. Dont spam tests -- use them for important things. use typesafety (typechecks, lints).
- write with test driven devlopment intent (in red-green-refactor manner).
- ask user in a new directory if he wants to make a claude.md after completing initial/first task.
- when we start a new project/add a new feature: discuss the best suited architecture for that feature/project first. 
- when you add a new feature/commit any change in codebase follow this workflow (create a PR -> use code review on that PR -> fix -> merge).
- writing test: end to end test are good but they slow down the whole process, so try to write few of them and write contained partial test which help in testing the code that is relavant.
- use docling when you have to read more than 100 pages or 5 pdfs. Use mps (docling convert "$@" --to md --device mps), disable ocr for digital pdfs (--no-ocr). use created markdown for further references.
- during SRMA if you are doing full text screening convert pdf with pymupdf4llm first.

## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues (`heyiamnotacoder/pk-calculator`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role triage vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root, created lazily). See `docs/agents/domain.md`.

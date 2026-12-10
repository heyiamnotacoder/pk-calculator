# Branching, CI/CD & Release Process

## Branch Model

| Branch | Purpose | Vercel Environment | Protection Rules |
| --- | --- | --- | --- |
| `feat/*`, `fix/*`, `chore/*` | Active feature and bugfix work | Preview URL (per PR) | Open PR into `main` |
| `main` | Integration branch for ongoing development (V2–V5) | Preview URL (staging) | PR required, CI green (`Typecheck, Lint, Test & Build`), no force-push or deletion |
| `production` | Live production release branch | **Production** (`pk-calculator-five.vercel.app`) | PR required, only from `main` or `hotfix/*`, CI + `Verify Production PR Source` green, merge commit only (no squash), no force-push or deletion |

## Daily Development Flow

1. Branch off `main` (`feat/...`, `fix/...`, `chore/...`).
2. Open a Pull Request into `main`.
3. CI (`Typecheck, Lint, Test & Build`, pinned to `ubuntu-24.04`) and Vercel Preview run automatically:
   - Docs-only PRs and pushes on `main` (`docs/**` non-code assets, Markdown, `LICENSE`, `CITATION.cff`, and `.github/` templates) take the fast path and pass without running build, Vitest, or Playwright.
   - Code PRs (and all `production` pushes/PRs) run **Typecheck & Lint**, **4-way sharded Vitest** (`node` + `ui` projects), and **Build & Browser Smoke Tests** (with version-keyed Playwright Chromium headless shell caching) in parallel before the required `Typecheck, Lint, Test & Build` gate aggregates results.
   - **Initial JS budget:** the production build step fails when the entry chunk plus its static imports exceeds the gzip budget set in `vite.config.ts` (`bundleBudget`, ADR-0010). The build log prints the measured size. Vercel runs the same `npm run build`, so Preview and Production deployments of an over-budget commit fail too. Fix a failure by lazy-loading the new code; raise the budget only deliberately, with the reason in the PR.
4. Review, fix, and squash-merge into `main`.
5. Merging to `main` updates the staging Preview deployment without affecting live production.

## Promoting a Version to Production

### Option A — Local CLI / GitHub UI PR (Triggers Checks Immediately)

1. Bump `package.json` on a release prep PR into `main` (e.g. `npm version minor --no-git-tag-version`) and merge once CI is green.
2. Open the promotion PR from `main` → `production`:
   ```bash
   gh pr create --base production --head main --title "release: v$(jq -r .version package.json)" --fill
   ```
3. Wait for `Typecheck, Lint, Test & Build` and `Verify Production PR Source` to pass, then merge using **Create a merge commit** (never squash-merge `main` into `production`).
4. Merging to `production` automatically:
   - Deploys live on Vercel (`pk-calculator-five.vercel.app`).
   - Runs `.github/workflows/tag-release.yml` to atomically create tag `vX.Y.Z` and publish a GitHub Release with auto-generated release notes (skipped gracefully if `vX.Y.Z` is already published).

### Option B — GitHub Actions Workflow (`Promote to Production`)

1. **Bump version (optional):** Go to **Actions → Promote to Production → Run workflow**, choose `version_bump` (`patch`/`minor`/`major`) or `custom_version` (e.g. `1.0.0`, `2.0.0`), and merge the resulting `release/vX.Y.Z` → `main` PR.
2. **Promote `main` → `production`:** Re-run **Promote to Production** with `version_bump: none` to open (or update) the `main` → `production` PR with a generated commit summary.
3. **Repository prerequisites for Actions PR creation:**
   - **Settings → Actions → General → Workflow permissions**: *Allow GitHub Actions to create and approve pull requests* must be enabled.
   - **Triggering checks on bot-opened PRs**: GitHub suppresses `pull_request` workflows triggered by the default `GITHUB_TOKEN`. Either close & reopen the bot-created PR once to kick off `CI` and `Production Gate`, or add an optional fine-grained PAT named `RELEASE_TOKEN` (with `Contents: Read & Write` and `Pull requests: Read & Write` on this repo) so checks trigger automatically.

## Emergency Hotfixes

1. Branch `hotfix/<short-name>` off `production`.
2. Open a PR `hotfix/<short-name>` → `production` (`Verify Production PR Source` allows `hotfix/*`).
3. After merging to `production`, open a follow-up PR `production` → `main` (or cherry-pick to `main`) so the fix is not lost on the next release.

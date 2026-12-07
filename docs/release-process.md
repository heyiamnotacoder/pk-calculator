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
3. CI (`Typecheck, Lint, Test & Build`) and Vercel Preview run automatically.
4. Review, fix, and squash-merge into `main`.
5. Pushing/merging to `main` updates the staging Preview deployment without affecting live production.

## Promoting a Version to Production

### Option A — One-Click Workflow (Recommended)

1. **Bump version (when cutting a new release version):**
   - Go to **GitHub → Actions → Promote to Production → Run workflow**.
   - Choose `version_bump` (`patch`, `minor`, `major`) or enter `custom_version` (e.g. `1.0.0`, `2.0.0`).
   - This opens a `release/vX.Y.Z` → `main` PR bumping `package.json` and `package-lock.json`.
   - Wait for CI and merge it into `main`.
2. **Promote `main` → `production`:**
   - Run **Actions → Promote to Production** with `version_bump: none` (and empty `custom_version`).
   - This opens (or updates) a `main` → `production` PR listing every commit ahead of `production`.
   - Once `Typecheck, Lint, Test & Build` and `Verify Production PR Source` pass, merge using **Create a merge commit**.
3. **Automatic live deploy & GitHub Release:**
   - Merging to `production` triggers Vercel to deploy live to `pk-calculator-five.vercel.app`.
   - `.github/workflows/tag-release.yml` automatically creates annotated tag `vX.Y.Z` and publishes a GitHub Release with auto-generated release notes (if `vX.Y.Z` does not already exist).

### Option B — Manual Promotion PR

1. Open a Pull Request with base `production` and compare `main`.
2. Wait for `Typecheck, Lint, Test & Build` and `Verify Production PR Source` to pass.
3. Merge using **Create a merge commit** (never squash-merge `main` into `production`, so git history stays aligned).

## Emergency Hotfixes

1. Branch `hotfix/<short-name>` off `production`.
2. Open a PR `hotfix/<short-name>` → `production` (`Verify Production PR Source` allows `hotfix/*`).
3. After merging to `production`, open a follow-up PR `production` → `main` (or cherry-pick to `main`) so the fix is not lost on the next release.

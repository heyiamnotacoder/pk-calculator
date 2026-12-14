# PK Calculator

[![Live App](https://img.shields.io/badge/Live%20App-Vercel-000000?logo=vercel&logoColor=white)](https://pk-calculator-five.vercel.app)
[![CI](https://github.com/heyiamnotacoder/pk-calculator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/heyiamnotacoder/pk-calculator/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

**A zero-backend, deterministic browser workbench for single-profile Non-Compartmental Analysis (NCA), automatic structural model identification, transparent KaTeX mathematical derivations, and target-based clinical dosing.**

Live app: **[pk-calculator-five.vercel.app](https://pk-calculator-five.vercel.app)**

> **Educational & Clinical Decision-Support Notice:** PK Calculator is an educational and clinical decision-support tool, not a substitute for clinical judgment, therapeutic drug monitoring (TDM), or institution-approved dosing protocols. Always verify patient-specific organ function, drug interactions, salt/formulation factors, and assay timing before prescribing.

---

## Why PK Calculator?

Most pharmacokinetic tools force a trade-off between expensive commercial desktop suites (Phoenix WinNonlin, Monolix/PKanalix), code-first R/Julia scripting stacks (`PKNCA`, `nlmixr2`, `NeoPKPD`), legacy Excel macros (`PKSolver`), or narrow single-formula bedside calculators.

PK Calculator brings the full single-profile analytical workflow into a fast, client-side web application:

- **100% client-side & deterministic:** All numerical computations run locally in TypeScript inside the browser—no backend server, no cloud upload of patient or study concentrations, and no stochastic initial guesses. Toggling an outlier or overriding a terminal-phase point updates every plot, fit, parameter, and proof instantaneously.
- **Two-stage deterministic fitting:** Structural models are initialized via **Feathering** (method of residuals anchored by the WinNonlin adjusted-$R^2$ terminal-phase rule) and refined with weighted **Levenberg–Marquardt** nonlinear least-squares ($1/C^2$ default; $1/C$ and uniform $1$ selectable), plus fixed-step **RK4 ODE integration** for nonlinear Michaelis–Menten elimination.
- **Automatic route & model identification:** Paste a concentration–time table with dose and units; the engine infers the Administration Route (IV Bolus, IV Infusion with estimated $T_{\text{inf}}$, or Extravascular with auto-screened absorption lag time $t_{\text{lag}}$), ranks candidate structural models by $AIC_c$ with identifiability guardrails, and flags convex semi-log curvature indicating capacity-limited elimination.
- **Transparent "Show Your Work" proofs:** Every NCA metric, Feathering peeling line, $AIC_c$ model verdict, and dosing recommendation includes a deterministic **Derivation Trace** rendered in KaTeX with formulas, substituted numbers, intermediate regressions, and explicit assumptions.

---

## Workflow Overview

The landing page provides two entry paths—**Analyze a Concentration–Time Profile** (the 4-stage workbench) and **Direct Clinical Dosing** (jump straight into standalone target-to-dose calculations without raw observations):

| Stage | Purpose | Key Capabilities |
| :--- | :--- | :--- |
| **1. Input & Dose** | Ingest and validate a Concentration–Time Profile | 3-mode Dose switcher (**Single Dose** default, **Steady-State Interval** over $[0, \tau]$, and **Multiple Doses / Dosing History** with quick-repeat schedule generator and editable Dosing Event table), pill-switched Observations pane (`Manual Entry`, `Upload CSV/TSV`, `Paste Data`, `Presets` with live editable table underneath), quote-aware CSV/TSV & NONMEM (`AMT`/`DOSE`/`II`/`ADDL`/`SS`) import, 14 built-in textbook verification presets (grouped into V1 Single-Dose, V2 Higher-Order & Lag Time, and V2 Multi-Dose & Steady State), unit normalization (`min`/`h`/`day`; `ng/mL`, `µg/mL`, `mg/L`, `µg/L`, `nmol/L`; `µg`, `mg`, `g`, `mg/kg`, `µg/kg`), optional body weight for weight-based doses, and per-interval **BLQ Policy** (`regulatory` default vs. `omit-all`). |
| **2. Plot & Model ID** | Visualize curves and identify the structural model | Synchronized interactive **Linear** and **Semi-Log** D3/SVG plots (with vertical dashed `D1`, `D2`, … **Dosing Event** markers for Dosing History and $[0, \tau]$ X-axis anchoring for Steady-State Interval), click-to-exclude Observations, manual Terminal Phase overrides, single-dose, steady-state & first-interval Dosing History Feathering tangent overlays, continuous superposed Dosing History fitted curves (bolus jumps, infusion ramps), **Residual Diagnostics** (% Prediction Error vs. Time and vs. Predicted Concentration), within-interval automatic Route & $T_{\text{inf}}$ inference, post-plot controls (Route, $T_{\text{inf}}$, bioavailability $F$, flip-flop kinetics, $t_{\text{lag}}$ mode, weighting scheme), and $AIC_c$ candidate comparison table. |
| **3. Parameters & Proof** | Inspect regulatory NCA, compartmental fits, and math | Single-dose and **Multi-Dose / Steady-State Interval NCA** (`Linear-Up / Log-Down` default or pure `Linear` trapezoidal) with dosing-interval selector, steady-state-guarded $CL_{ss}$, observed Accumulation Ratios ($R_{\text{ac}}$), active-interval AUC plot shading, collapsible **Trapezoidal Audit** table, **Compartmental Model Schematic** diagram, fitted parameters with SE, %CV, and 95% CI, explicit Apparent Parameters ($CL/F$, $V_d/F$) when $F$ is unknown, and expandable **KaTeX Derivation Traces**. |
| **4. Clinical Dosing** | Design target-based dosage regimens | **Linked** (auto-populated from the fitted profile) or **Standalone** Target-to-Dose queries for both **Linear PK** (Target $C_{ss,\text{avg}}$, Peak/Trough window, Dose Adjustment; intermittent or continuous IV infusion) and **Michaelis–Menten PK** (Target $C_{ss}$ with salt factor $S$ and $F$, Ludden two-point steady-state estimator, manual $V_{\max}$/$K_m$, saturation sensitivity alerts, $t_{90\%}$, and RK4 multi-dose simulation) with a live **Regimen Preview Plot**. |

---

## Implemented Pharmacokinetic Engine

### Non-Compartmental Analysis (NCA)

- **Single-Dose Metrics:** $C_{\max}$, $T_{\max}$, $C_{\text{last}}$, $T_{\text{last}}$, $AUC_{0\to t}$, $AUC_{0\to\infty}$, $\%AUC_{\text{extrap}}$ (with $>20\%$ regulatory warning), $AUMC_{0\to t}$, $AUMC_{0\to\infty}$, $MRT$ (with $T_{\text{inf}}/2$ infusion adjustment), $\lambda_z$, $t_{1/2}$, $CL$ (or $CL/F$), $V_z$ (or $V_z/F$), $V_{ss}$ (IV profiles), and IV-bolus $C_0$ back-extrapolation.
- **Multi-Dose & Steady-State Interval Metrics:** Automatic interval partitioning defaulting to the last well-sampled interval ($\ge 3$ active Observations) with an interactive interval selector, $AUC_{0\to\tau}$ (exact $\tau$ observation, washout interpolation, or $\lambda_z$ extrapolation with missing-$\lambda_z$ warning), $C_{\max}$, relative $T_{\max}$, $C_{\min}$, $C_{\text{trough}}$, $C_{\text{avg}} = AUC_{0\to\tau}/\tau$, $\%PTF$, $\text{Swing}$, steady-state-guarded $CL_{ss}$ / $CL_{ss}/F$ and $V_{z,ss}$ ($\ge 5\,t_{1/2}$ auto-confirmation or explicit user confirmation toggle), and Dose 1 vs. later-interval observed Accumulation Ratios ($R_{\text{ac},AUC}$ and $R_{\text{ac},C_{\max}}$).
- **Terminal Phase selection:** Automated WinNonlin-style adjusted-$R^2$ selection requiring $\ge 3$ positive post-$C_{\max}$ Observations, with one-click manual point overrides.
- **Trapezoidal integration:** Regulatory **Linear-Up / Log-Down** default and pure **Linear Trapezoidal** mode, backed by a segment-by-segment audit table and active-interval linear AUC shading.

### Structural Models (14 Implemented Candidates)

| Administration Route | Linear Structural Models | Non-Linear Structural Models (RK4 ODE) |
| :--- | :--- | :--- |
| **IV Bolus** | 1-Compartment, 2-Compartment, 3-Compartment | 1-Compartment Michaelis–Menten |
| **IV Infusion** | 1-Compartment, 2-Compartment, 3-Compartment | 1-Compartment Michaelis–Menten |
| **Extravascular (Oral / IM)** | 1-Compartment ($\pm t_{\text{lag}}$), 2-Compartment ($\pm t_{\text{lag}}$) | 1-Compartment Michaelis–Menten ($\pm t_{\text{lag}}$) |

- **Identifiability guardrails:** Candidate models enforce positive micro-constants, rate-constant separation checks, non-singular Jacobian inversion, and parameter precision bounds ($\%CV \le 100\%$) before winning $AIC_c$ ranking.
- **Dosing regimens:** Every linear Structural Model is fitted under a Single Dose, a closed-form Steady-State Interval $[0, \tau]$, or exact superposition over a Dosing History ($C(t) = \sum_{t_j < t} \frac{D_j}{D_1} C_{\text{unit}}(t - t_j)$, per-event $T_{\text{inf}}$). Dosing History Stage 1 peels the first interval when it has $\ge 3$ quantifiable Observations, otherwise seeds deterministically from Terminal Phase $\lambda_z$ plus QR projection over fixed rate grids. 1-Compartment Michaelis–Menten (all routes, $\pm t_{\text{lag}}$) is fitted over a Dosing History by piecewise RK4 integration across Dosing Events (no superposition) and over a Steady-State Interval by saturation-constrained periodic Newton shooting ($C(\tau) = C(0)$, $V_{\max} > F D / \tau$; a fit pinned at the saturation boundary is flagged unidentifiable).
- **Absorption lag time ($t_{\text{lag}}$):** Automatically screened when post-dose pre-$T_{\max}$ BLQ/zero observations or delayed rising onset are detected, and manually controllable via a post-plot toggle (`auto`, `include`, `exclude`).

---

## Reproducible Exports & Persistence

- **Plot exports:** Standalone vector **SVG** and high-DPI **PNG** images synchronized with the active Canopy dark or Canopy light theme.
- **Parameter CSV:** Download structured NCA and compartmental parameter tables, including the Dosing Mode, Steady-State Interval $\tau$ or per-event Dosing History, the active Multi-Dose NCA interval and its metrics, and higher-order / $t_{\text{lag}}$ parameters.
- **Workspace JSON Snapshot:** Export and re-import the complete profile (Dosing Mode, Steady-State Interval, Dosing Events, Lag Time mode), overrides (Structural Model, active NCA interval), weighting, and analysis settings for reproducible sharing. Snapshots use `schemaVersion: 2`; V1 (`schemaVersion: 1`) snapshots still load and are migrated automatically.
- **Print / PDF Report:** Print-optimized summary report including profile metadata, a Profile Dosing section for multi-dose profiles (Dosing Mode, $\tau$, Dosing History table), single- or Multi-Dose NCA metrics, model parameters, and derivations.
- **SVG/PNG plots** keep Dosing Event markers, active-interval AUC shading and Feathering overlays, with theme tokens resolved to literal colours.
- **Local persistence:** Active workspace state is automatically saved in browser `localStorage`.

---

## Verification & Published-Study Benchmarks

The numerical engine and end-to-end UI workflows are verified against both analytical presets and openly published clinical/pharmacometrics datasets:

- **14 built-in textbook verification presets** (`src/pk/profile/presets.ts`, `multiDosePresets.ts`): 1-Comp IV Bolus, 2-Comp IV Bolus, 3-Comp IV Bolus, 1-Comp IV Infusion, 2-Comp IV Infusion, 3-Comp IV Infusion, 1-Comp Oral, 2-Comp Oral, Delayed-Absorption Oral ($+t_{\text{lag}}$), Steady-State Interval ($[0, \tau]$ Oral), Multi-Dose Dosing History (Loading + Maintenance Oral), 1-Comp Michaelis–Menten, Multi-Dose Michaelis–Menten (IV Loading + Maintenance), and Steady-State Michaelis–Menten ($[0, \tau]$ Oral).
- **6 published-study CSV benchmarks** (documented in [src/pk/publishedStudies/PROVENANCE.md](src/pk/publishedStudies/PROVENANCE.md)):
  - Schoemaker et al. (2019), *CPT: Pharmacometrics & Systems Pharmacology* (`nlmixr2data` ACOP 2016 benchmarks: 1-Comp IV Bolus, 1-Comp IV Infusion, 1-Comp Michaelis–Menten)
  - Kwan et al. (1976), *J Pharmacokinet Biopharm* / R `datasets::Indometh` (2-Comp IV Bolus Indomethacin)
  - Boeckmann, Sheiner & Beal (1994) / R `datasets::Theoph` (1-Comp Oral Theophylline)
  - Martin et al. (1977) & Ludden et al. (1977) (Nonlinear Phenytoin reference curve & two-point steady-state dosing)

---

## Getting Started

### Prerequisites

- **Node.js 22+** and **npm**

### Local Development

```bash
git clone https://github.com/heyiamnotacoder/pk-calculator.git
cd pk-calculator
npm ci
npm run dev
```

Open the local Vite URL printed in the terminal (typically `http://localhost:5173`).

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Vite development server with hot module replacement. |
| `npm run typecheck` | Run TypeScript strict type checking (`tsc --noEmit`). |
| `npm run lint` | Run ESLint across the repository. |
| `npm test` | Run all Vitest unit, numerical, and UI component tests once. |
| `npm run test:watch` | Run Vitest in watch mode. |
| `npm run test:e2e` | Run Playwright end-to-end browser smoke tests (`npx playwright install chromium` first if needed). |
| `npm run build` | Build the production static bundle into `dist/`; fails if the initial JS load exceeds its gzip budget (ADR-0010). |
| `npm run preview` | Preview the production build locally. |

---

## Architecture & Tech Stack

- **Core Stack:** React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, Lucide icons, KaTeX, and D3 scales (`d3-scale`, `d3-shape`, `d3-array`, `d3-format`) rendering accessible React SVG plots.
- **Typography & Themes:** Canopy identity (ADR-0011): bundled local `Space Grotesk` (headings), `Manrope` (body) and `JetBrains Mono` (numbers), dark by default with a Canopy light theme.
- **Testing:** Vitest + React Testing Library for numerical and reducer/UI tests; Playwright for browser smoke tests.

```text
src/
├── pk/              # Pure deterministic PK engine; index.ts is its public surface
│   │                    # Domain folders, lowest layer first: code imports only from folders above it in this list (ADR-0009)
│   ├── core/            # Shared types, units, numeric formatting, Derivation Trace types
│   ├── profile/         # Observations, observed peak, Dosing History, BLQ, Profile validation, presets
│   ├── io/              # Delimited/tabular import and column mapping
│   ├── nca/             # Non-Compartmental Analysis (single-dose, multi-dose, steady state), terminal phase
│   ├── fitting/         # Levenberg–Marquardt, linear algebra, RK4, statistics, model diagnostics
│   ├── kinetics/        # Closed-form linear PK basis, dosing regimens (steady state, Dosing History superposition), Michaelis–Menten ODEs (single dose, piecewise Dosing History, periodic shooting)
│   ├── compartmental/   # Shared Structural Model types, parameters, curve evaluation, traces
│   ├── feathering/      # Feathering / double feathering seeds, Dosing History Stage 1 (QR), and their traces
│   ├── iv/              # 1/2/3-Comp IV Bolus and IV Infusion Structural Models
│   ├── extravascular/   # 1/2-Comp extravascular Structural Models (with and without lag time)
│   ├── michaelisMenten/ # Michaelis–Menten seeds, fitters and traces
│   ├── modelIdentification/ # Route inference, lag detection, candidate ranking
│   ├── clinicalDosing/  # Linear and Michaelis–Menten Clinical Dosing and regimen simulation
│   └── publishedStudies/  # Published benchmark CSV fixtures & provenance
├── engine/          # PkEngine seam: runs Structural Model fitting in a Web Worker (ADR-0008)
├── ui/
│   ├── charts/      # D3/SVG concentration–time plots, residuals, regimen preview, model schematics
│   ├── components/  # Reusable Material 3 Expressive UI primitives
│   ├── math/        # KaTeX formula renderer (KaTeX loads on demand)
│   ├── modeling/    # usePkModeling hook, async fit-result reducer, fitting status views
│   ├── theme/       # Design tokens, Light/Dark ThemeProvider, print stylesheet
│   └── workbench/   # Workbench shell, landing page, print report, shared modeling labels, and the 4 stages
│       ├── state/           # Pure workbench state, root and slice reducers, drafts, selectors (incl. Clinical Dosing view selectors), persistence
│       ├── inputDose/       # Stage 1: Observations input, tabular import, presets, Dosing History
│       ├── plotModelId/     # Stage 2: plots, Structural Model identification, post-plot route controls
│       ├── parametersProof/ # Stage 3: NCA summary, compartmental parameters, trapezoidal audit
│       ├── derivationTrace/ # KaTeX Derivation Trace panel shared by stages 3 and 4
│       └── clinicalDosing/  # Stage 4: linear and Michaelis–Menten Clinical Dosing views
├── export/          # SVG/PNG plot export, CSV export, JSON workspace snapshots
└── storage/         # Browser localStorage persistence
e2e/                 # Playwright end-to-end smoke suite
tooling/             # Build tooling: manual chunk rules and the initial JS budget plugin
docs/                # Architecture Decision Records (ADRs), roadmap, release process
```

### Project Documentation

- [GLOSSARY.md](GLOSSARY.md) — Canonical pharmacokinetic domain language used across code and UI.
- [docs/roadmap.md](docs/roadmap.md) — Multi-milestone roadmap (V1–V5).
- [docs/release-process.md](docs/release-process.md) — Branching model (`main` → `production`), CI checks, and Vercel release workflow.
- [docs/adr/](docs/adr/) — Architecture Decision Records covering the client-side TS engine, two-stage fitting, design tokens, higher-order compartments, multi-dose modeling, off-main-thread fitting in a Web Worker, the `src/pk` domain-folder layout with its file and folder size checks, code splitting with the initial JS budget, and the Canopy visual identity.

---

## Roadmap

PK Calculator is being built iteratively across five milestones (see [docs/roadmap.md](docs/roadmap.md) for full details):

- **V1 — Deterministic Single-Profile PK Workbench** *(Complete)*: Single-dose ingestion, NCA, 1-/2-comp linear & Michaelis–Menten fitting, KaTeX proofs, clinical dosing, and reproducible exports.
- **V2 — Higher-Order Compartments & Multi-Dose Curves** *(Complete)*: 2-Compartment Extravascular, Absorption Lag Time ($t_{\text{lag}}$), 3-Compartment IV models (provisional 3-Compartment Extravascular dropped per ADR-0007 empirical gate), multi-dose profile schema / 3-mode Dose UX / NONMEM CSV import / Dosing Event plot markers, Multi-Dose & Steady-State Interval NCA ($AUC_{0\to\tau}$, $\%PTF$, Swing, guarded $CL_{ss}$, $R_{\text{ac}}$), within-interval route inference + closed-form Steady-State Interval linear modeling & Feathering, exact Dosing History linear superposition with deterministic QR Stage 1 seeding, multi-dose / steady-state Michaelis–Menten fitting (piecewise RK4 and periodic Newton shooting), and V2 exports (CSV, V1→V2 JSON snapshot migration, SVG/PNG, Print/PDF), grouped presets and a V2 Playwright smoke suite are implemented.
- **Post-V2 — Validation Benchmark & Research Publication** *(Planned)*: Stable `v2.0.0` release & Zenodo DOI archive, head-to-head numerical validation benchmark against reference PK engines (`PKNCA`, `nlmixr2`, Phoenix WinNonlin), and peer-reviewed software/validation publication.
- **V3 — PopPK & Virtual Trial Simulation** *(Planned)*: Nonlinear mixed-effects modeling ($\theta, \omega^2, \sigma^2$, covariates) and Monte Carlo Virtual Trial / PTA simulation.
- **V4 — Bayesian Precision Dosing (MAP-Bayesian TDM)** *(Planned)*: Individualized MAP estimation from population priors and sparse TDM observations.
- **V5 — PBPK Modeling** *(Planned)*: Multi-organ physiologically-based PK ODE models with pluggable compute engine support.

---

## Contributing

Contributions, bug reports, and pharmacokinetic verification benchmarks are welcome.

1. Open an issue or check existing tracked work in [GitHub Issues](https://github.com/heyiamnotacoder/pk-calculator/issues).
2. Branch off `main` and open a Pull Request targeting `main` (see [docs/release-process.md](docs/release-process.md) for the branching and CI workflow).
3. Ensure `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` pass before requesting review.

---

## Citation

If you use PK Calculator in academic work, clinical education, or research, please cite it via GitHub's **"Cite this repository"** menu or [CITATION.cff](CITATION.cff):

```bibtex
@software{pk_calculator,
  author  = {Dhruvik},
  title   = {{PK Calculator}},
  url     = {https://github.com/heyiamnotacoder/pk-calculator},
  version = {0.2.0},
  year    = {2026},
  license = {Apache-2.0}
}
```

---

## License

Copyright 2026 Dhruvik.

Licensed under the **Apache License, Version 2.0** (see [LICENSE](LICENSE) and [NOTICE](NOTICE)). You may freely use, modify, redistribute, and publish works based on this software in accordance with the Apache-2.0 license terms. Published pharmacokinetic verification datasets in `src/pk/publishedStudies/` retain their primary scholarly attributions documented in [PROVENANCE.md](src/pk/publishedStudies/PROVENANCE.md).

# PK Calculator Roadmap

> **Rule for all un-specced future milestones (V3–V5):** Before writing any spec, tickets, or code for a future milestone below, always run `/grill-with-docs` first to stress-test requirements, sharpen domain terms in `GLOSSARY.md`, and record any qualifying ADRs in `docs/adr/`. (V2 was specced in Issue #37 with ADRs 0006–0007.)

## V1 — Deterministic Single-Profile PK Workbench *(Complete — Spec: Issue #1)*

- Single-dose Concentration–Time Profile ingestion (CSV upload, spreadsheet paste, manual table, initial 5 built-in verification presets) with regulatory BLQ Policy and explicit unit normalization.
- Minimal upfront gate (Observations, Dose, Units, optional Body Weight if weight-based) with post-plot automatic Administration Route & $T_{\text{inf}}$ inference and optional post-plot bioavailability ($F$).
- Regulatory-grade NCA (Linear-Up / Log-Down default + Linear Trapezoidal) and two-stage deterministic modeling (Feathering → weighted Levenberg–Marquardt + RK4 Michaelis–Menten ODEs).
- Interactive Material Design 3 + D3/SVG workbench with KaTeX Derivation Trace, linked + standalone Target-to-Dose Clinical Dosing, and reproducible SVG/PNG/CSV/PDF/JSON snapshot export.

## V2 — Multi-Dose Curves & Higher-Order Compartments *(In Progress — Spec: Issue #37)*

### Completed on `main`
- **2-Compartment Extravascular Structural Model (#38):** Double Feathering, weighted LM refinement, $V_2/Q$ micro/physiological parameters, Derivation Trace, and 2-Comp Oral preset.
- **Absorption Lag Time ($t_{\text{lag}}$) for Extravascular models (#39):** Auto-detection on delayed-onset/pre-$T_{\max}$ BLQ profiles, post-plot `auto`/`include`/`exclude` toggle, and Delayed-Absorption Oral preset.
- **3-Compartment Linear Structural Models for IV Bolus & IV Infusion (#40):** Tri-exponential Feathering, weighted LM, $C/\gamma/V_3/Q_3$ parameters, Derivation Trace, and 3-Comp IV Bolus, 2-Comp IV Infusion, and 3-Comp IV Infusion presets (10 built-in verification presets total).
- **ADR-0007 3-Compartment Extravascular Verification Gate (#41):** Empirical 14–18 Observation deterministic benchmark completed (with and without $t_{\text{lag}}$); 3-Compartment Extravascular cleanly dropped from the V2 single-profile catalog after failing noisy singular-Jacobian ($k_a \to \alpha$ boundary collapse) and $AIC_c$ criteria (deferred to V3 PopPK), with empirical evidence recorded in ADR-0007 and lossless publication archive in [`docs/validation/3comp-extravascular-identifiability-study.md`](validation/3comp-extravascular-identifiability-study.md).
- **Multi-Dose Profile Schema, 3-Mode Dose Input UX, NONMEM CSV Import & Plot Event Markers (#42):** `dosingMode` (`single` | `steady-state-interval` | `dosing-history`), lossless V1→V2 migration, ADR-0006 multi-dose gate & per-interval BLQ normalization (pre-dose troughs $C(t^-)$, pre-first-dose carryover warnings, $[0, \tau]$ steady-state bounds), 3-mode Dose switcher with quick-repeat schedule builder & editable Dosing Event table, NONMEM `AMT`/`DOSE`/`II`/`ADDL`/`SS` CSV/paste import, and vertical dashed `D1`, `D2`, … Dosing Event plot markers + $[0, \tau]$ Steady-State X-axis anchoring.
- **Multi-Dose & Steady-State Interval NCA (#43):** Automatic dosing-interval partitioning & last well-sampled interval ($\ge 3$ active Observations) default with pure-reducer interval selector, $AUC_{0\to\tau}$ (exact $\tau$ observation, washout interpolation, or $\lambda_z$ extrapolation with missing-$\lambda_z$ warning), $C_{\max}$, relative $T_{\max}$, $C_{\min}$, $C_{\text{trough}}$, $C_{\text{avg}}$, $\%PTF$, $\text{Swing}$, steady-state-guarded $CL_{ss}$ / $CL_{ss}/F$ and $V_{z,ss}$ ($\ge 5\,t_{1/2}$ auto-confirmation or user toggle), Dose 1 vs. later-interval observed Accumulation Ratios ($R_{\text{ac},AUC}$ and $R_{\text{ac},C_{\max}}$), active-interval linear AUC plot shading, and Multi-Dose NCA KaTeX Derivation Trace & CSV export.
- **Multi-Dose Linear Modeling — Within-Interval Route Inference & Steady-State Interval Scaling / Feathering (#44):** Within-interval ($t_{\text{post}} = t - t_{\text{dose}}$) automatic Administration Route inference across multi-dose and steady-state trajectories (ignoring pre-dose troughs at $t \le t_{\text{dose}}$), exact closed-form $\frac{1}{1 - e^{-\lambda_i \tau}}$ steady-state evaluation and Stage 2 weighted LM across all 1-, 2-, and 3-Compartment linear Structural Models (IV Bolus, IV Infusion, and Extravascular $\pm t_{\text{lag}}$ with wrapped carryover and exact $C_{ss}(0^-) = C_{ss}(\tau)$ periodicity), Stage 1 steady-state Feathering with $A_i = A_{i,ss}(1 - e^{-\lambda_i \tau})$ back-scaling & semi-log overlay, updated KaTeX Derivation Traces, Clinical Dosing linkage, and built-in **Steady-State Interval ($[0, \tau]$ Oral)** verification preset (11 built-in verification presets total).
- **Workbench UI & Diagnostics upgrades (#28, #30–#33, #48, #52):** Material 3 Expressive primitives (`ConnectedButtonGroup`) & motion tokens, `% Prediction Error` residuals, `ObservationsPane` pill switcher with live preset table preview, Compartmental Model Schematic diagram, collapsible Trapezoidal Audit, and centered-to-split Input & Clinical Dosing layouts.

### Remaining in V2
- Multi-dose Linear Structural Modeling — Dosing History linear superposition & deterministic QR initialization (#45).
- Multi-dose & Steady-State Non-Linear Elimination (piecewise RK4 & constrained periodic Newton shooting for Michaelis–Menten) (#46).
- V2 Exports (CSV, V1→V2 JSON snapshot migration, Print/PDF) & end-to-end verification (#47).

## Post-V2 — Validation Benchmark & Research Publication

- **Open-source release & archival:** Licensed under Apache-2.0 (`LICENSE`, `NOTICE`) with `CITATION.cff` metadata in place; cut a stable `v2.0.0` release and archive via GitHub → Zenodo to mint a citable DOI.
- **Head-to-head numerical validation benchmark:** Build a reproducible benchmark suite comparing PK Calculator against established reference engines (R `PKNCA`/`NonCompart` for NCA; `nlmixr2`/`minpack.lm` and/or Phoenix WinNonlin for compartmental and Michaelis–Menten fitting) across published clinical datasets (`src/pk/publishedStudies/`) and a synthetic Monte Carlo panel (clean, 5–15% CV noisy, BLQ-heavy, delayed-absorption $t_{\text{lag}}$, flip-flop, multi-dose/steady-state, and saturable phenytoin curves), reporting % relative error, Bland–Altman/ICC agreement, and $AIC_c$ route/model identification accuracy.
- **Peer-reviewed software & validation manuscript:** Draft and submit a software/validation paper documenting the deterministic client-side engine, validation benchmarks, transparent KaTeX Derivation Traces, and explicit scope boundaries (target venues: *Journal of Open Source Software (JOSS)*, *SoftwareX*, *Computer Methods and Programs in Biomedicine (CMPB)*, or *CPT: Pharmacometrics & Systems Pharmacology*).
- **Optional companion educational study:** Run an IEC/IRB-approved pre-post or crossover evaluation with medical/pharmacology/PharmD learners comparing textbook/Excel PK problem-solving against PK Calculator's interactive Feathering and Derivation Trace workflow (target venues: *BMC Medical Education*, *Advances in Physiology Education*, *Pharmacology Research & Perspectives*, or *Indian Journal of Pharmacology*).

## V3 — PopPK & Virtual Trial Simulation

- Population Pharmacokinetics (nonlinear mixed-effects modeling estimating $\theta$, $\omega^2$, $\sigma^2$, and covariate models across multi-subject cohorts).
- Monte Carlo Virtual Trial Simulation: sample virtual patient cohorts from parameter and covariate distributions to simulate dosing regimens, prediction intervals (5th/50th/95th percentiles), and Probability of Target Attainment (PTA).
- Verification skill: add a project-local `verify-pk-calculator` skill (via `/create-verification-skill`, with a maintained feature map and isolated launch/evidence capture) to drive and visually verify multi-subject PopPK and virtual trial workflows end to end.

## V4 — Bayesian Precision Dosing (MAP-Bayesian TDM)

- Individualized Maximum A Posteriori (MAP) parameter estimation combining population priors ($\theta, \Omega, \Sigma$ + patient covariates) with sparse TDM observations (1–2 plasma levels) to compute individualized Target-to-Dose regimens.

## V5 — PBPK Modeling

- Physiologically-Based Pharmacokinetic multi-organ ODE models (organ volumes, blood flows $Q_t$, tissue-to-plasma partition coefficients $K_p$, intrinsic clearance $CL_{\text{int}}$, enzyme ontogeny, and drug–drug interactions) backed by stiff ODE solvers and a pluggable compute engine (backend or WebAssembly adapter behind the existing PK engine seam).

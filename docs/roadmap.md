# PK Calculator Roadmap

> **Rule for all future milestones (V2–V5):** Before writing any spec, tickets, or code for a milestone below, always run `/grill-with-docs` first to stress-test requirements, sharpen domain terms in `GLOSSARY.md`, and record any qualifying ADRs in `docs/adr/`.

## V1 — Deterministic Single-Profile PK Workbench (Current Spec: Issue #1)

- Single-dose Concentration–Time Profile ingestion (CSV upload, spreadsheet paste, manual table, 5 built-in verification datasets) with regulatory BLQ Policy and explicit unit normalization.
- Minimal upfront gate (Observations, Dose, Units, optional Body Weight if weight-based) with post-plot automatic Administration Route & $T_{\text{inf}}$ inference and optional post-plot bioavailability ($F$).
- Regulatory-grade NCA (Linear-Up / Log-Down default + Linear Trapezoidal) and two-stage deterministic modeling (Feathering → weighted Levenberg–Marquardt + RK4 Michaelis–Menten ODEs).
- Interactive Material Design 3 + D3/SVG workbench with KaTeX Derivation Trace, linked + standalone Target-to-Dose Clinical Dosing, and reproducible SVG/PNG/CSV/PDF/JSON snapshot export.

## V2 — Multi-Dose Curves & Higher-Order Compartments

- Fitting raw multi-dose Concentration–Time Profiles (superposition and steady-state curves).
- 2-Compartment Extravascular (oral) Structural Models (double Feathering + weighted LM).
- 3-Compartment linear models.

## V3 — PopPK & Virtual Trial Simulation

- Population Pharmacokinetics (nonlinear mixed-effects modeling estimating $\theta$, $\omega^2$, $\sigma^2$, and covariate models across multi-subject cohorts).
- Monte Carlo Virtual Trial Simulation: sample virtual patient cohorts from parameter and covariate distributions to simulate dosing regimens, prediction intervals (5th/50th/95th percentiles), and Probability of Target Attainment (PTA).

## V4 — Bayesian Precision Dosing (MAP-Bayesian TDM)

- Individualized Maximum A Posteriori (MAP) parameter estimation combining population priors ($\theta, \Omega, \Sigma$ + patient covariates) with sparse TDM observations (1–2 plasma levels) to compute individualized Target-to-Dose regimens.

## V5 — PBPK Modeling

- Physiologically-Based Pharmacokinetic multi-organ ODE models (organ volumes, blood flows $Q_t$, tissue-to-plasma partition coefficients $K_p$, intrinsic clearance $CL_{\text{int}}$, enzyme ontogeny, and drug–drug interactions) backed by stiff ODE solvers and a pluggable compute engine (backend or WebAssembly adapter behind the existing PK engine seam).

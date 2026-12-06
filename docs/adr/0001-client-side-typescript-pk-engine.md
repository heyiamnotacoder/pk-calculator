# 0001: Client-Side TypeScript PK Engine

The entire pharmacokinetic computation engine (NCA, feathering, Levenberg–Marquardt nonlinear least-squares fitting, RK4 ODE integration for Michaelis–Menten kinetics, and clinical dosing solvers) runs deterministically in TypeScript inside the browser with no backend server.

## Considered Options

- **Python backend (FastAPI / Streamlit + SciPy / lmfit)**: Rich scientific ecosystem, but adds server hosting, deployment overhead, network latency on interactive point-toggling, and prevents offline static use.
- **Client-side TypeScript (chosen)**: Zero backend, instant reactive updates when toggling outliers or adjusting terminal points, free static deployment (GitHub Pages / Vercel), and deterministic pure-function modules verified against textbook and regulatory NCA/PK reference datasets.

## Consequences

- Numerical routines (matrix inversion/QR, Levenberg–Marquardt, RK4 adaptive/fixed-step ODE solver, statistical distributions for SE/CI) must be implemented cleanly or chosen from lightweight, audited JS/TS libraries and validated with strict numerical unit tests against known reference outputs.
- All computations remain 100% deterministic (no hidden randomness in starting guesses or optimization), supporting reproducible, audit-grade results.

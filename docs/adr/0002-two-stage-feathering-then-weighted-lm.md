# 0002: Two-Stage Deterministic Fitting (Feathering → Weighted Levenberg–Marquardt)

> Extended for multi-dose profiles in [0006](./0006-multi-dose-modeling-and-steady-state-shooting.md) and for higher-order compartments & $t_{\text{lag}}$ in [0007](./0007-higher-order-compartments-and-absorption-lag-time.md).

Structural Model fitting runs in two deterministic stages: first **Feathering** (anchored by the WinNonlin adjusted-$R^2$ Terminal Phase rule) computes closed-form initial estimates and semi-log peeling lines, and second **weighted Levenberg–Marquardt** (defaulting to $1/C^2$ weighting, selectable across $1$, $1/C$, $1/C^2$) refines the fit and produces standard errors (%CV / 95% CI) and $AIC_c$ rankings.

## Considered Options

- **Feathering alone**: Easy to show by hand, but biased under noise and unable to yield statistically optimal fits, parameter SE/%CV, or nonlinear Michaelis–Menten parameters.
- **Multi-start random optimization alone**: Can find global optima, but breaks strict determinism and hides the intuitive graphical proof of why a curve is 1- vs. 2-compartment.
- **Two-stage Feathering → deterministic weighted LM (chosen)**: 100% reproducible, produces both the textbook graphical proof (feathered tangent lines) and regulatory-grade weighted parameter estimates with identifiability guardrails.

## Consequences

- Candidate models are ranked by $AIC_c$ plus identifiability checks (flagging collapsed rate constants or %CV > 100%) and residual curvature diagnostics (convexity flags Non-Linear Elimination).
- The same deterministic pipeline can be overridden interactively when the user excludes an Observation or manually selects Terminal Phase points.

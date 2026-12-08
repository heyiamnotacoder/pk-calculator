# 0007: Higher-Order Compartmental Models (2-Comp Extravascular, 3-Comp Linear) & Absorption Lag Time ($t_{\text{lag}}$)

V2 adds **2-Compartment Extravascular**, **3-Compartment Linear** (IV Bolus, IV Infusion, and provisionally Extravascular), and **Absorption Lag Time ($t_{\text{lag}}$)** to the deterministic two-stage Feathering → weighted Levenberg–Marquardt pipeline (ADR-0002). Rather than unconditionally doubling Extravascular candidates on every profile, $+t_{\text{lag}}$ variants are auto-activated when the profile exhibits onset-delay evidence (e.g., positive-time post-dose BLQ/zero Observations before the first quantifiable point or delayed rising onset) and are always controllable via an explicit post-plot toggle, with $t_{\text{lag}}$ constrained strictly to $[0, t_{\text{first,quant}})$. Because 4-exponential single-subject oral profiles (3-Compartment Extravascular, 7–8 parameters) sit at the boundary of deterministic identifiability, 3-Compartment Extravascular is subject to an explicit numerical verification gate before shipping.

## Considered Options

- **3-Compartment IV only (omit 3-Comp Extravascular upfront)**: Safer against over-parameterization, but leaves open whether rich oral tri-exponential profiles can be reliably identified in our deterministic engine without testing.
- **Unconditional $+t_{\text{lag}}$ on every Extravascular profile**: Simple rule, but doubles the Extravascular candidate table (4 → 8 models) and invites noisy early-point overfitting on immediate-release profiles.
- **Manual-only $t_{\text{lag}}$ toggle**: Avoids candidate bloat, but users uploading enteric-coated / delayed-absorption data could receive a poor fit without realizing $t_{\text{lag}}$ is needed.
- **Multi-stage Feathering + deterministic micro-parameter fallback seeds, smart auto-activated $+t_{\text{lag}}$ with manual override, and an empirical accept/drop gate for 3-Comp Extravascular (chosen)**: Preserves strict determinism, avoids cluttering immediate-release profiles, and proves empirically whether 3-Comp Extravascular meets regulatory-grade identifiability before keeping it.

## Consequences

- **Minimum Observation thresholds ($n \ge k + 1$)**: 6 for 2-Comp Extravascular (5 params), 7 for 3-Comp IV Bolus/Infusion (6 params), 8 for 3-Comp Extravascular (7 params); $+1$ when $t_{\text{lag}}$ is fitted.
- **Identifiability guardrails**: All higher-order candidates enforce positive micro-constants ($CL, V_1, Q_2, V_2[, Q_3, V_3], k_a > 0$), rate-constant separation checks, non-singular Jacobian inversion, and %CV $\le 100\%$ before winning $AIC_c$ ranking.
- **Empirical accept/drop gate for 3-Compartment Extravascular**: Retained in V2 only if deterministic tests on synthetic 14–18 Observation tri-exponential oral profiles demonstrate:
  1. $< 5\%$ parameter recovery error on noiseless profiles,
  2. reliable convergence without singular Jacobian on 5% CV noisy profiles,
  3. winning $AIC_c$ over 2-Compartment Extravascular on true 3-Compartment oral profiles, and
  4. zero false wins over 2-Compartment Extravascular on true 2-Compartment oral profiles.
  If this gate fails, 3-Compartment Extravascular is dropped cleanly and this ADR is updated to record the empirical finding.
- **Clinical Dosing linkage**: Linked **Target-to-Dose Queries** extend V1's documented 1-compartment terminal-phase approximation (`CL`, terminal $V_z$ / $V_{d,\gamma}$, terminal $t_{1/2}$) to 2-Compartment Extravascular and 3-Compartment Linear models rather than introducing multi-compartment dosing solvers in V2.

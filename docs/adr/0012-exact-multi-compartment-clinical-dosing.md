# 0012: Exact Multi-Compartment Clinical Dosing on the Fitted Disposition

Supersedes the "Clinical Dosing linkage" bullet of ADR-0007. Extends ADR-0008: it records the measurement that keeps Clinical Dosing synchronous.

Linked Target-to-Dose Queries on a 2- or 3-Compartment fit used a 1-compartment model built from systemic $CL$, the terminal volume and the terminal half-life (ADR-0007). The experimentation pass for #84 ([report](../validation/exact-multicomp-clinical-dosing-experiment.md)) measured what that costs. Across seven scenarios, it underestimates steady-state peaks by 27–89% and overestimates $\tau_{\max}$ by 13–1476%. A loading dose sized to the terminal volume overshoots a continuous-infusion target by 233–6320%. Today's peak/trough recommendation, simulated exactly, falls outside the requested window in 5 of 6 multi-compartment scenarios. The same pass showed that exact solves on the fitted curve always bracket and converge, agree with a 200-dose brute-force reference to ≤ 6 × 10⁻¹¹, and take at most 1.4 ms.

## Considered Options

- **Keep the terminal-phase approximation and warn more loudly**: No new code, but the numbers stay wrong where it matters (peak toxicity, loading-dose overshoot). The approximation also contradicts the curve the user has just fitted.
- **Separate exact solvers per Structural Model** (2-Comp IV Infusion, 3-Comp IV Bolus, …): Closed forms exist for some quantities, but 1-, 2- and 3-compartment results could drift apart. The work also multiplies with each Administration Route.
- **One Disposition-based path for all linear Clinical Dosing, numeric where no closed form exists (chosen)**: A 1-compartment model is the one-phase case, so its results cannot drift from the multi-compartment ones. The existing steady-state basis evaluators already evaluate each phase. No new compartment equations are needed.

## Decision

- **One path.** All linear Clinical Dosing (Linked and Standalone, 1-/2-/3-compartment) works from one representation: the **Disposition** (per-unit-dose phases $(c_i, \lambda_i)$ for input into the central compartment, with $F$ folded in for Apparent Parameters) plus the input terms (Administration Route, $T_{\text{inf}}$, $k_a$, Absorption Lag Time). Concentrations are $\sum_i c_i \cdot \text{basis}(\lambda_i, \ldots)$, built from the existing single-dose and steady-state basis evaluators in `src/pk/kinetics`. Derived values are computed on demand, never stored:
  - $CL = 1/\sum c_i/\lambda_i$
  - $V_c = 1/\sum c_i$
  - $MRT = \sum (c_i/\lambda_i^2) / \sum (c_i/\lambda_i)$
  - $V_{ss} = CL \cdot MRT$
  - $V_{\text{term}} = CL/\lambda_{\min}$
  - Effective Half-Life $= \ln 2 \cdot MRT$

  For one compartment every result equals today's closed form (Δ = 0 in the report). The only exception is Time to Steady State, whose definition changes below.
- **Exactness is Linked-only.** A Linked 2-/3-Compartment fit uses all of its phases. Standalone entry builds a one-phase Disposition and stays 1-compartment. Michaelis–Menten stays on its own path (ADR-0006).
- **Peak Sampling Time.** Optional. It is entered after the end of the infusion for an IV Infusion and after the dose otherwise. It is stored as entered; the time after the dose start is derived. It is invalid if it falls during the infusion or at or after $\tau$. When unset, the peak is the true steady-state maximum:
  - IV Bolus: $C_{ss}(0^+)$. For a multi-compartment fit this is $D/V_c$, which no lab samples, so the Derivation Trace suggests a Peak Sampling Time.
  - IV Infusion: the end of the infusion. The report checked over a dense grid of τ that no later point is higher.
  - Extravascular: $T_{\max,ss}$, found numerically on $[t_{\text{lag}}, \tau]$.
- **Trough Concentration** is always the pre-dose $C(\tau^-)$. With an Absorption Lag Time the true minimum falls $t_{\text{lag}}$ after the next dose, and the Derivation Trace says so.
- **Loading dose, Target $C_{ss,avg}$ mode.**
  - Default $LD = V_{ss} \cdot C_{\text{target}} / F$, with dose 1 simulated exactly.
  - **Overshoot warning:** fires when dose 1's exact $C_{\max}$ exceeds the maintenance regimen's steady-state peak $C_{ss,\max}$ by more than `LOADING_DOSE_OVERSHOOT_THRESHOLD` = 25%. $C_{ss,\max}$ is the true steady-state maximum, because Target $C_{ss,avg}$ mode has no Peak Sampling Time. For a continuous infusion $C_{ss,\max} = C_{\text{target}}$.
    - *This refines #84*, which compared against $C_{\text{target}}$. With intermittent dosing, normal steady-state fluctuation already puts the peak far above $C_{ss,avg}$. Compared with $C_{\text{target}}$, the warning fires for every multi-compartment intermittent scenario, even vancomycin q6h, whose dose-1 peak is 0.96× its own steady-state peak. Compared with $C_{ss,\max}$, it fires only where the loading dose truly overshoots (3-Compartment: 1.4–2.7×). The cost: with a long τ, a loading dose far above $C_{\text{target}}$ passes silently when the maintenance regimen's own peak is higher still (3-Comp IV Bolus, τ = 24 h: dose 1 peaks at 41 mg/L for a target of 5, against a steady-state peak of 77). That peak is already reported, so the warning does not repeat it.
  - **$V_c$-based alternative:** $LD = V_c \cdot C_{\text{target}} / F$, the "no overshoot" option. It is shown with its dip:
    - continuous infusion: the minimum level against $C_{\text{target}}$ (44–57% below in the report);
    - intermittent dosing: the trough before dose 2 against the steady-state trough. *This also refines #84*, which reported the minimum against $C_{\text{target}}$. With intermittent dosing every trough is below $C_{ss,avg}$, so that figure would mix the dip with normal fluctuation.
- **Loading dose, peak/trough mode.** $LD = MD \cdot C_{ss,\text{peak}} / C_{1,\text{peak}}$, with both peaks per unit dose at the Peak Sampling Time (or both true maxima), so dose 1's peak equals the steady-state peak. A warning fires if dose 1's peak exceeds the target peak.
- **Time to Steady State.** The first time after the first maintenance dose (no loading dose) at which the average concentration over the trailing Dosing Interval reaches 90% of its steady-state value. By linear superposition this is the root of $AUC_{0\to T} = 0.9\,AUC_{0\to\infty}$ for a single dose. It is independent of τ and includes infusion duration, absorption and $t_{\text{lag}}$. One value replaces the `timeToSteadyStateMin/Max` pair. For a 1-Compartment IV Bolus it is $\ln 10/k_e = 3.32\,t_{1/2}$ instead of today's "4–5 $t_{1/2}$" (94–97%). Infusion duration and absorption make it longer, and for a slow, flip-flop absorption it can exceed 4–5 $t_{1/2}$. This is an intended change for every model. The terminal half-life and Effective Half-Life are shown as information only; the report found the exact time to be 3.3–4.5 Effective Half-Lives.
- **Dose adjustment.**
  - Same τ, level drawn at the same time in the interval: proportional, as today.
  - New τ or a washout hold: scale the fitted curve by observed ÷ predicted at the "level drawn at" time. $CL$ and every volume change by the same factor; half-lives do not change. The Derivation Trace states this assumption.
  - The hold is the root of the washout $C_{ss}(u) - \sum_{j<m} C_1(u + j\tau)$ against the target. Today's solver also reads the observed level as $C_{ss,avg}$. Together with the terminal-phase model, the report shows this overstates holds by 28–1134% (the model error alone, $\ln 2/\lambda_z$, is 0.1–970%).
  - Continuous infusion: proportional rate change, unchanged.
- **Solver constants.** Fixed, deterministic, and shown in the Derivation Trace:
  - Shared: bisection to a relative bracket width of 10⁻¹⁰, at most 100 bisections, at most 60 bracket doublings. A bracket that has not closed after 60 doublings means no root, so the solve reports failure instead of a value. A bracket 10⁻¹⁰ wide takes about 34 bisections, so the 100-bisection cap is only a safety net.
  - $\tau_{\max}$: bisection in $\ln\tau$ on $\ln(C_{\text{peak}}/C(\tau^-)) - \ln(\text{target peak}/\text{target trough})$. Here $t_{\text{PST}}$ is the Peak Sampling Time (0 when unset). This ratio is strictly increasing in τ in every scenario. The lower bracket is $(T_{\text{inf}} + t_{\text{PST}})(1 + 10^{-9}) + 10^{-3}/\lambda_{\max}$, and at least $10^{-3}/\lambda_{\max}$. If the ratio there already exceeds the target ratio, the window is infeasible. The upper bracket starts at $\max(2\tau_{lo}, t_{1/2,\text{term}})$ and doubles.
  - $T_{\max,ss}$: a 64-point grid on $[t_{\text{lag}}, \tau]$, then 60 golden-section iterations between the best point's neighbours. $C_{ss}$ was unimodal there for $k_a$ from 0.02 to 20 h⁻¹.
  - Time to Steady State: bisection on the cumulative-AUC fraction, starting from $\max(\text{input end}, t_{1/2}$ of the fastest phase$)$ and doubling.
  - Washout hold: bisection from 0, with the upper bracket starting at $t_{1/2,\text{term}}$ and doubling.

  Every solve in the report used under 40% of each cap.
- **Stay synchronous.** The slowest complete solve measured 1.4 ms (2-Comp Extravascular $\tau_{\max}$, Node, Apple M4), and an exact 12-dose Regimen Preview Plot measured ≤ 0.42 ms. That is far below the ~50 ms threshold, so Clinical Dosing solvers do not move behind the `PkEngine` seam, and the `no-restricted-imports` rule does not change.
- **Test oracle.** `src/pk/regimenReferenceTestUtils.ts` is a test-only brute-force reference. It explicitly superposes at least 200 doses (or 40 terminal half-lives, whichever is longer) of the fitted candidate's single-dose curve. It integrates averages with adaptive Simpson and finds extrema by grid plus golden-section search. It never calls a steady-state evaluator. Exact Clinical Dosing outputs must agree with it within `REGIMEN_REFERENCE_TOLERANCE` = 10⁻⁶ relative, the approach ADR-0006 used for periodic shooting.

## Consequences

- The flat `CL / Vd / ke / t½` fields and the `approximatedFromTwoComp` flag go away in slice 2 (#86). The Disposition is stored once, and everything else is derived from it. Until each mode is exact, the solvers read a derived 1-compartment terminal-approximation view of it, so slice 2 changes no result. The `TWO_COMP_APPROXIMATION` / `THREE_COMP_APPROXIMATION` notes stay true until then: they now follow from the Disposition's phase count and go away with the approximation itself (#92).
- 1-compartment Clinical Dosing outputs stay the same, except that Time to Steady State becomes a single value: shorter for a bolus or a short infusion, possibly longer for slow absorption. Tests and README text that quote "4–5 half-lives" change with slice 3.
- Peak/trough recommendations for multi-compartment fits get shorter intervals and narrower dose windows. Some windows that look feasible today will be reported as needing a shorter τ.
- The new loading-dose warning compares against $C_{ss,\max}$, not $C_{\text{target}}$, so its message must name both numbers to stay clear.
- The prototype and the experiment script stay in `tooling/experiments/exactDosing/` as the reproducible record behind this ADR. They are not imported by production code, and the production solvers in slices 2–5 are rebuilt test-first against the oracle rather than copied.

# Exact Multi-Compartment Clinical Dosing: Experimentation Pass (#85)

> **Status:** Complete. Slice 1 of [#84](https://github.com/heyiamnotacoder/pk-calculator/issues/84) (spec for #59).
> **Decisions:** recorded in [ADR-0012](../adr/0012-exact-multi-compartment-clinical-dosing.md).
> **No production behaviour changed.** The exact solves measured here are a prototype in `tooling/experiments/exactDosing/`; slices 2–5 rebuild them behind the public Clinical Dosing solvers.

## 1. Summary

Today every Linked Target-to-Dose Query turns a 2- or 3-Compartment fit into a 1-compartment model with systemic $CL$, the terminal volume $V_{d,\beta/\gamma}$ and the terminal half-life. This pass measures how far that is off, and whether exact solves on the fitted Disposition are stable and fast enough to stay synchronous.

- **Peaks are underestimated by 27–89%** and **troughs overestimated by 12–389%** across the 2-/3-compartment scenarios. The error grows with $\tau$ and with how small $V_c$ is next to $V_{d,\text{term}}$.
- **$\tau_{\max}$ is overestimated by 13% (vancomycin-like) to 1476% (slow, low-AUC deep phase).** Simulated exactly, today's peak/trough recommendation lands outside the requested window in 5 of 6 multi-compartment scenarios, with peaks up to 13× the target.
- **Loading doses sized to the terminal volume overshoot badly.** Given as a bolus with a continuous infusion, $V_{\text{term}} \cdot C$ overshoots the target by 233% to 6320%; $V_{ss} \cdot C$ by 182% to 1364%; $V_c \cdot C$ never overshoots but dips 44–57% below target.
- **Time to Steady State** (90% of the steady-state interval average) is 3.3–4.5 Effective Half-Lives. Today's "4–5 half-lives" overstates it by 20–390%; the same 90% rule applied to the terminal phase alone overstates it by up to 225%.
- **Washout holds** from today's dose-adjustment solver are 28–1134% too long for multi-compartment fits. Part of that is the solver reading a trough as an average; the terminal-phase model alone accounts for 0.1–970%.
- **Every root-find brackets and converges** in ≤ 8 bracket doublings and ≤ 37 bisections. All checked functions are monotone (peak/trough ratio in $\tau$, cumulative AUC, washout) or unimodal ($C_{ss}$ on $[t_{\text{lag}}, \tau]$).
- **Every exact result agrees with the brute-force 200-dose reference** to ≤ 6 × 10⁻¹¹ relative error.
- **The slowest complete solve takes 1.4 ms**, about 35× under the 50 ms `PkEngine` threshold (ADR-0008). The solvers stay synchronous.
- **1-compartment fits are unchanged:** Δ = 0 for every peak, trough, $\tau_{\max}$ and loading dose. Only Time to Steady State changes, because its definition changes (§6).

## 2. Method

Run it with:

```bash
npx vite-node tooling/experiments/exactDosing/run.ts
```

Every number except the timings is deterministic. Three runs gave identical tables.

- **Fits.** Each scenario is a candidate from the real pipeline: preset or noiseless synthetic profile → `identifyModels` → the expected Structural Model. Its fitted `curveBase` is turned into a **Disposition**: per-mg phases $(c_i, \lambda_i)$ for input into the central compartment ($F$ folded in), plus the input (bolus, zero-order infusion of $T_{\text{inf}}$, or first-order $k_a$ with $t_{\text{lag}}$).
- **Exact side (prototype).** Every concentration is $\sum_i c_i \cdot \text{basis}(\lambda_i, \ldots)$, using the existing single-dose and steady-state basis evaluators in `src/pk/kinetics` (`steadyStateExpBasis`, `evaluateSteadyStateInfusionBasis`, `evaluateSteadyStateBatemanFactor` and their single-dose versions). No new compartment equations are needed. The only new closed forms are per-phase cumulative AUC integrals, used for Time to Steady State.
- **Approximate side ("today").** The production solvers run unchanged: `extractLinkedLinearParameters`, `solveTargetCssAvg`, `solveTargetPeakTrough` and `solveLinearDoseAdjustment`.
- **Oracle.** `src/pk/regimenReferenceTestUtils.ts` is a test-only brute-force reference. It explicitly superposes single-dose curves over at least 200 doses, or 40 terminal half-lives if that is longer. It uses adaptive Simpson for interval averages and grid plus golden-section search for extrema, and calls no steady-state evaluator. `src/pk/regimenReference.test.ts` shows it agrees with the closed-form steady-state curves of all nine linear presets and with today's 1-compartment Clinical Dosing closed forms, within `REGIMEN_REFERENCE_TOLERANCE` = 10⁻⁶.
- Δ% is always $(\text{today} - \text{exact}) / \text{exact}$.

### Scenarios

| id | source | dosing questions |
|---|---|---|
| `control-1c-bolus` | preset `1comp-iv-bolus` | τ = 8 h; C_ss,avg 10; window 20/5 |
| `vanc-2c-inf` | preset `2comp-iv-infusion` (vancomycin-like, T_inf = 1 h) | τ = 6, 12, 24 h; C_ss,avg 15; window 30/10; Peak Sampling Time 1 h after the end of the infusion |
| `3c-bolus` | preset `3comp-iv-bolus` (deep phase carries 63% of AUC) | τ = 4, 24 h; C_ss,avg 5; window 15/3; Peak Sampling Time 1 h |
| `3c-inf` | preset `3comp-iv-infusion` (T_inf = 2 h) | τ = 6, 24 h; C_ss,avg 5; window 12/3; Peak Sampling Time 0.5 h after the end of the infusion |
| `deep-low-auc-3c-inf` | synthetic 3-Comp IV Infusion, 200 mg over 1 h: A = 40 (α = 6), B = 8 (β = 0.6), C = 0.15 mg/L (γ = 0.03 h⁻¹). Propofol/fentanyl-like shape: the slow deep phase carries 20% of AUC | τ = 2, 12 h; C_ss,avg 2; window 6/1 |
| `2c-oral` | preset `2comp-oral` | τ = 6, 24 h; C_ss,avg 15; window 30/10 |
| `2c-oral-tlag` | synthetic: `2comp-oral` shifted by t_lag = 1 h, fitted as 2-Comp Extravascular (+t_lag) | τ = 6, 24 h; C_ss,avg 15; window 30/10; Peak Sampling Time 2 h after the dose |

### Fitted Dispositions

| Scenario | Model | CL (L/h) | V_c (L) | V_ss (L) | V_term (L) | t½,term (h) | t½,eff (h) | today: Vd, t½ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Control: 1-Comp IV Bolus (exact = approximation) | 1-Comp IV Bolus | 3.75 | 25 | 25 | 25 | 4.62 | 4.62 | 25 L, 4.62 h |
| Vancomycin-like 2-Comp IV Infusion (T_inf = 1 h) | 2-Comp IV Infusion | 5.56 | 16.7 | 46.9 | 55.6 | 6.93 | 5.85 | 55.6 L, 6.93 h |
| 3-Comp IV Bolus (deep phase carries most AUC) | 3-Comp IV Bolus | 3.15 | 5 | 41.4 | 63 | 13.9 | 9.1 | 63 L, 13.9 h |
| 3-Comp IV Infusion (T_inf = 2 h) | 3-Comp IV Infusion | 3.15 | 5 | 41.4 | 63 | 13.9 | 9.1 | 63 L, 13.9 h |
| Propofol/fentanyl-like 3-Comp IV Infusion (slow, low-AUC deep phase) | 3-Comp IV Infusion | 8 | 4.15 | 60.8 | 267 | 23.1 | 5.27 | 267 L, 23.1 h |
| 2-Comp Extravascular (no lag) | 2-Comp Extravascular | 2.5 | 10 | 30 | 36 | 9.99 | 8.32 | 36 L, 9.99 h |
| 2-Comp Extravascular with Absorption Lag Time (t_lag = 1 h) | 2-Comp Extravascular (+t_lag) | 2.5 | 10 | 30 | 36 | 9.99 | 8.32 | 36 L, 9.99 h |

## 3. Target C_ss,avg: steady-state peak and Trough Concentration

$MD = CL \cdot C_{ss,avg} \cdot \tau / F$ is exact for any linear model, so it does not change. The fluctuation around it does.

| Scenario | τ (h) | MD (mg) | peak exact | peak today | Δ peak | peak @PST exact | T_max,ss (h) | trough exact | trough today | Δ trough |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| control-1c-bolus | 8 | 300 | 17.2 | 17.2 | -0.0% | — | 0 | 5.17 | 5.17 | -0.0% |
| vanc-2c-inf | 6 | 500 | 27.5 | 19 | -30.9% | 16.9 | 1 | 9.6 | 11.5 | +19.9% |
| vanc-2c-inf | 12 | 1000 | 43.7 | 24.5 | -44.0% | 23.7 | 1 | 6.8 | 8.16 | +20.0% |
| vanc-2c-inf | 24 | 2000 | 78 | 37.7 | -51.7% | 38.8 | 1 | 3.15 | 3.78 | +20.0% |
| 3c-bolus | 4 | 62.99 | 15.8 | 5.52 | -65.2% | 5.25 | 0 | 3.24 | 4.52 | +39.4% |
| 3c-bolus | 24 | 378 | 77.2 | 8.59 | -88.9% | 15.4 | 0 | 1.63 | 2.59 | +58.7% |
| 3c-inf | 6 | 94.49 | 7.75 | 5.51 | -29.0% | 5.58 | 2 | 3.18 | 4.51 | +41.8% |
| 3c-inf | 24 | 378 | 21.8 | 8.17 | -62.5% | 13.4 | 2 | 1.71 | 2.72 | +58.7% |
| deep-low-auc-3c-inf | 2 | 32 | 2.85 | 2.03 | -28.7% | — | 1 | 1.15 | 1.97 | +70.9% |
| deep-low-auc-3c-inf | 12 | 192 | 12.6 | 2.35 | -81.4% | — | 1 | 0.345 | 1.69 | +388.6% |
| 2c-oral | 6 | 225 | 23.7 | 17.2 | -27.3% | — | 0.59 | 10.2 | 12.4 | +21.2% |
| 2c-oral | 24 | 900 | 60.2 | 28.3 | -53.0% | — | 0.61 | 4.9 | 5.96 | +21.7% |
| 2c-oral-tlag | 6 | 225 | 23.7 | 17.2 | -27.3% | 22 | 1.59 | 11 | 12.4 | +12.3% |
| 2c-oral-tlag | 24 | 900 | 60.2 | 28.3 | -53.0% | 54.6 | 1.61 | 5.25 | 5.96 | +13.6% |

- The exact true peak is $C_{ss}(0^+)$ for a bolus and the end of the infusion for an infusion. For every infusion scenario, at 20 values of τ from 0.5 to 48 h and 2001 points per interval, no point exceeded $C_{ss}(T_{\text{inf}})$ (§8), so "unset Peak Sampling Time = end of infusion" really is the maximum.
- With an Absorption Lag Time the pre-dose trough $C(\tau^-)$ (11.0) is higher than for the same Disposition without a lag (10.2), because the minimum moves to $t_{\text{lag}}$ after the next dose. The Trough Concentration stays $C(\tau^-)$, and the Derivation Trace must say so.
- For an IV bolus with distribution, the true peak $C(0^+) = D/V_c$ is not something a lab can sample. With a Peak Sampling Time of 1 h, the `3c-bolus` peak at τ = 24 h is 15.4 rather than 77.2.

## 4. Target peak & trough: τ_max and the dose window

Δ τ_max compares today's τ_max with the exact one at the Peak Sampling Time when one is set, since that is the peak the user asked for; the true-peak column separates the model error from the change in peak definition.

The peak/trough ratio $R(\tau) = C_{\text{peak}}(\tau)/C(\tau^-)$ is strictly increasing on 200 log-spaced τ in every scenario, with and without a Peak Sampling Time. So $\tau_{\max}$ is the unique root of $\ln R(\tau) = \ln(C_{\text{peak}}/C_{\text{trough}})$.

| Scenario | window | PST (h) | τ_max exact, true peak | τ_max exact, @PST | τ_max today | Δ τ_max |
| --- | --- | --- | --- | --- | --- | --- |
| control-1c-bolus | 20/5 | — | 9.24 | — | 9.24 | +0.0% |
| vanc-2c-inf | 30/10 | 1 | 6.31 | 10.6 | 12 | +12.6% |
| 3c-bolus | 15/3 | 1 | 4.09 | 14.9 | 32.2 | +115.3% |
| 3c-inf | 12/3 | 0.5 | 9.77 | 14.3 | 29.7 | +107.5% |
| deep-low-auc-3c-inf | 6/1 | — | 3.85 | — | 60.7 | +1475.5% |
| 2c-oral | 30/10 | — | 8.25 | — | 15.8 | +91.9% |
| 2c-oral-tlag | 30/10 | 2 | 8.9 | 9.69 | 15.8 | +63.3% |

| Scenario | window | today τ | today MD | exact peak (@PST) | exact trough | in window? |
| --- | --- | --- | --- | --- | --- | --- |
| control-1c-bolus | 20/5 | 8 | 349.4 | 20 | 6.02 | yes |
| vanc-2c-inf | 30/10 | 8 | 964.4 | 27.6 | 12.4 | yes |
| 3c-bolus | 15/3 | 24 | 660.3 | 26.8 | 2.85 | NO |
| 3c-inf | 12/3 | 24 | 555.1 | 19.7 | 2.52 | NO |
| deep-low-auc-3c-inf | 6/1 | 48 | 1239 | 79.7 | 0.293 | NO |
| 2c-oral | 30/10 | 12 | 610.8 | 48.2 | 11 | NO |
| 2c-oral-tlag | 30/10 | 12 | 610.8 | 44.2 | 11.8 | NO |

| Scenario | practical τ ≤ exact τ_max | exact [MD_min, MD_max] | LD = MD·peak_ss/peak₁ | today's LD MD/(1−e^(−λ_z·τ)) | dose-1 peak with today LD vs target |
| --- | --- | --- | --- | --- | --- |
| control-1c-bolus | 8 | [290, 349.4] | 500 | 500 | 20 vs 20 (-0.0%) |
| vanc-2c-inf | 8 | [776.8, 1047] | 1656 | 1901 | 34.4 vs 30 (+14.8%) |
| 3c-bolus | 12 | [244.6, 311.5] | 410.7 | 690.4 | 25.2 vs 15 (+68.1%) |
| 3c-inf | 12 | [231.4, 280.1] | 380.8 | 620.7 | 19.6 vs 12 (+63.0%) |
| deep-low-auc-3c-inf | 3 | [52.8, 77.05] | 93.65 | 895.2 | 57.4 vs 6 (+855.9%) |
| 2c-oral | 8 | [317.8, 326.6] | 486.3 | 766.5 | 47.3 vs 30 (+57.6%) |
| 2c-oral-tlag | 8 | [296.1, 353.3] | 540 | 829.3 | 46.1 vs 30 (+53.6%) |

- Peak Sampling Time matters as much as the model does. For vancomycin, the exact τ_max is 6.3 h for the true end-of-infusion peak and 10.6 h for the 1-hour post-infusion peak that labs sample.
- $LD = MD \cdot C_{ss,\text{peak}} / C_{1,\text{peak}}$ (both at the Peak Sampling Time) puts dose 1's peak exactly at the steady-state peak. Applied to the exact MD, today's $MD/(1-e^{-\lambda_z \tau})$ puts dose 1's peak 15% (vancomycin) to 856% above the target peak.

## 5. Loading doses

| Scenario | τ | target | C_ss peak / trough | today LD (mg) → C_max, trough₁ | V_ss LD → C_max (vs target; ÷ C_ss,peak), trough₁ | V_c LD → C_max, trough₁ |
| --- | --- | --- | --- | --- | --- | --- |
| control-1c-bolus | 8 | 10 | 17.2 / 5.17 | 429.3 → 17.2 (+71.7%), 5.17 | 250 → 10 (-0.0%; 0.582), 3.01 | 250 → 10 (+0.0%), 3.01 |
| vanc-2c-inf | 6 | 15 | 27.5 / 9.6 | 1108 → 41.6 (+177.6%), 9.61 | 703.7 → 26.4 (+76.3%; 0.963), 6.1 | 250 → 9.39 (-37.4%), 2.17 |
| 3c-bolus | 4 | 5 | 15.8 / 3.24 | 347.5 → 69.5 (+1290.0%), 4.73 | 206.8 → 41.4 (+727.2%; 2.61), 2.81 | 25 → 5 (+0.0%), 0.34 |
| 3c-inf | 6 | 5 | 7.75 / 3.18 | 364.6 → 19.5 (+290.4%), 4.09 | 206.8 → 11.1 (+121.5%; 1.43), 2.32 | 25 → 1.34 (-73.2%), 0.28 |
| deep-low-auc-3c-inf | 2 | 2 | 2.85 / 1.15 | 549.5 → 35.2 (+1660.3%), 9.51 | 121.6 → 7.79 (+289.5%; 2.74), 2.1 | 8.307 → 0.532 (-73.4%), 0.144 |
| 2c-oral | 6 | 15 | 23.7 / 10.2 | 660.6 → 40.8 (+171.7%), 10.3 | 450 → 27.8 (+85.1%; 1.17), 7.01 | 150 → 9.25 (-38.3%), 2.34 |
| 2c-oral-tlag | 6 | 15 | 23.7 / 11 | 660.6 → 40.8 (+171.7%), 11.3 | 450 → 27.8 (+85.1%; 1.17), 7.67 | 150 → 9.25 (-38.3%), 2.56 |

| Scenario | LD = V_term·C (today) | LD = V_ss·C | LD = V_c·C |
| --- | --- | --- | --- |
| control-1c-bolus | +0.0% / -0.0% | +0.0% / -0.0% | +0.0% / -0.0% |
| vanc-2c-inf | +233.3% / -0.0% | +181.5% / -8.2% | +0.0% / -44.9% |
| 3c-bolus | +1159.8% / -0.0% | +727.2% / -12.2% | +0.0% / -57.2% |
| 3c-inf | +1159.8% / -0.0% | +727.2% / -12.2% | +0.0% / -57.2% |
| deep-low-auc-3c-inf | +6320.0% / -0.0% | +1363.8% / -11.0% | -0.0% / -43.8% |

- **The 25% overshoot test needs the right reference.** With intermittent dosing, normal steady-state fluctuation already puts the maintenance peak well above $C_{ss,avg}$ (vancomycin q6h: 27.5 vs 15). Compared with $C_{\text{target}}$, the $V_{ss}$ loading dose would warn for every multi-compartment intermittent scenario, including vancomycin, whose dose-1 peak (26.4) is *below* its own steady-state peak. Compared with the steady-state peak of the maintenance regimen (column "÷ C_ss,peak"), it warns only where the loading dose really overshoots: 3-Comp bolus (2.61×), 3-Comp infusion (1.43×), deep-phase (2.74×). It stays silent for vancomycin (0.96×), 2-Comp oral (1.17×) and the 1-compartment control (0.58×). For a continuous infusion the steady-state peak *is* $C_{\text{target}}$, so both readings agree there. ADR-0012 adopts the steady-state-peak reference.
- **The V_c dip.** For a continuous infusion, the $V_c \cdot C$ loading dose starts exactly at target and dips 44–57% below it during distribution. For intermittent dosing, the comparable figure is the trough before dose 2 against the steady-state trough (vancomycin q6h: 2.17 vs 9.6). ADR-0012 uses this figure instead of #84's minimum against $C_{\text{target}}$, since every intermittent trough is below $C_{ss,avg}$.

## 6. Time to Steady State

**Definition used:** the first time $T$ after the first maintenance dose, with no loading dose, at which the average concentration over the trailing Dosing Interval $[T-\tau, T]$ reaches 90% of its steady-state value.

**Identity found here.** By linear superposition the trailing-interval average telescopes:

$$\bar C(T) = \frac{1}{\tau} \int_{T-\tau}^{T} \sum_k C_1(t - k\tau)\,dt = \frac{AUC_{0\to T}^{\text{single dose}}}{\tau}, \qquad C_{ss,avg} = \frac{AUC_{0\to\infty}}{\tau}.$$

So Time to Steady State is the root of $AUC_{0\to T} = 0.9\,AUC_{0\to\infty}$ for a single dose. It does not depend on τ. It is the same as the 90% rise time of a continuous infusion with the same input, and it includes absorption, the infusion duration and $t_{\text{lag}}$. The brute-force reference confirms this at every τ of every scenario to ≤ 3.2 × 10⁻¹¹ (§9). For a 1-Compartment IV Bolus it is $\ln 10 / k_e = 3.32\,t_{1/2}$. Infusion duration and absorption make it longer; with slow, flip-flop absorption it can exceed 4–5 $t_{1/2}$.

| Scenario | exact (h) | same rule, 1-comp terminal (h) | Δ | today 4–5 t½ (h) | t½,term (h) | t½,eff (h) | exact ÷ t½,eff |
| --- | --- | --- | --- | --- | --- | --- | --- |
| control-1c-bolus | 15.4 | 15.4 | -0.0% | 18.5–23.1 | 4.62 | 4.62 | 3.32 |
| vanc-2c-inf | 21.7 | 23 | +6.1% | 27.7–34.7 | 6.93 | 5.85 | 3.71 |
| 3c-bolus | 36.8 | 46.1 | +25.1% | 55.5–69.3 | 13.9 | 9.1 | 4.04 |
| 3c-inf | 37.8 | 46.1 | +21.8% | 55.5–69.3 | 13.9 | 9.1 | 4.15 |
| deep-low-auc-3c-inf | 23.6 | 76.8 | +225.1% | 92.4–116 | 23.1 | 5.27 | 4.48 |
| 2c-oral | 30.7 | 33.2 | +8.1% | 39.9–49.9 | 9.99 | 8.32 | 3.69 |
| 2c-oral-tlag | 31.7 | 33.2 | +4.7% | 39.9–49.9 | 9.99 | 8.32 | 3.81 |

- With the deep low-AUC phase, the exact time is 23.6 h. Today's 4–5 t½ gives 92–116 h, and the terminal 90% rule gives 77 h.
- Across all scenarios the exact time is 3.3–4.5 $t_{1/2,\text{eff}}$, so the Effective Half-Life is a good informational guide but not an exact rule. The exact solve is reported, with $t_{1/2,\text{term}}$ and $t_{1/2,\text{eff}}$ shown as information.
- **1-compartment results change here, deliberately.** For an IV bolus, today's 4–5 t½ range becomes a single 3.32 t½ (90%). 4–5 t½ corresponds to 94–97% of steady state. This is the one 1-compartment output that moves, because its definition changes.

## 7. Dose adjustment and washout hold

The scenario: the observed trough is 2 × the predicted trough at the first τ, and the dose is held until the level falls to the predicted trough. Exact: the fitted curve scaled by observed ÷ predicted ($CL$ and every volume change by the same factor, half-lives unchanged), then a bisection on the washout after the skipped dose. Today: `solveLinearDoseAdjustment`, which also reads the observed level as $C_{ss,avg}$.

| Scenario | τ | exact hold (h) | today: dose-adjustment solver (h) | Δ | 1-comp terminal ln2/λ_z (h) | Δ | doublings / bisections |
| --- | --- | --- | --- | --- | --- | --- | --- |
| control-1c-bolus | 8 | 4.62 | 4.78 | +3.4% | 4.62 | +0.0% | 0 / 34 |
| vanc-2c-inf | 6 | 6.92 | 8.87 | +28.1% | 6.93 | +0.1% | 0 / 34 |
| 3c-bolus | 4 | 11.3 | 18 | +59.2% | 13.9 | +22.9% | 0 / 34 |
| 3c-inf | 6 | 11.6 | 17.6 | +51.9% | 13.9 | +19.4% | 0 / 34 |
| deep-low-auc-3c-inf | 2 | 2.16 | 26.6 | +1133.6% | 23.1 | +970.3% | 0 / 37 |
| 2c-oral | 6 | 9.93 | 13.6 | +36.9% | 9.99 | +0.6% | 0 / 34 |
| 2c-oral-tlag | 6 | 9.83 | 14.7 | +49.4% | 9.99 | +1.6% | 0 / 34 |

- For vancomycin and the 2-Comp oral fits the trough already sits on the terminal phase, so $\ln 2 / \lambda_z$ is nearly exact. It overstates the hold when distribution is still under way at the trough: by 19–23% for the 3-Comp presets and by 970% for the deep low-AUC phase.
- Today's solver is further off (28–1134%) because it reads a trough as an average. Slice 5's "level drawn at" input removes that error.

## 8. Solver behaviour: bracketing, monotonicity, constants

| Scenario | τ_max: ratio drops (true / @PST) over 200 τ | τ_max doublings / bisections | T_max,ss: worst slope sign changes | infusion peak at end of T_inf | TSS: AUC drops / doublings / bisections | washout rises after τ |
| --- | --- | --- | --- | --- | --- | --- |
| control-1c-bolus | 0 / — | 1 / 33 | — | — | 0 / 2 / 33 | 0 |
| vanc-2c-inf | 0 / 0 | 1 / 33 | — | yes | 0 / 5 / 33 | 0 |
| 3c-bolus | 0 / 0 | 1 / 33 | — | — | 0 / 8 / 33 | 0 |
| 3c-inf | 0 / 0 | 1 / 33 | — | yes | 0 / 5 / 33 | 0 |
| deep-low-auc-3c-inf | 0 / — | 0 / 35 | — | yes | 0 / 5 / 33 | 0 |
| 2c-oral | 0 / — | 0 / 37 | 1 | — | 0 / 6 / 33 | 0 |
| 2c-oral-tlag | 0 / 0 | 0 / 34 | 1 | — | 0 / 5 / 33 | 0 |

| Scenario | k_a range (1/h) | cases (k_a × τ) | worst slope sign changes on [t_lag, τ] |
| --- | --- | --- | --- |
| 2c-oral | 0.02–20 | 180 | 1 |
| 2c-oral-tlag | 0.02–20 | 180 | 1 |

- **τ_max.** ($t_{\text{PST}}$ = Peak Sampling Time, PST in the tables.) Bisection in log τ on $\ln R(\tau) - \ln(C_{\text{peak}}/C_{\text{trough}})$. Lower bracket: $\tau_{lo} = \max(10^{-3}/\lambda_{\max},\ (T_{\text{inf}} + t_{\text{PST}})(1+10^{-9}) + 10^{-3}/\lambda_{\max})$. If $R(\tau_{lo})$ already exceeds the ratio, the window is infeasible. The upper bracket starts at $\max(2\tau_{lo}, t_{1/2,\text{term}})$ and doubles. Observed: ≤ 1 doubling, ≤ 37 bisections.
- **T_max,ss.** A 64-point grid on $[t_{\text{lag}}, \tau]$, then 60 golden-section iterations between the best point's neighbours. $C_{ss}$ had at most one slope sign change in all 180 $(k_a, \tau)$ cases per Extravascular Disposition, including flip-flop ($k_a$ = 0.02 h⁻¹) and $\beta < k_a < \alpha$. So it is unimodal, and the search cannot lock onto a wrong local maximum.
- **Time to Steady State.** Bisection on the cumulative-AUC fraction, which is monotone because $C \ge 0$ (no decreases observed). The bracket starts at $\max(\text{input end}, t_{1/2}\text{ of the fastest phase})$ and doubles. Observed: ≤ 8 doublings, 33 bisections.
- **Washout hold.** Bisection from $h = 0$. The bracket starts at $t_{1/2,\text{term}}$ and doubles. The washout after the skipped dose was strictly decreasing in every scenario. Observed: 0 doublings, ≤ 37 bisections.
- **Shared constants:** relative bracket tolerance 10⁻¹⁰, at most 100 bisections, at most 60 bracket doublings. Every observed solve used under 40% of each cap.

## 9. Agreement with the brute-force reference

| quantity | scenarios | max rel. error | worst scenario |
| --- | --- | --- | --- |
| peak | 7 | 1.2e-13 | deep-low-auc-3c-inf |
| trough | 7 | 2.9e-13 | deep-low-auc-3c-inf |
| time to steady state | 7 | 3.2e-11 | 2c-oral |
| post-LD max | 7 | 2.3e-14 | vanc-2c-inf |
| τ_max ratio | 7 | 5.6e-11 | control-1c-bolus |
| washout level | 7 | 2.0e-11 | control-1c-bolus |
| sampled peak | 4 | 1.5e-15 | 3c-bolus |

"time to steady state" was checked at every τ of every scenario against the reference's trailing-interval average. Agreement at every τ confirms that it does not depend on τ. "τ_max ratio" is the reference's peak ÷ trough at the exact τ_max against the target ratio. "washout level" is the reference's level after the exact hold against the target.

## 10. Solve times

Median of 200 calls after warm-up (50 for the C_ss,avg solve), Node 26, Apple M4. Timings vary between machines and runs; everything else is deterministic.

| Scenario | C_ss,avg solve (peak, trough, TSS, 3 LDs) | peak/trough solve (τ_max, peak, trough) | TSS | washout hold | LD + infusion overshoot/dip | Regimen Preview Plot (12 doses × 28 samples) |
| --- | --- | --- | --- | --- | --- | --- |
| control-1c-bolus | 0.103 | 0.00587 | 0.00208 | 0.00338 | 0.0248 | 0.054 |
| vanc-2c-inf | 0.193 | 0.0116 | 0.00354 | 0.0155 | 0.0337 | 0.302 |
| 3c-bolus | 0.161 | 0.0123 | 0.00325 | 0.0109 | 0.0403 | 0.0992 |
| 3c-inf | 0.243 | 0.0152 | 0.00492 | 0.0205 | 0.0403 | 0.413 |
| deep-low-auc-3c-inf | 0.244 | 0.0155 | 0.00454 | 0.0238 | 0.04 | 0.41 |
| 2c-oral | 0.235 | 1.4 | 0.00325 | 0.0157 | — | 0.252 |
| 2c-oral-tlag | 0.228 | 0.0148 | 0.00317 | 0.0154 | — | 0.253 |

The slowest complete solve, a 2-Comp oral τ_max with a T_max,ss search inside every ratio evaluation, takes 1.4 ms. A full exact Regimen Preview Plot (12 doses × 28 samples by explicit superposition) takes ≤ 0.42 ms. Everything is 35–10⁴× under the ~50 ms threshold, so **the solvers stay synchronous** and no new `PkEngine` entry point is needed (ADR-0008). Even a phone 10× slower than this machine stays under 15 ms.

## 11. Published examples (supporting evidence only)

No published 2- or 3-compartment parameter set with the macro-constants this comparison needs could be retrieved. The Rowland & Tozer vancomycin and lidocaine examples are in the textbook, not in an accessible source, and the full text of Rodvold et al. (1988) is not available from PMC. The available abstracts support the shape of the vancomycin-like preset without giving its constants:

- After a 1-h infusion, vancomycin declines biexponentially in all 37 patients, with total clearance 98.4 mL/min/1.73 m² when creatinine clearance is above 70 mL/min (Rodvold et al., *Antimicrob Agents Chemother* 1988; [doi:10.1128/aac.32.6.848](https://doi.org/10.1128/aac.32.6.848)). The preset's CL of 5.56 L/h (93 mL/min) is close.
- With sparse sampling, Matzke et al. (*Antimicrob Agents Chemother* 1984; [doi:10.1128/AAC.25.4.433](https://doi.org/10.1128/AAC.25.4.433)) saw a monoexponential decline with $V_{ss}$ 0.72–0.90 L/kg and $t_{1/2}$ 9.1 h in normal renal function. The preset's $V_{ss}$ of 46.9 L (0.67 L/kg at 70 kg) and $t_{1/2,\beta}$ of 6.9 h are in that range.

A textbook-parameter cross-check is left as a follow-up for the validation paper. It does not gate any decision here.

## 12. Limitations

- Scenarios are noiseless fits, so parameter uncertainty is not propagated. The Δ% are differences between models, not prediction errors.
- Timings come from one machine under Node. Browser JIT and slower devices may be several times slower, which still leaves more than 30× headroom.
- The prototype reads the Peak Sampling Time as a fixed offset. Slice 4 adds validation (not during the infusion, not at or after τ).

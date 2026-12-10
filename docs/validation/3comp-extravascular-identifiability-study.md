# Empirical Identifiability Study: Single-Subject 3-Compartment Extravascular Structural Model (ADR-0007 Verification Gate)

> **Status:** Complete (Issue #41 / [ADR-0007](../adr/0007-higher-order-compartments-and-absorption-lag-time.md))  
> **Decision:** **DROPPED** from V2 single-profile deterministic runtime catalog; deferred to **V3 PopPK (NLME)** and **V4 MAP-Bayesian**.  
> **Purpose:** Lossless archival record of the numerical benchmark, mathematical root-cause proof, alternative-method analysis, and publication-ready **Limitations / Scope Boundaries** material for the PK Calculator validation manuscript.

---

## 1. Executive Summary

Before shipping a provisional **3-Compartment Linear Extravascular** Structural Model (7 parameters: $A, \alpha, B, \beta, C, \gamma, k_a$ with absorption coefficient $-(A+B+C)$, minimum 8 active Observations; plus an 8-parameter $+t_{\text{lag}}$ variant, minimum 9 active Observations), ADR-0007 required passing a four-criterion deterministic verification gate on realistic synthetic 14–18 Observation tri-exponential oral Concentration–Time Profiles:

| # | ADR-0007 Verification Gate Criterion | Outcome | Summary Finding |
|---|---|---|---|
| **1** | $< 5\%$ parameter recovery error on noiseless profiles | **PASS** | 7/7 noiseless scenarios (without and with $t_{\text{lag}}$) recovered all macro, micro, physiological, and $t_{\text{lag}}$ parameters within **`< 0.001%`** max relative error. |
| **2** | Reliable convergence without singular Jacobian on 5% CV noisy profiles | **FAIL** | Across 140 realistic 5% CV noisy oral fits (7 scenarios × 20 deterministic seeds), **30/140 (21.4%)** hit a **singular natural Jacobian** (all confluent $k_a \to \alpha$ boundary collapses), **31/140 (22.1%)** non-singular fits exceeded the 100% CV precision guardrail, and only **79/140 (56.4%)** were identifiable (`30 + 31 + 79 = 140`). Identical boundary-collapse rates persisted even when Levenberg–Marquardt was **oracle-seeded at the exact ground-truth parameters**, proving the failure is intrinsic to the 4-exponential WLS objective rather than seeding or optimization. By contrast, shipped **3-Comp IV Bolus** ($n=17$) passed **20/20 (100%)** on the exact same 20 noise seeds. |
| **3** | Winning $AIC_c$ over 2-Compartment Extravascular on true 3-Compartment oral profiles | **FAIL (noisy)** | Passed noiseless ($\Delta AIC_c = -416.7$ to $-557.2$), but on 5% CV noisy profiles raw $AIC_c$ win rates fell to **55–60%** on $n=14\text{–}15$, and identifiable $AIC_c$ win rates fell to **69/140 (49.3%)** overall (**25–30%** on $n=14\text{–}15$, **45%** on $n=18$ $+t_{\text{lag}}$), vs. **20/20 (100%)** for shipped 3-Comp IV Bolus. |
| **4** | Zero false wins over 2-Compartment Extravascular on true 2-Compartment oral profiles | **PASS** | `0/1` on `2comp-oral` preset (noiseless), `0/20` on 5% CV noisy 2-Comp oral (no lag), and `0/20` on 5% CV noisy 2-Comp oral ($+t_{\text{lag}}$). |

---

## 2. Mathematical Formulation & Prototype Solver Architecture

To guarantee that any gate failure reflected true statistical/mathematical identifiability rather than prototype weakness, the provisional solver used an exact global mammillary diffeomorphism, analytical Jacobians, and deterministic variable-projection seeding:

### 2.1 Forward Model & Exact Global Mammillary Bijection

A 3-compartment mammillary system with first-order absorption ($k_a > 0$) and optional Absorption Lag Time ($t_{\text{lag}} \ge 0$) has unit IV bolus impulse response:

$$h(t) = c_1 e^{-\alpha t} + c_2 e^{-\beta t} + c_3 e^{-\gamma t}, \qquad \alpha > k_{21} > \beta > k_{31} > \gamma > 0, \qquad c_1 + c_2 + c_3 = 1$$

Convolving $h(t)$ with first-order extravascular input $S_0 k_a e^{-k_a \tau}$ (where $S_0 = F \cdot D / V_c$ and $\tau_{\text{post}} = \max(0, t - t_{\text{lag}})$) gives the impulse-Bateman form with $D_j = S_0 c_j > 0$:

$$C(t) = D_1\,B(k_a, \alpha, \tau_{\text{post}}) + D_2\,B(k_a, \beta, \tau_{\text{post}}) + D_3\,B(k_a, \gamma, \tau_{\text{post}})$$

where $B(k_a, \lambda, t) = \frac{k_a}{k_a - \lambda}(e^{-\lambda t} - e^{-k_a t})$ (smoothly evaluated across the confluent limit $k_a \to \lambda$ via 4th-order Taylor expansion in `evaluateBatemanFactor`). Equivalently, for $k_a \notin \{\alpha, \beta, \gamma\}$:

$$C(t) = A e^{-\alpha \tau_{\text{post}}} + B e^{-\beta \tau_{\text{post}}} + C e^{-\gamma \tau_{\text{post}}} - (A + B + C) e^{-k_a \tau_{\text{post}}}$$

with $A = D_1 \frac{k_a}{k_a - \alpha}$, $B = D_2 \frac{k_a}{k_a - \beta}$, $C = D_3 \frac{k_a}{k_a - \gamma}$.

Every tuple $(D_1, \alpha, D_2, \beta, D_3, \gamma)$ with $D_1, D_2, D_3 > 0$ and $\alpha > \beta > \gamma > 0$ maps bijectively onto positive mammillary micro-constants $(S_0, k_{10}, k_{12}, k_{21}, k_{13}, k_{31})$ with $k_{21} > k_{31} > 0$ via `deriveThreeCompMicroFromMacro(D1, alpha, D2, beta, D3, gamma)`, eliminating inner-loop cubic eigenvalue solves while guaranteeing physically realizable mammillary kinetics everywhere in log-parameter space.

### 2.2 Stage 1 Seeding & Stage 2 Analytical-Jacobian Weighted LM

- **Stage 1 Triple Feathering:** Terminal line $C e^{-\gamma t}$ anchored on the active Terminal Phase; first peel $R_1(t) = C_{\text{obs}}(t) - C e^{-\gamma t}$ split deterministically across post-$T_{\max}$ candidate breakpoints into intermediate $B e^{-\beta t}$ and second-peel rapid $A e^{-\alpha t}$; third peel $R_3(t) = A e^{-\alpha t} + B e^{-\beta t} + C e^{-\gamma t} - C_{\text{obs}}(t)$ on rising points for $k_a$; converted via $D_j = \text{coeff}_j \cdot (k_a - \lambda_j) / k_a$.
- **Deterministic Fallback Grid with 3×3 Variable Projection:** Rate tuples $(\alpha, \beta, \gamma, k_a)$ anchored on (i) fitted 2-Comp Extravascular solutions (fast-phase and slow-phase splits), (ii) mammillary micro-parameter physiological presets (`deriveThreeCompMacroFromMicro`), and (iii) time-span logarithmic spreads. For each candidate rate tuple, optimal amplitudes $(D_1, D_2, D_3)$ were solved directly via a 3×3 weighted linear least-squares normal system (`solveLinearSystem`).
- **Stage 2 Weighted LM:** Default $1/C^2$ weighting (`DEFAULT_WEIGHTING_SCHEME`), exact analytical Jacobian of $B(k_a, \lambda, t)$ with respect to $(D_1, \alpha, D_2, \beta, D_3, \gamma, k_a[, t_{\text{lag}}])$, canonical branch mapping ($k_a > \alpha > \beta > \gamma$ whenever $r_2 > k_{21} > r_3 > k_{31} > r_4$), and ADR-0007 covariance/identifiability guardrails (`computeParameterCovariance`, `invertMatrix(jtj, 1e-12)`, rate separation $\alpha/\beta \ge 1.25$, $\beta/\gamma \ge 1.25$, $\max(k_a, \lambda_j)/\min(k_a, \lambda_j) \ge 1.05$, amplitude fraction $\ge 1\%$, and `%CV <= 100%`).
- **Oracle-Seeded Upper-Bound Control:** Separate evaluation initializing LM directly at the exact ground-truth parameter vector $[D_1, \alpha, D_2, \beta, D_3, \gamma, k_a[, t_{\text{lag}}]]$ to isolate intrinsic WLS/Fisher-information limits from initial-estimate quality.

---

## 3. Reproducible Benchmark Specification

### 3.1 Deterministic Noise Generator

Proportional 5% CV assay noise multipliers were generated via Mulberry32 PRNG + uncapped Box–Muller Gaussian draws (clamped only at a positive physical floor of `0.1`):

```ts
// seed = 90000 + s * 173 for s = 1..20 (true 3-Comp EV & shipped controls)
// seed = 70000 + s * 97  for s = 1..20 (true 2-Comp EV no-lag false-win control)
// seed = 80000 + s * 101 for s = 1..20 (true 2-Comp EV +t_lag false-win control)
// C_noisy(t_i) = C_true(t_i) * max(0.1, 1 + 0.05 * z_i),  z_i ~ N(0, 1)
```

### 3.2 Synthetic Scenarios & Exact Sampling Schedules

All profiles used canonical units (`time: 'h'`, `concentration: 'mg/L'`, `dose: 'mg'`), regulatory BLQ policy, and default $1/C^2$ weighting:

| ID | Description | Dose (mg) | $(D_1, \alpha)$ | $(D_2, \beta)$ | $(D_3, \gamma)$ | $k_a$ ($\text{h}^{-1}$) | $t_{\text{lag}}$ (h) | $n$ | Quantifiable Sampling Times (h) [BLQ Times] |
|---|---|---:|---|---|---|---|---:|---:|---|
| **S1** | Well-separated 3C oral | 400 | `(44, 1.5)` | `(24, 0.25)` | `(12, 0.03)` | `4.5` | — | 18 | `[0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 18, 24, 36, 48, 72]` `[0]` |
| **S2** | Fast-abs. 3C oral (IV3 analog) | 400 | `(60, 4.0)` | `(16, 0.5)` | `(4, 0.05)` | `10.0` | — | 17 | `[0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 18, 24, 48]` `[0]` |
| **S3** | Moderate-separation 3C oral | 500 | `(50, 1.2)` | `(35, 0.2)` | `(15, 0.03)` | `3.5` | — | 15 | `[0.15, 0.3, 0.5, 0.8, 1.2, 1.8, 2.5, 4, 6, 9, 14, 20, 30, 48, 72]` `[0]` |
| **S4** | Clinical long-tail 3C oral | 100 | `(12, 1.0)` | `(5.6, 0.14)` | `(2.4, 0.015)` | `3.0` | — | 18 | `[0.15, 0.3, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 18, 24, 36, 48, 72, 120]` `[0]` |
| **S5** | Lower-$n$ 14-obs 3C oral | 400 | `(44, 1.5)` | `(24, 0.25)` | `(12, 0.03)` | `4.5` | — | 14 | `[0.12, 0.25, 0.5, 0.8, 1.2, 2, 3.5, 6, 10, 16, 24, 36, 48, 72]` `[0]` |
| **S6** | Delayed 3C oral ($+t_{\text{lag}}$) | 400 | `(44, 1.5)` | `(24, 0.25)` | `(12, 0.03)` | `4.5` | `1.0` | 18 | S1 timestamps shifted `+1.0` `[0, 0.5, 0.75]` |
| **S7** | Delayed fast-abs. 3C oral | 400 | `(60, 4.0)` | `(16, 0.5)` | `(4, 0.05)` | `10.0` | `0.75` | 16 | `[0.82, 0.9, 1.0, 1.15, 1.35, 1.6, 2.0, 2.75, 3.75, 5.0, 7.0, 10.0, 14.0, 20.0, 30.0, 48.0]` `[0, 0.5]` |
| **X** *(boundary extreme)* | Artificially ultra-separated (400× span) | 400 | `(50, 2.0)` | `(25, 0.25)` | `(10, 0.025)` | `10.0` | — | 18 | `[0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8, 12, 18, 24, 36, 48, 72]` `[0]` |

---

## 4. Complete Empirical Results

### 4.1 Criterion 1 & 3 (Noiseless Profiles)

| Scenario | $n$ | Max Relative Param Error | Converged | Singular $J$ | Identifiable | $\text{WRSS}_3$ | $\text{WRSS}_2$ | $\Delta AIC_c$ ($3\text{C} - 2\text{C}$) |
|---|---:|---:|:---:|:---:|:---:|---:|---:|---:|
| **S1** | 18 | `0.000%` | Yes | No | Yes | `1.15e-28` | `5.07e-2` | `-547.2` |
| **S2** | 17 | `0.000%` | Yes | No | Yes | `4.41e-28` | `2.57e-1` | `-544.0` |
| **S3** | 15 | `0.000%` | Yes | No | Yes | `7.68e-28` | `3.38e-2` | `-447.8` |
| **S4** | 18 | `0.000%` | Yes | No | Yes | `3.09e-28` | `8.81e-2` | `-557.2` |
| **S5** | 14 | `0.000%` | Yes | No | Yes | `6.05e-28` | `3.50e-2` | `-416.7` |
| **S6** ($+t_{\text{lag}}$) | 18 | `0.000%` | Yes | No | Yes | `7.86e-29` | `4.41e-2` | `-542.6` |
| **S7** ($+t_{\text{lag}}$) | 16 | `0.000%` | Yes | No | Yes | `7.73e-28` | `2.39e-1` | `-506.9` |

### 4.2 Criterion 2 & 3 (5% CV Uncapped Noise, 20 Seeds Each — Multi-Seed Feathering + Grid)

Evaluated under consistent natural-coordinate covariance (`computeParameterCovariance`), where `SINGULAR_JACOBIAN`, non-singular `HIGH_PARAMETER_CV` ($>100\%$), and `Identifiable` are mutually exclusive and partition every scenario exactly (`Singular + HighCV + Identifiable = 20`):

| Scenario | $n$ | Converged | Singular $J$ (all $k_a \to \alpha$) | Non-Sing. %CV $>100\%$ | Identifiable | Raw $AIC_c$ Win | Id. + $AIC_c$ Win | Median Max %CV |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **S1** | 18 | 20/20 | 4/20 | 5/20 | 11/20 | 19/20 | 11/20 | 48% |
| **S2** | 17 | 20/20 | 4/20 | 2/20 | 14/20 | 20/20 | 14/20 | 30% |
| **S3** | 15 | 20/20 | 6/20 | 3/20 | 11/20 | 12/20 | 5/20 | 58% |
| **S4** | 18 | 20/20 | 3/20 | 4/20 | 13/20 | 20/20 | 13/20 | 45% |
| **S5** | 14 | 19/20 | 4/20 | 7/20 | 9/20 | 11/20 | 6/20 | 65% |
| **S6** ($+t_{\text{lag}}$) | 18 | 20/20 | 6/20 | 4/20 | 10/20 | 16/20 | 9/20 | 57% |
| **S7** ($+t_{\text{lag}}$) | 16 | 20/20 | 3/20 | 6/20 | 11/20 | 20/20 | 11/20 | 77% |
| **Total (3C EV)** | **14–18** | **139/140 (99.3%)** | **30/140 (21.4%)** | **31/140 (22.1%)** | **79/140 (56.4%)** | **118/140 (84.3%)** | **69/140 (49.3%)** | — |

### 4.3 Oracle-Seeded Ground-Truth Control & Shipped-Model Controls (Same 20 Seeds)

Initializing LM directly at the **exact true parameter values** confirms that initial-estimate quality is NOT the bottleneck:

| Model / Scenario (20 seeds × 5% CV uncapped) | $n$ | Non-Sing. Natural $J$ | $k_a \to \alpha$ Collapse | Identifiable | Raw $AIC_c$ Win | Id. + $AIC_c$ Win |
|---|---:|---:|---:|---:|---:|---:|
| **Oracle-seeded S1** ($k_a/\alpha=3, \alpha/\beta=6, \beta/\gamma=8.3$) | 18 | 16/20 (80%) | 4/20 | 13/20 (65%) | 19/20 | 13/20 (65%) |
| **Oracle-seeded S2** ($k_a/\alpha=2.5, \alpha/\beta=8, \beta/\gamma=10$) | 17 | 16/20 (80%) | 4/20 | 15/20 (75%) | 20/20 | 15/20 (75%) |
| **Oracle-seeded S3** ($k_a/\alpha=2.9, \alpha/\beta=6, \beta/\gamma=6.7$) | 15 | 14/20 (70%) | 6/20 | 12/20 (60%) | 12/20 | 6/20 (30%) |
| **Oracle-seeded S5** (S1 on 14 obs) | 14 | 16/20 (80%) | 4/20 | 9/20 (45%) | 11/20 | 6/20 (30%) |
| **Oracle-seeded S6** ($+t_{\text{lag}}=1.0$) | 18 | 14/20 (70%) | 6/20 | 10/20 (50%) | 16/20 | 9/20 (45%) |
| **Oracle-seeded S7** ($+t_{\text{lag}}=0.75$) | 16 | 17/20 (85%) | 3/20 | 16/20 (80%) | 20/20 | 16/20 (80%) |
| *Boundary extreme:* **Oracle-seeded X** (400× span, $k_a/\alpha=5$, no lag) | 18 | 19/20 (95%) | 1/20 | 19/20 (95%) | 20/20 | 19/20 (95%) |
| *Control:* **Shipped 3-Comp IV Bolus** (6 params, same disposition as S2) | 17 | **20/20 (100%)** | N/A | **20/20 (100%)** | **20/20 (100%)** | **20/20 (100%)** |
| *Control:* **Shipped 2-Comp Extravascular** (5 params, $k_a/\alpha=2.8$) | 15 | **18/20 (90%)** | — | **16/20 (80%)** | — | — |

### 4.4 Criterion 4 (True 2-Compartment Extravascular False-Win Controls)

| True 2-Comp Extravascular Control | Lower $AIC_c$ for 3C EV | Identifiable False Wins |
|---|---:|---:|
| Built-in `2comp-oral` preset (noiseless; $AIC_{c,3}=-319.18$ vs. $AIC_{c,2}=-332.22$) | 0/1 | **0/1** |
| 20 × 5% CV noisy true 2-Comp oral (no lag, $n=15$, `seed = 70000 + s * 97`) | 0/20 | **0/20** |
| 20 × 5% CV noisy true 2-Comp oral ($+t_{\text{lag}}=1.0$, $n=15$, `seed = 80000 + s * 101`) | 0/20 | **0/20** |

---

## 5. Mathematical Root-Cause Analysis

### 5.1 Confluent Absorption–Distribution Boundary Collapse ($k_a \to \alpha$)

In IV Bolus 3-Compartment profiles, the rapid distribution phase $\alpha$ is directly observable from the first sample ($t \approx 0.05\text{ h}$) with no competing input process, yielding **20/20 (100%)** non-singular, identifiable fits.

In Extravascular 3-Compartment profiles, gut absorption ($k_a$) and rapid shallow-tissue distribution ($\alpha$) operate concurrently across the early peak window ($0 < t \lesssim 2\,T_{\max}$). Expanding the early peak-shaping Bateman basis around the midpoint rate $\bar{r} = \frac{1}{2}(k_a + \alpha)$ with difference $\delta = k_a - \alpha$:

$$\frac{e^{-\alpha t} - e^{-k_a t}}{k_a - \alpha} = t\,e^{-\bar{r} t}\left(1 + \frac{\delta^2 t^2}{24} + \frac{\delta^4 t^4}{1920} + \cdots\right)$$

Because this basis is an **even function of $\delta$**:
1. A slightly broader peak requires $\delta^2 > 0$ (two distinct real rate constants $k_a \neq \alpha$).
2. A slightly sharper peak — occurring in **20–30% of realizations** purely from normal 5% CV proportional assay scatter near $T_{\max}$ — mathematically prefers $\delta^2 < 0$ (complex-conjugate poles $\bar{r} \pm i\omega$, forbidden for real-valued compartmental rate constants).
3. Consequently, the global real-exponential WLS minimum is pushed onto the confluent boundary $\delta = 0$ ($k_a = \alpha$).
4. At $k_a = \alpha$, $\frac{\partial}{\partial \delta}\left(1 + \frac{\delta^2 t^2}{24}\right)\big|_{\delta=0} = 0$, so the Jacobian columns $\partial C/\partial \alpha$ and $\partial C/\partial k_a$ become linearly dependent (collinear). The normal matrix $J_w^T J_w$ loses rank (**`SINGULAR_JACOBIAN`**), and asymptotic parameter standard errors diverge to $\infty$.

### 5.2 Finite-Sample $AIC_c$ Penalty & Degrees-of-Freedom Depletion

Using PK Calculator's regulatory finite-sample $AIC_c$ formulation (`src/pk/fitting/modelDiagnostics.ts`):

$$AIC_c = n\ln\!\left(\frac{\text{WRSS}}{n}\right) + 2k + \frac{2k(k+1)}{n - k - 1}$$

Moving from 2-Comp Extravascular ($k = 5$; $k = 6$ with $+t_{\text{lag}}$) to 3-Comp Extravascular ($k = 7$; $k = 8$ with $+t_{\text{lag}}$) imposes a severe penalty on realistic single-subject sample sizes ($n = 14\text{–}16$):

| Sample Size $n$ | Regime | 2-Comp Penalty | 3-Comp Penalty | Extra $\Delta\text{Penalty}$ | Required WRSS Reduction Factor Just to Tie |
|---:|---|---:|---:|---:|---:|
| 14 | No lag ($k = 5 \to 7$) | `17.50` | `32.67` | **`+15.17`** | **`2.96×`** |
| 14 | $+t_{\text{lag}}$ ($k = 6 \to 8$) | `24.00` | `44.80` | **`+20.80`** | **`4.42×`** |
| 16 | $+t_{\text{lag}}$ ($k = 6 \to 8$) | `21.33` | `36.57` | **`+15.24`** | **`2.59×`** |
| 18 | No lag ($k = 5 \to 7$) | `15.00` | `25.20` | **`+10.20`** | **`1.76×`** |

Under 5% CV assay noise, only 2–4 early samples sit on the rising/peak limb to simultaneously resolve $t_{\text{lag}}$, $k_a$, and $\alpha$. Even when the Jacobian remains nonsingular, collinearity drives `%CV > 100%` in another **22.1%** of noisy fits, while the noise floor masks the subtle bend between $\alpha$ and $\beta$ enough for 2-Comp Extravascular to win $AIC_c$ on **40–45%** of $n = 14\text{–}15$ replicates.

---

## 6. Why Alternative Algorithms Cannot Overcome This Boundary (and What Actually Does)

### 6.1 Methods That Cannot Beat the Wall in Single-Subject Unregularized WLS
- **Alternative optimizers** (BFGS, Nelder–Mead, Differential Evolution, Golub–Pereyra Variable Projection, Prony/ESPRIT, denser multi-start grids): The oracle-seeded control proves the global WLS minimum itself sits at $k_a = \alpha$; any exact global optimizer converges to the same singular boundary.
- **Alternative parameterizations** (micro-constants $k_{10}, k_{12}, k_{21}, k_{13}, k_{31}$ vs. macro-exponentials $A, B, C$ vs. impulse-Bateman vs. log-rates): By Cramér–Rao invariance under smooth bijections, reparameterization cannot create Fisher information absent from the data. Column-balanced log-space covariance resolved numerical inversion scaling on $+t_{\text{lag}}$ runs (`!singLog = 20/20` on S6–S7), yet the identical collapsed fits still produced `COLLAPSED_PHASES` ($k_a = \alpha$) and astronomical `%CV` ($> 10^{12}\%$), leaving identifiable recovery unchanged.
- **Hard separation constraints ($k_a \ge 1.3\,\alpha$) or silent L2 regularization:** Pinning against an artificial inequality boundary invalidates unconstrained asymptotic $(J^T J)^{-1}$ covariance/CI inference and biases drugs whose true $k_a$ lies near $\alpha$; silent ridge penalties smuggle undisclosed priors into a deterministic regulatory workbench.

### 6.2 Approaches That Genuinely Resolve Identifiability
1. **Simultaneous IV + Oral fitting (within-subject crossover):** IV data identifies $(\alpha, \beta, \gamma, V_c, V_2, V_3, Q_2, Q_3, CL)$ with 100% reliability (confirmed by the 20/20 IV Bolus control), leaving the oral profile to estimate only $(k_a, F, t_{\text{lag}})$.
2. **Population PK / NLME (V3 roadmap):** Pooling multi-subject cohorts with mixed effects ($\theta, \omega^2$) stabilizes early-phase $(k_a, \alpha)$ separation across individual noise realizations.
3. **MAP-Bayesian estimation with explicit priors (V4 roadmap):** Transparent, user-declared population priors regularize the Fisher information matrix cleanly.
4. **Ultra-rich low-CV sampling or extreme rate separation:** Dense early sampling ($\ge 25\text{–}30$ samples with 5–6 strictly pre-$T_{\max}$ observations and $\le 2\%$ assay CV) or artificially wide separation (Scenario X: 400× rate span, $k_a/\alpha = 5$, passing 19/20) — conditions rarely met in routine single-subject clinical oral PK studies.

---

## 7. Publication-Ready Limitations & Scope-Boundary Summary

*(Draft prose suitable for direct adaptation into the Discussion / Scope Boundaries & Limitations section of the planned PK Calculator software/validation manuscript.)*

> **Single-Subject Identifiability Boundary for Higher-Order Extravascular Models.** While PK Calculator supports deterministic 3-compartment linear fitting for IV Bolus and IV Infusion profiles (6 parameters), 3-compartment extravascular modeling (7 parameters; 8 with $t_{\text{lag}}$) was deliberately excluded from the single-profile engine following an empirical Monte Carlo verification gate (ADR-0007). Across 140 deterministic 5% CV proportional-noise simulations spanning seven realistic 14–18 observation tri-exponential oral profiles (with and without $t_{\text{lag}}$), a full analytical-Jacobian weighted Levenberg–Marquardt implementation achieved `< 0.001%` noiseless recovery and zero false wins (`0/41`) on true 2-compartment oral profiles, yet suffered **21.4% (30/140)** singular Jacobians due to confluent absorption–distribution boundary collapse ($k_a \to \alpha$), **22.1% (31/140)** non-singular fits exceeding the 100% CV precision guardrail, and only **49.3% (69/140)** identifiable $AIC_c$ wins over 2-compartment extravascular modeling. Identical boundary-collapse rates persisted when optimization was oracle-seeded at the exact ground-truth parameters, whereas 3-compartment IV bolus achieved **100% (20/20)** non-singular, identifiable $AIC_c$ wins under the exact same 20 noise realizations. Because concurrent first-order absorption masks rapid initial distribution in single-subject oral data, reliable 3-compartment oral identification requires simultaneous IV/oral crossover data, population nonlinear mixed-effects modeling (planned for V3), or explicit MAP-Bayesian priors (planned for V4) rather than unconstrained single-profile nonlinear least squares.

# PK Calculator

Regulatory-grade deterministic single-profile pharmacokinetic analysis, structural model identification, transparent mathematical derivation, and target-based clinical dosing calculation.

## Language

### Data & Profiles

**Concentration–Time Profile**:
An ordered series of Observations from one subject following a single Dosing Event, an explicit multi-dose Dosing History, or a repeating Steady-State Interval, together with a single shared Administration Route, dose(s), and units.
_Avoid_: dataset, curve, run, series

**Observation**:
A single `(time, concentration)` measurement within a Concentration–Time Profile, carrying optional status flags for BLQ, manual exclusion, or Terminal Phase membership.
_Avoid_: data point, row, sample, reading

**Dosing Event**:
A single administered dose (`time`, `amount`, and optional infusion duration $T_{\text{inf}}$) within a Concentration–Time Profile.
_Avoid_: dose row, administration

**Dosing History**:
An explicit chronological series of two or more Dosing Events in a Concentration–Time Profile, modeled via linear superposition or piecewise ODE integration across events.
_Avoid_: dose list, multi-dose schedule, input regimen

**Dosing Interval ($\tau$)**:
The elapsed time between consecutive scheduled Dosing Events.
_Avoid_: frequency, gap, period

**Steady-State Interval**:
A single repeating Dosing Interval $[0, \tau]$ assumed to be at pharmacokinetic steady state, parameterized by repeating maintenance dose $D$ and $\tau$ without enumerating prior Dosing Events.
_Avoid_: steady-state curve, SS profile

**Dosing Mode**:
How a Concentration–Time Profile's dosing is described: `single` (one Dosing Event), `steady-state-interval` (a Steady-State Interval), or `dosing-history` (a Dosing History). Shown to users as Single Dose, Steady-State Interval, and Multiple Doses.
_Avoid_: dose type, dosing kind

**Administration Route**:
The way the dose enters the body for a Concentration–Time Profile: IV Bolus, IV Infusion (with infusion duration $T_{\text{inf}}$, auto-estimated from the profile and editable post-plot), or Extravascular (oral/IM with first-order absorption and optional post-plot bioavailability $F$).
_Avoid_: dosing type, input route, delivery mode

**BLQ Policy**:
The deterministic rule governing Below Limit of Quantification (`BLQ`, `<LLOQ`, or `0`) Observations: either the regulatory default (treated as `0` before $T_{\max}$ for trapezoidal AUC and omitted after $T_{\max}$ / in log-linear regression) or omit-all.
_Avoid_: zero handling, missing value filter

**Verification Preset**:
A built-in textbook Concentration–Time Profile generated from a Structural Model with known exact parameters, used to verify NCA and Model Identification. In code: `TextbookPreset`.
_Avoid_: sample data, demo profile, example

**Preset Group**:
The Preset Selector section a Verification Preset belongs to: V1 Single-Dose, V2 Higher-Order & Lag Time, or V2 Multi-Dose & Steady State. Every preset belongs to exactly one.
_Avoid_: preset category, preset tab

**Workspace Snapshot**:
A deterministic, versioned JSON export (`schemaVersion`) of the Concentration–Time Profile, analysis overrides (Structural Model, Active NCA Interval, steady-state confirmation), and Clinical Dosing inputs that reproduces the workspace exactly on import. Older schema versions are migrated on load.
_Avoid_: save file, session export, backup

### Modeling & Analysis

**Non-Compartmental Analysis (NCA)**:
Model-independent derivation of exposure and disposition metrics from a Concentration–Time Profile using deterministic Trapezoidal Rule and Terminal Phase calculations: single-dose metrics ($AUC_{0\to t}$, $AUC_{0\to\infty}$, $AUMC$, $MRT$, $C_{\max}$, $T_{\max}$, $\lambda_z$, $t_{1/2}$, $CL$, $V_z$, $V_{ss}$) and steady-state interval metrics ($AUC_{0\to\tau}$, $C_{\min}$, $C_{\text{avg}}$, $\%PTF$, Swing, $CL_{ss}$, $R_{\text{ac}}$).
_Avoid_: model-free stats, summary metrics

**Trapezoidal Rule**:
The numerical integration rule for $AUC$ and $AUMC$ in NCA: either Linear-Up / Log-Down (regulatory default) or pure Linear Trapezoidal.
_Avoid_: AUC method, area formula

**Terminal Phase**:
The log-linear elimination tail of a Concentration–Time Profile (at least three post-$C_{\max}$ positive Observations) selected automatically via the adjusted-$R^2$ rule or overridden manually to estimate $\lambda_z$ and anchor Feathering.
_Avoid_: tail, end slope, last points

**Structural Model**:
A mathematical pharmacokinetic model fitted to a Concentration–Time Profile: 1-Compartment Linear, 2-Compartment Linear, 3-Compartment Linear, or 1-Compartment Michaelis–Menten.
_Avoid_: compartment guess, curve type, equation

**Absorption Lag Time**:
The delay ($t_{\text{lag}} \ge 0$) between an Extravascular dosing event and the onset of first-order drug absorption into the systemic circulation.
_Avoid_: delay time, onset offset, dead time

**Model Identification**:
The process of jointly inferring the Administration Route (plus $T_{\text{inf}}$ when infusion is detected) and ranking candidate Structural Models against a Concentration–Time Profile using curve shape, semi-log curvature, $AIC_c$, residual diagnostics, and parameter identifiability checks.
_Avoid_: compartment guesser, auto-detect, classifier

**Feathering**:
The method-of-residuals graphical peeling procedure on a semi-log plot that isolates one or more earlier exponential phases (distribution, deep-tissue, and/or absorption) by fitting the Terminal Phase and sequentially subtracting extrapolated values from earlier Observations.
_Avoid_: curve peeling, back-projection, stripping

**Linear Superposition**:
The exact Dosing History concentration of a linear Structural Model: the sum over every Dosing Event strictly before $t$ of its single-dose unit response, scaled by its amount relative to Dose 1 and using its own $T_{\text{inf}}$, $C(t) = \sum_{t_j < t} \frac{D_j}{D_1} C_{\text{unit}}(t - t_j)$. Because the sum is strict, an Observation recorded at a dose time is the pre-dose trough $C(t_j^-)$.
_Avoid_: accumulation curve, multi-dose overlay, dose stacking

**Superposition QR Seeding**:
The deterministic Stage 1 fallback for a Dosing History whose first dosing interval holds fewer than three quantifiable Observations, so Feathering cannot peel it: rate constants are anchored on the Terminal Phase $\lambda_z$ and scanned over fixed grids, and each grid point's amplitudes are solved by weighted Householder-QR least squares against the Linear Superposition design matrix. It draws no semi-log Feathering overlay.
_Avoid_: random restarts, multi-start, grid search seed

**Weighting Scheme**:
The variance weight applied to each Observation during nonlinear least-squares regression: Uniform ($1$), Inverse ($1/C$), or Inverse-Squared ($1/C^2$, default).
_Avoid_: error model, scaling factor

**Percent Prediction Error**:
The signed relative difference between an observed concentration and a Structural Model's predicted concentration in base units, expressed as a percentage: $(\text{Observed} - \text{Predicted}) / \text{Predicted} \times 100$ (undefined when $\text{Predicted} \le 0$). Plotted in Residual Diagnostics against time and predicted concentration.
_Avoid_: %PE, relative residual, error %

**Non-Linear Elimination**:
Capacity-limited (Michaelis–Menten) drug elimination parameterized by $V_{\max}$ and $K_m$, where clearance decreases as concentration increases and the semi-log curve bows convexly.
_Avoid_: zero-order kinetics, saturation kinetics

**Periodic Shooting**:
How a Non-Linear Elimination Steady-State Interval is evaluated: the pre-dose trough $C(0^-)$ is solved so that one Dosing Interval of RK4 integration returns to it, $C(\tau^-) = C(0^-)$, by damped Newton iteration (the pre-dose gut amount is periodic in closed form). Linear superposition does not apply under Non-Linear Elimination.
_Avoid_: burn-in, steady-state simulation

**Saturation Boundary**:
The Steady-State Interval limit $V_{\max} = F D / \tau$ at which the regimen's mean input rate equals the elimination capacity, so no periodic steady state exists. Michaelis–Menten Steady-State fits are constrained to $V_{\max} > F D / \tau$; a fit pinned at the boundary is reported unidentifiable.
_Avoid_: overdose limit, toxicity threshold

**Apparent Parameter**:
An extravascular pharmacokinetic parameter scaled by unknown bioavailability $F$ (reported explicitly as $CL/F$ and $V_d/F$ rather than silently assuming $F = 1$).
_Avoid_: estimated CL, unadjusted Vd

**Derivation Trace**:
A deterministic, step-by-step mathematical proof recording each equation, substituted value, intermediate regression, goodness-of-fit metric, and assumption behind a Model Identification verdict, PK parameter, or dosing recommendation.
_Avoid_: explanation, proof text, summary

**Active NCA Interval**:
The one Dosing Interval of a Dosing History (or the Steady-State Interval) over which Multi-Dose NCA metrics are computed: by default the last well-sampled interval (≥ 3 active Observations), or one the user selects.
_Avoid_: selected window, current dose, NCA range

**Profile Dosing**:
The dosing a Concentration–Time Profile actually received (its Dosing Mode, Steady-State Interval $\tau$, or Dosing History), as reported in exports and the Printable Report. Distinct from a Dosage Regimen, which is a prospective Clinical Dosing plan.
_Avoid_: dosing regimen (for observed dosing), dose schedule

### Clinical Dosing

**Dosage Regimen**:
A prescribed or simulated future dosing plan (dose, Dosing Interval $\tau$, optional loading dose, and infusion duration) produced or evaluated in Clinical Dosing.
_Avoid_: dosing history, dosing schedule

**Target-to-Dose Query**:
A clinical calculation that takes a desired plasma concentration target (such as steady-state average, peak/trough window, or adjustment from an observed level) and derives the required Dosage Regimen or adjustment from the active pharmacokinetic parameters.
_Avoid_: clinical prompt, dosing chat, dose guess

**Disposition**:
The concentration response of a linear Structural Model to a unit dose placed directly in the central compartment: a sum of exponential phases (one coefficient and one exponent per compartment) covering distribution and elimination, but not absorption.
_Avoid_: impulse response, unit curve; "disposition" for anything that includes absorption

**Peak Sampling Time**:
The time at which a Dosage Regimen's peak concentration is defined: after the end of the infusion for IV infusions, after the dose otherwise. When unset, the peak is the true steady-state maximum.
_Avoid_: Tmax (the observed time of the maximum), peak time

**Trough Concentration**:
The concentration immediately before the next dose, $C(\tau^-)$. Distinct from the minimum concentration $C_{\min}$, which falls slightly after the next dose when there is an Absorption Lag Time.
_Avoid_: Cmin (for the pre-dose level), lowest level

**Time to Steady State**:
The time after the first maintenance dose (without a loading dose) at which the average concentration over the trailing Dosing Interval reaches 90% of its steady-state value, computed from every exponential phase rather than from a multiple of one half-life.
_Avoid_: 4–5 half-lives, washin time

**Effective Half-Life**:
$\ln 2 \cdot MRT$: a single half-life that summarises how fast a multi-compartment drug accumulates and washes out. It is a guide, not an exact rule: Time to Steady State is solved from every phase. Distinct from the terminal half-life, which a small, slow phase can make much longer.
_Avoid_: terminal half-life (for this quantity), operational half-life

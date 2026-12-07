# PK Calculator

Regulatory-grade deterministic single-profile pharmacokinetic analysis, structural model identification, transparent mathematical derivation, and target-based clinical dosing calculation.

## Language

### Data & Profiles

**Concentration–Time Profile**:
An ordered series of Observations from a single dosing event of one subject (extensible to multiple dosing events in V2 and multi-subject cohorts in V3), together with its Administration Route, dose, and units.
_Avoid_: dataset, curve, run, series

**Observation**:
A single `(time, concentration)` measurement within a Concentration–Time Profile, carrying optional status flags for BLQ, manual exclusion, or Terminal Phase membership.
_Avoid_: data point, row, sample, reading

**Administration Route**:
The way the dose enters the body for a Concentration–Time Profile: IV Bolus, IV Infusion (with infusion duration $T_{\text{inf}}$, auto-estimated from the profile and editable post-plot), or Extravascular (oral/IM with first-order absorption and optional post-plot bioavailability $F$).
_Avoid_: dosing type, input route, delivery mode

**BLQ Policy**:
The deterministic rule governing Below Limit of Quantification (`BLQ`, `<LLOQ`, or `0`) Observations: either the regulatory default (treated as `0` before $T_{\max}$ for trapezoidal AUC and omitted after $T_{\max}$ / in log-linear regression) or omit-all.
_Avoid_: zero handling, missing value filter

### Modeling & Analysis

**Non-Compartmental Analysis (NCA)**:
Model-independent derivation of exposure and disposition metrics ($AUC_{0\to t}$, $AUC_{0\to\infty}$, $AUMC$, $MRT$, $C_{\max}$, $T_{\max}$, $\lambda_z$, $t_{1/2}$, $CL$, $V_z$, $V_{ss}$) from a Concentration–Time Profile using deterministic Trapezoidal Rule and Terminal Phase calculations.
_Avoid_: model-free stats, summary metrics

**Trapezoidal Rule**:
The numerical integration rule for $AUC$ and $AUMC$ in NCA: either Linear-Up / Log-Down (regulatory default) or pure Linear Trapezoidal.
_Avoid_: AUC method, area formula

**Terminal Phase**:
The log-linear elimination tail of a Concentration–Time Profile (at least three post-$C_{\max}$ positive Observations) selected automatically via the adjusted-$R^2$ rule or overridden manually to estimate $\lambda_z$ and anchor Feathering.
_Avoid_: tail, end slope, last points

**Structural Model**:
A mathematical pharmacokinetic model fitted to a Concentration–Time Profile: 1-Compartment Linear, 2-Compartment Linear, or 1-Compartment Michaelis–Menten.
_Avoid_: compartment guess, curve type, equation

**Model Identification**:
The process of jointly inferring the Administration Route (plus $T_{\text{inf}}$ when infusion is detected) and ranking candidate Structural Models against a Concentration–Time Profile using curve shape, semi-log curvature, $AIC_c$, residual diagnostics, and parameter identifiability checks.
_Avoid_: compartment guesser, auto-detect, classifier

**Feathering**:
The method-of-residuals graphical peeling procedure on a semi-log plot that isolates exponential phases (distribution vs. elimination, or absorption vs. elimination) by fitting the Terminal Phase and subtracting extrapolated values from earlier Observations.
_Avoid_: curve peeling, back-projection, stripping

**Weighting Scheme**:
The variance weight applied to each Observation during nonlinear least-squares regression: Uniform ($1$), Inverse ($1/C$), or Inverse-Squared ($1/C^2$, default).
_Avoid_: error model, scaling factor

**Percent Prediction Error**:
The signed relative difference between an observed concentration and a Structural Model's predicted concentration in base units, expressed as a percentage: $(\text{Observed} - \text{Predicted}) / \text{Predicted} \times 100$ (undefined when $\text{Predicted} \le 0$). Plotted in Residual Diagnostics against time and predicted concentration.
_Avoid_: %PE, relative residual, error %

**Non-Linear Elimination**:
Capacity-limited (Michaelis–Menten) drug elimination parameterized by $V_{\max}$ and $K_m$, where clearance decreases as concentration increases and the semi-log curve bows convexly.
_Avoid_: zero-order kinetics, saturation kinetics

**Apparent Parameter**:
An extravascular pharmacokinetic parameter scaled by unknown bioavailability $F$ (reported explicitly as $CL/F$ and $V_d/F$ rather than silently assuming $F = 1$).
_Avoid_: estimated CL, unadjusted Vd

**Derivation Trace**:
A deterministic, step-by-step mathematical proof recording each equation, substituted value, intermediate regression, goodness-of-fit metric, and assumption behind a Model Identification verdict, PK parameter, or dosing recommendation.
_Avoid_: explanation, proof text, summary

### Clinical Dosing

**Target-to-Dose Query**:
A clinical calculation that takes a desired plasma concentration target (such as steady-state average, peak/trough window, or adjustment from an observed level) and derives the required dosage regimen or adjustment from the active pharmacokinetic parameters.
_Avoid_: clinical prompt, dosing chat, dose guess

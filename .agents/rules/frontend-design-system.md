---
trigger: glob
globs:
  - src/ui/**
---

# PK Calculator Frontend Design System (Material 3 Expressive)

Follow this visual and product-flow specification for all UI work (including V2–V5 milestones):

## 1. Product Flow & Entry Architecture
- **Landing Page First (`LandingStage`)**: First-time visits open on a crisp, uncluttered Material 3 Expressive Landing Page presenting both primary pathways:
  1. **Guided 4-Step PK Analysis**: `Input & Dose` → `Plot & Model ID` → `Parameters & Proof` → `Clinical Dosing`
  2. **Direct Clinical Dosing**: One-click standalone Target-to-Dose / Michaelis–Menten dosing without concentration–time sampling.
- **One entry per route**: Each pathway has exactly one button (the hero CTAs). The 4-step flow is an explanatory ordered list, not a second set of buttons.
- **Contextual Actions**: Never display `Export JSON` or `Reset / New Profile` on an empty blank workspace (`selectHasWorkspaceData(state)`). Keep sample/textbook presets as a quiet secondary utility — never above the user's primary inputs.
- **3-Mode Dose Setup (`DoseSetupCard`)**: Keep **Single Dose** as the minimal zero-friction default; switch among **Single Dose**, **Steady-State Interval**, and **Multiple Doses** via a `ConnectedButtonGroup`, revealing the $[0, \tau]$ Dosing Interval field or the Quick-Repeat generator + editable Dosing Events table (`DosingHistoryEditor`) only when selected.
- **One Observations pane**: Every way to fill Observations (`Manual Entry` table with its BLQ Policy, `Upload CSV/TSV`, `Paste Data`, `Presets`) lives in `ObservationsPane` behind a `ConnectedButtonGroup` pill switcher, in that order. Presets are chips grouped by `groupTextbookPresets()` under small uppercase group labels (**V1 Single-Dose**, **V2 Higher-Order & Lag Time**, then **V2 Multi-Dose & Steady State**), each group a labelled `role="group"` nested in the `Textbook verification presets` group; a new preset must be assigned a group in the exhaustive `PRESET_GROUP_BY_ID`. Selecting a preset populates and renders the live editable Concentration–Time table directly beneath the preset chips.
- **Controls sit with what they change**: A switch that changes the plots (Dual / Linear / Semi-Log) sits in the plots' own toolbar; a switch that changes how the stage behaves (plot click mode) sits with the stage header.
- **Centered-to-Split Progressive Layouts**: Both **Stage 1 (`InputDoseStage`)** and **Stage 4 (`ClinicalDosingStage`)** center their input column at full comfortable width while empty/unready (never rendering decorative placeholder charts) and transition to a 2-pane split layout (`data-layout="split"`) once the profile gate passes (Stage 1) or dosing results exist (Stage 4).
- **Fitting Status (ADR-0008)**: Structural Model fitting runs in a Web Worker. Before the first result for a ready profile, Stages 2 and 3 render `ModelingFitPlaceholder` ("Fitting Structural Models…"), never the Locked gate card. While a newer fit runs, keep the last results on screen and show the inline `ModelingUpdatingNotice` ("Updating model fit…") in the stage header; never blank plots or tables on each keystroke. Disable `Export Parameters CSV` and `Print / Save as PDF` while that notice shows, since the visible fit belongs to the previous profile.
- **Lazy stages and formulas (ADR-0010)**: Parameters & Proof, Clinical Dosing and the Printable Report load on demand (`src/ui/lazyStages.tsx`) behind one `<Suspense>` boundary in `App` that shows `StageLoadingFallback`. `KatexFormula` loads KaTeX on first use and holds the formula's slot with an empty `aria-busy` span. A chunk that fails to load is contained by `LoadErrorBoundary`: a stage shows `StageLoadErrorFallback` with a Reload button, a formula shows its LaTeX source. New heavy stages or libraries follow the same pattern rather than growing the initial load.
- **Stage 2 Stage 1 summary (`feathering-summary-bar`)**: Label how Stage 1 seeded the fit with `summarizeStage1` (`Stage 1 Feathering`, `Steady-State Feathering`, `First-Interval Feathering`, or `Superposition QR`), never a hand-written status chain. When a Dosing History was seeded by Superposition QR, disable the `Feathering Overlay` toggle with a tooltip, since there are no peeled semi-log lines to draw. The fitted curve on a Dosing History is one continuous superposed path sampled at every Dosing Event (pre-dose trough, bolus jump, infusion end, absorption onset), drawn alongside the `D1`, `D2`, … markers.
- **Stage 3 (`ParametersProofStage`) Hierarchy**: Render the Compartmental Model Schematic directly above the numerical compartmental parameters, keep the Trapezoidal Integration Audit collapsed as a tile inside the Derivation Trace panel, and right-align the `Continue to Clinical Dosing` CTA inside the export bar. On **Multi-Dose / Steady-State Interval** profiles, `NcaSummaryPanel` adds an interval/steady-state status bar (`ConnectedButtonGroup` for 2–5 sampled intervals, M3 chips for 6+, plus the steady-state confirmation toggle), preserves the 12-card `data-count={12}` primary grid, and renders observed Accumulation Ratios in a 4-card `data-count={4}` sub-grid; `ConcentrationTimePlot` shades linear AUC strictly over the active NCA interval.

## 2. Authentic Material 3 Expressive Tonal Harmony
- **Single-Seed Palette (`#6750A4` Violet-Plum)**:
  - Light surface `#FEF7FF`, containers `#FFFFFF` / `#F7F2FA` / `#F3EDF7` / `#ECE6F0`.
  - Dark surface `#141218`, containers `#0F0D13` / `#1D1B20` / `#211F26` / `#2B2930` / `#36343B`.
- **Unified Interactive Controls**: ALL active nav pills, active segmented controls, chips, and primary buttons must stay within the `primary` / `primary-container` / `secondary-container` tonal family. Never mix clashing green segmented toggles alongside violet nav pills.
- **Data & Alert Colors Only**: Reserve botanical teal-mint (`--pk-kinetic`) for fitted curves and ready status dots, rose (`--pk-plot-terminal`) for terminal slopes, warm amber (`--pk-caution-*`) for clinical cautions, and M3 error crimson strictly for validation/math errors.

## 3. Typography, Shape & Charts
- **Fonts**: `Plus Jakarta Sans` (tight `-0.035em` expressive display headings) and `JetBrains Mono` (`tabular-nums`) for numeric values, units, tables, and axis ticks.
- **Shape & Elevation**: Large expressive `28px–32px` container corners with tonal surface separation (zero harsh wireframe borders in dark mode).
- **Charts**: Keep all scientific plotting in `src/ui/charts/` using D3 scales + React SVG, keep `src/export/plotExport.ts` synchronized with `src/ui/theme/tokens.css`, and preserve `@media print` rules.

## 4. Primitives Layer (ADR 0004)
- **Compose, never hand-write controls**: Feature components use the primitives in `src/ui/components/`. Never write control markup or control CSS classes inside `src/ui/workbench/`. The legacy `md-segmented` track survives only on the Clinical Dosing mode tablist until a Tabs primitive replaces it; do not reuse it.
- **Single-select choices** of 2–5 short options use `ConnectedButtonGroup` (M3 Expressive connected button group: 2px gaps, fully round outer corners, 8px inner corners, the selected button morphs fully round). It hugs its content by default; pass `fill` only when it should span its container with equal segments. A four-option `fill` group folds into a 2×2 block in columns under 360px. Six or more options (such as the verification presets) are chips, not a button group.
- **A missing primitive is a new primitive**: if a feature needs a control the layer lacks, add it to `src/ui/components/` with its own test file, rather than styling one inline.

## 5. Motion & Grids
- **Expressive motion, one place (ADR 0005)**: Time every transition and animation with `--md-sys-motion-expressive-*` tokens (spatial for position/size/shape, effects for colour/opacity). Declare them only in `src/ui/theme/motion.css`, or in a primitive's own stylesheet. Add motion where it shows what changed (state, press, arrival, data); never decorative loops. `prefers-reduced-motion` switches it all off. `src/ui/theme/motionPolicy.test.ts` enforces this.
- **Grids show full rows**: A metric grid sets `data-count` and sits in a `.pk-metrics-host`; it uses only column counts that divide its item count (4 → 2 or 4; 12 → 2, 3, 4 or 6), so no row is left half empty. A new count needs its own column rules. The browser smoke suite checks every such grid.

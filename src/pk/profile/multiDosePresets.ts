import { type TextbookPreset } from './presetTypes';

/** Verification presets dosed more than once: a Steady-State Interval and a Dosing History. */
export const MULTI_DOSE_PRESETS: readonly TextbookPreset[] = [
  {
    id: 'steady-state-oral',
    name: 'Steady-State Interval ([0, τ] Oral)',
    shortLabel: 'Steady-State [0, τ]',
    summary: '300 mg q12h · Repeating [0, 12 h] steady-state oral interval (ka = 1.5, ke = 0.12 h⁻¹, Vd/F = 30 L)',
    subjectId: 'PRESET-SS',
    dose: 300,
    dosingMode: 'steady-state-interval',
    steadyStateInterval: 12,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote:
      'Exact 1-compartment extravascular steady-state interval: D = 300 mg q12h (τ = 12 h), ka = 1.5 h⁻¹, ke = 0.12 h⁻¹, Vd/F = 30 L, CL/F = 3.6 L/h, C_ss(0⁻) = C_ss(12 h) = 3.3749 mg/L.',
    observations: [
      { time: 0, value: 3.3749 },
      { time: 0.25, value: 6.353 },
      { time: 0.5, value: 8.2805 },
      { time: 1, value: 10.208 },
      { time: 1.5, value: 10.752 },
      { time: 2, value: 10.664 },
      { time: 3, value: 9.8173 },
      { time: 4, value: 8.7873 },
      { time: 6, value: 6.9322 },
      { time: 8, value: 5.454 },
      { time: 10, value: 4.2904 },
      { time: 12, value: 3.3749 },
    ],
  },
  {
    id: 'multi-dose-oral',
    name: 'Multi-Dose Dosing History (Loading + Maintenance Oral)',
    shortLabel: 'Multi-Dose History',
    summary:
      '600 mg loading then 300 mg q12h × 3 · Superposed oral Dosing History (ka = 1.2, ke = 0.1 h⁻¹, Vd/F = 40 L)',
    subjectId: 'PRESET-DH',
    doses: [
      { time: 0, amount: 600 },
      { time: 12, amount: 300 },
      { time: 24, amount: 300 },
      { time: 36, amount: 300 },
    ],
    dosingMode: 'dosing-history',
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote:
      'Exact 1-compartment extravascular superposition C(t) = Σ_{t_j < t} D_j·ka/(Vd/F·(ka − ke))·(e^{−ke(t − t_j)} − e^{−ka(t − t_j)}): loading D = 600 mg at 0 h, maintenance 300 mg at 12, 24 and 36 h, ka = 1.2 h⁻¹, ke = 0.1 h⁻¹, Vd/F = 40 L, CL/F = 4 L/h. Observations at 12, 24 and 36 h are pre-dose troughs.',
    observations: [
      { time: 0.5, value: 6.585 },
      { time: 1, value: 9.8778 },
      { time: 2, value: 11.913 },
      { time: 3, value: 11.675 },
      { time: 4, value: 10.834 },
      { time: 6, value: 8.9683 },
      { time: 8, value: 7.3515 },
      { time: 12, value: 4.9286 },
      { time: 24, value: 3.9488 },
      { time: 36, value: 3.6537 },
      { time: 36.5, value: 6.768 },
      { time: 37, value: 8.2449 },
      { time: 38, value: 8.9478 },
      { time: 39, value: 8.5444 },
      { time: 40, value: 7.8662 },
      { time: 42, value: 6.4893 },
      { time: 44, value: 5.3175 },
      { time: 48, value: 3.5648 },
    ],
  },
];

/**
 * Non-Linear Elimination (1-Compartment Michaelis–Menten) presets dosed more than once (#46):
 * phenytoin-like V_d = 50 L, V_max = 20 mg/h, K_m = 4 mg/L.
 */
export const MULTI_DOSE_MICHAELIS_MENTEN_PRESETS: readonly TextbookPreset[] = [
  {
    id: 'multi-dose-michaelis-menten',
    name: 'Multi-Dose Michaelis–Menten (IV Loading + Maintenance)',
    shortLabel: 'Multi-Dose MM History',
    summary:
      '800 mg IV load then 300 mg q24h · Capacity-limited accumulation (Vmax = 20 mg/h, Km = 4 mg/L, Vd = 50 L)',
    subjectId: 'PRESET-MM-DH',
    dosingMode: 'dosing-history',
    doses: [
      { time: 0, amount: 800 },
      { time: 24, amount: 300 },
      { time: 48, amount: 300 },
      { time: 72, amount: 300 },
    ],
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote:
      'Exact piecewise-RK4 1-compartment Michaelis–Menten IV bolus Dosing History: 800 mg at 0 h, 300 mg at 24, 48 and 72 h; Vd = 50 L, Vmax = 20 mg/h, Km = 4 mg/L. Observations at 24, 48 and 72 h are pre-dose troughs.',
    observations: [
      { time: 0.5, value: 15.84 },
      { time: 1, value: 15.681 },
      { time: 2, value: 15.363 },
      { time: 4, value: 14.731 },
      { time: 8, value: 13.484 },
      { time: 12, value: 12.264 },
      { time: 18, value: 10.489 },
      { time: 24, value: 8.7941 },
      { time: 25, value: 14.48 },
      { time: 28, value: 13.546 },
      { time: 36, value: 11.132 },
      { time: 48, value: 7.7699 },
      { time: 49, value: 13.461 },
      { time: 52, value: 12.543 },
      { time: 60, value: 10.179 },
      { time: 72, value: 6.9214 },
      { time: 73, value: 12.617 },
      { time: 76, value: 11.714 },
      { time: 84, value: 9.3959 },
      { time: 96, value: 6.2357 },
      { time: 108, value: 3.6157 },
    ],
  },
  {
    id: 'steady-state-michaelis-menten',
    name: 'Steady-State Michaelis–Menten ([0, τ] Oral)',
    shortLabel: 'Steady-State MM [0, τ]',
    summary:
      '200 mg q12h · Saturable steady-state oral interval using 83% of Vmax (ka = 1.2 h⁻¹, Km = 4 mg/L, Vd/F = 50 L)',
    subjectId: 'PRESET-MM-SS',
    dose: 200,
    dosingMode: 'steady-state-interval',
    steadyStateInterval: 12,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote:
      'Exact periodic 1-compartment Michaelis–Menten extravascular steady state (Newton shooting): D = 200 mg q12h, ka = 1.2 h⁻¹, Vd/F = 50 L, Vmax/F = 20 mg/h, Km = 4 mg/L; F·D/τ = 0.83 Vmax, C_ss(0⁻) = C_ss(12 h) = 18.321 mg/L.',
    observations: [
      { time: 0, value: 18.321 },
      { time: 0.5, value: 19.96 },
      { time: 1, value: 20.783 },
      { time: 1.5, value: 21.159 },
      { time: 2, value: 21.289 },
      { time: 3, value: 21.206 },
      { time: 4, value: 20.946 },
      { time: 6, value: 20.306 },
      { time: 8, value: 19.642 },
      { time: 10, value: 18.98 },
      { time: 12, value: 18.321 },
    ],
  },
];

import { createObservation, parseConcentrationInput } from './observation';
import { createBlankProfile } from './profile';
import {
  DEFAULT_BLQ_POLICY,
  DEFAULT_DOSING_MODE,
  type ConcentrationTimeProfile,
  type DosingMode,
  type ProfileUnits,
} from '../core/types';

export const PRESET_IDS = [
  '1comp-iv-bolus',
  '2comp-iv-bolus',
  '3comp-iv-bolus',
  'iv-infusion',
  '2comp-iv-infusion',
  '3comp-iv-infusion',
  '1comp-oral',
  '2comp-oral',
  '1comp-oral-tlag',
  'steady-state-oral',
  '1comp-michaelis-menten',
] as const;

export type PresetId = (typeof PRESET_IDS)[number];

export function isPresetId(value: unknown): value is PresetId {
  return typeof value === 'string' && (PRESET_IDS as readonly string[]).includes(value);
}

interface RawPresetObservation {
  readonly time: number;
  readonly value: number | string;
}

export interface TextbookPreset {
  readonly id: PresetId;
  readonly name: string;
  readonly shortLabel: string;
  readonly summary: string;
  readonly subjectId: string;
  readonly dose: number;
  readonly dosingMode?: DosingMode;
  readonly steadyStateInterval?: number;
  readonly units: ProfileUnits;
  readonly referenceNote: string;
  readonly observations: readonly RawPresetObservation[];
}

export const TEXTBOOK_PRESETS: readonly TextbookPreset[] = [
  {
    id: '1comp-iv-bolus',
    name: '1-Compartment IV Bolus',
    shortLabel: '1-Comp IV Bolus',
    summary: '500 mg · Monoexponential decay (Vd = 25 L, ke = 0.15 h⁻¹)',
    subjectId: 'PRESET-IV1',
    dose: 500,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote: 'Exact 1-compartment linear IV bolus: C(t) = 20·e^(-0.15t), CL = 3.75 L/h, t½ = 4.62 h.',
    observations: [
      { time: 0.25, value: 19.264 },
      { time: 0.5, value: 18.555 },
      { time: 1, value: 17.214 },
      { time: 2, value: 14.816 },
      { time: 4, value: 10.976 },
      { time: 6, value: 8.1314 },
      { time: 8, value: 6.0239 },
      { time: 12, value: 3.306 },
      { time: 16, value: 1.8144 },
      { time: 24, value: 0.54647 },
    ],
  },
  {
    id: '2comp-iv-bolus',
    name: '2-Compartment IV Bolus',
    shortLabel: '2-Comp IV Bolus',
    summary: '500 mg · Biexponential distribution + elimination (α = 1.5, β = 0.12 h⁻¹)',
    subjectId: 'PRESET-IV2',
    dose: 500,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote: 'Exact 2-compartment IV bolus: C(t) = 40·e^(-1.5t) + 10·e^(-0.12t), Vc = 10 L, CL = 4.55 L/h.',
    observations: [
      { time: 0.25, value: 37.196 },
      { time: 0.5, value: 28.312 },
      { time: 1, value: 17.794 },
      { time: 1.5, value: 12.569 },
      { time: 2, value: 9.8578 },
      { time: 3, value: 7.4211 },
      { time: 4, value: 6.287 },
      { time: 6, value: 4.8725 },
      { time: 8, value: 3.8292 },
      { time: 12, value: 2.3693 },
      { time: 16, value: 1.4661 },
      { time: 24, value: 0.56135 },
    ],
  },
  {
    id: '3comp-iv-bolus',
    name: '3-Compartment IV Bolus',
    shortLabel: '3-Comp IV Bolus',
    summary: '400 mg · Tri-exponential rapid, intermediate & deep-tissue elimination (α = 4.0, β = 0.5, γ = 0.05 h⁻¹)',
    subjectId: 'PRESET-IV3',
    dose: 400,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote:
      'Exact 3-compartment IV bolus: C(t) = 60·e^(-4.0t) + 16·e^(-0.5t) + 4·e^(-0.05t), Vc = 5.0 L, CL = 3.15 L/h, Vss = 41.4 L, Vd,γ = 63.0 L.',
    observations: [
      { time: 0.05, value: 68.719 },
      { time: 0.1, value: 59.419 },
      { time: 0.25, value: 40.143 },
      { time: 0.5, value: 24.482 },
      { time: 0.75, value: 17.837 },
      { time: 1, value: 14.608 },
      { time: 1.5, value: 11.418 },
      { time: 2, value: 9.5255 },
      { time: 3, value: 7.0133 },
      { time: 4, value: 5.4403 },
      { time: 6, value: 3.7599 },
      { time: 8, value: 2.9743 },
      { time: 12, value: 2.2349 },
      { time: 18, value: 1.6283 },
      { time: 24, value: 1.2049 },
      { time: 36, value: 0.6612 },
      { time: 48, value: 0.36287 },
    ],
  },
  {
    id: 'iv-infusion',
    name: '1-Compartment IV Infusion',
    shortLabel: '1-Comp IV Infusion',
    summary: '1000 mg · 2 h zero-order infusion peak then monoexponential decay',
    subjectId: 'PRESET-INF',
    dose: 1000,
    units: { time: 'h', concentration: 'µg/mL', dose: 'mg' },
    referenceNote: 'Exact 1-compartment IV infusion: D = 1000 mg over Tinf = 2 h, Vd = 40 L, CL = 6.0 L/h, ke = 0.15 h⁻¹.',
    observations: [
      { time: 0, value: '0' },
      { time: 0.5, value: 6.0214 },
      { time: 1, value: 11.608 },
      { time: 1.5, value: 16.79 },
      { time: 2, value: 21.598 },
      { time: 3, value: 18.59 },
      { time: 4, value: 16.001 },
      { time: 6, value: 11.853 },
      { time: 8, value: 8.7813 },
      { time: 12, value: 4.8193 },
      { time: 16, value: 2.6449 },
      { time: 24, value: 0.79662 },
    ],
  },
  {
    id: '2comp-iv-infusion',
    name: '2-Compartment IV Infusion',
    shortLabel: '2-Comp IV Infusion',
    summary: '1000 mg · 1 h zero-order infusion with biexponential distribution & elimination (Vancomycin-like)',
    subjectId: 'PRESET-INF2',
    dose: 1000,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote:
      'Exact 2-compartment IV infusion: D = 1000 mg over Tinf = 1 h, A = 45 mg/L (α = 1.5 h⁻¹), B = 15 mg/L (β = 0.10 h⁻¹), Vc = 16.7 L, V₂ = 30.2 L, Vss = 46.9 L, CL = 5.56 L/h, Q = 13.6 L/h.',
    observations: [
      { time: 0, value: '0' },
      { time: 0.25, value: 13.085 },
      { time: 0.5, value: 23.145 },
      { time: 0.75, value: 31.099 },
      { time: 1, value: 37.58 },
      { time: 1.25, value: 29.94 },
      { time: 1.5, value: 24.587 },
      { time: 2, value: 18.116 },
      { time: 3, value: 12.847 },
      { time: 4, value: 10.834 },
      { time: 6, value: 8.6707 },
      { time: 8, value: 7.0891 },
      { time: 12, value: 4.7515 },
      { time: 16, value: 3.185 },
      { time: 24, value: 1.4311 },
    ],
  },
  {
    id: '3comp-iv-infusion',
    name: '3-Compartment IV Infusion',
    shortLabel: '3-Comp IV Infusion',
    summary: '400 mg · 2 h zero-order infusion with tri-exponential rapid, intermediate & deep-tissue decay (α = 4.0, β = 0.5, γ = 0.05 h⁻¹)',
    subjectId: 'PRESET-INF3',
    dose: 400,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote:
      'Exact 3-compartment IV infusion: D = 400 mg over Tinf = 2 h, A = 60 (α = 4.0 h⁻¹), B = 16 (β = 0.5 h⁻¹), C = 4 mg/L (γ = 0.05 h⁻¹), Vc = 5.0 L, CL = 3.15 L/h, Vss = 41.4 L, Vd,γ = 63.0 L.',
    observations: [
      { time: 0, value: '0' },
      { time: 0.25, value: 7.1178 },
      { time: 0.5, value: 11.012 },
      { time: 1, value: 15.609 },
      { time: 1.5, value: 18.814 },
      { time: 2, value: 21.418 },
      { time: 2.1, value: 18.434 },
      { time: 2.25, value: 15.443 },
      { time: 2.5, value: 12.604 },
      { time: 3, value: 9.8926 },
      { time: 4, value: 7.1675 },
      { time: 5, value: 5.5331 },
      { time: 6, value: 4.4853 },
      { time: 8, value: 3.3235 },
      { time: 12, value: 2.3769 },
      { time: 18, value: 1.7138 },
      { time: 24, value: 1.2672 },
      { time: 36, value: 0.69539 },
      { time: 48, value: 0.38164 },
    ],
  },
  {
    id: '1comp-oral',
    name: '1-Compartment Oral (Extravascular)',
    shortLabel: '1-Comp Oral',
    summary: '320 mg · First-order absorption & elimination (Theophylline-like)',
    subjectId: 'PRESET-ORAL',
    dose: 320,
    units: { time: 'h', concentration: 'µg/mL', dose: 'mg' },
    referenceNote: 'Exact 1-compartment extravascular Bateman profile: D = 320 mg, ka = 1.5 h⁻¹, ke = 0.085 h⁻¹, Vd/F = 32 L, CL/F = 2.72 L/h.',
    observations: [
      { time: 0, value: 'BLQ' },
      { time: 0.25, value: 3.0921 },
      { time: 0.5, value: 5.1522 },
      { time: 1, value: 7.3715 },
      { time: 2, value: 8.4157 },
      { time: 3, value: 8.0969 },
      { time: 4, value: 7.519 },
      { time: 6, value: 6.3644 },
      { time: 8, value: 5.3704 },
      { time: 12, value: 3.8226 },
      { time: 16, value: 2.7208 },
      { time: 24, value: 1.3784 },
    ],
  },
  {
    id: '2comp-oral',
    name: '2-Compartment Oral (Extravascular)',
    shortLabel: '2-Comp Oral',
    summary: '500 mg · First-order absorption with biexponential distribution & elimination (ka = 3.0, α = 1.08, β = 0.069 h⁻¹)',
    subjectId: 'PRESET-ORAL2',
    dose: 500,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote:
      'Exact 2-compartment extravascular profile: D = 500 mg, ka = 3.0 h⁻¹, Vc/F = 10 L, V₂/F = 20 L, CL/F = 2.5 L/h, Q/F = 6.0 L/h, Vss/F = 30 L.',
    observations: [
      { time: 0, value: 'BLQ' },
      { time: 0.15, value: 16.943 },
      { time: 0.3, value: 25.783 },
      { time: 0.5, value: 30.354 },
      { time: 0.75, value: 30.317 },
      { time: 1, value: 27.78 },
      { time: 1.5, value: 21.646 },
      { time: 2, value: 16.93 },
      { time: 3, value: 11.828 },
      { time: 4, value: 9.6426 },
      { time: 6, value: 7.7887 },
      { time: 8, value: 6.7096 },
      { time: 12, value: 5.0752 },
      { time: 16, value: 3.8447 },
      { time: 24, value: 2.2066 },
      { time: 36, value: 0.95943 },
    ],
  },
  {
    id: '1comp-oral-tlag',
    name: 'Delayed-Absorption Oral (+t_lag)',
    shortLabel: 'Delayed Oral (+t_lag)',
    summary: '500 mg · Enteric-coated delayed onset (t_lag = 1.25 h, ka = 1.4 h⁻¹, ke = 0.12 h⁻¹)',
    subjectId: 'PRESET-ORAL-LAG',
    dose: 500,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote:
      'Exact 1-compartment extravascular delayed-absorption profile: D = 500 mg, t_lag = 1.25 h, ka = 1.4 h⁻¹, ke = 0.12 h⁻¹, Vd/F = 25 L, CL/F = 3.0 L/h.',
    observations: [
      { time: 0, value: 'BLQ' },
      { time: 0.5, value: 'BLQ' },
      { time: 1, value: 'BLQ' },
      { time: 1.5, value: 5.8134 },
      { time: 1.75, value: 9.7383 },
      { time: 2, value: 12.337 },
      { time: 2.5, value: 15.027 },
      { time: 3, value: 15.844 },
      { time: 4, value: 15.261 },
      { time: 6, value: 12.343 },
      { time: 8, value: 9.7295 },
      { time: 12, value: 6.0215 },
      { time: 16, value: 3.726 },
      { time: 24, value: 1.4267 },
    ],
  },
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
    id: '1comp-michaelis-menten',
    name: '1-Compartment Michaelis–Menten',
    shortLabel: 'Michaelis–Menten',
    summary: '1000 mg · Capacity-limited convex semi-log decay (Phenytoin-like)',
    subjectId: 'PRESET-MM',
    dose: 1000,
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    referenceNote: 'Exact 1-compartment Michaelis–Menten IV bolus: D = 1000 mg, Vd = 40 L, Vmax = 80 mg/h, Km = 4.0 mg/L.',
    observations: [
      { time: 0.5, value: 24.14 },
      { time: 1, value: 23.284 },
      { time: 2, value: 21.587 },
      { time: 4, value: 18.257 },
      { time: 6, value: 15.034 },
      { time: 8, value: 11.952 },
      { time: 10, value: 9.06 },
      { time: 12, value: 6.431 },
      { time: 14, value: 4.1669 },
      { time: 16, value: 2.3901 },
      { time: 18, value: 1.1876 },
      { time: 20, value: 0.5167 },
      { time: 24, value: 0.078032 },
      { time: 28, value: '<0.05' },
    ],
  },
];

const PRESETS_BY_ID = new Map<PresetId, TextbookPreset>(
  TEXTBOOK_PRESETS.map((preset) => [preset.id, preset]),
);

export function getPresetById(id: PresetId): TextbookPreset | undefined {
  return PRESETS_BY_ID.get(id);
}

export function loadPresetProfile(id: PresetId): ConcentrationTimeProfile {
  const preset = PRESETS_BY_ID.get(id);
  if (!preset) {
    throw new Error(`Unknown textbook verification preset: ${id}`);
  }

  const observations = preset.observations.map((entry, idx) => {
    const rawStr = typeof entry.value === 'string' ? entry.value : String(entry.value);
    const parsed = parseConcentrationInput(rawStr);
    return createObservation({
      id: `obs-${idx + 1}`,
      time: entry.time,
      concentration: parsed.concentration,
      rawConcentration: parsed.rawConcentration,
      blq: parsed.blq,
    });
  });

  // Intentionally omit route, infusionDuration, and bioavailability so Model Identification remains unbiased
  return createBlankProfile({
    id: `preset-${preset.id}`,
    subjectId: preset.subjectId,
    label: preset.name,
    units: { ...preset.units },
    blqPolicy: DEFAULT_BLQ_POLICY,
    dosingMode: preset.dosingMode ?? DEFAULT_DOSING_MODE,
    ...(preset.steadyStateInterval !== undefined
      ? { steadyStateInterval: preset.steadyStateInterval }
      : {}),
    dosingEvents: [{ id: 'dose-1', time: 0, amount: preset.dose }],
    bodyWeightKg: null,
    observations,
  });
}

import { type ProfileUnits } from '../core/types';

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
  'multi-dose-oral',
  '1comp-michaelis-menten',
  'multi-dose-michaelis-menten',
  'steady-state-michaelis-menten',
] as const;

export type PresetId = (typeof PRESET_IDS)[number];

export function isPresetId(value: unknown): value is PresetId {
  return typeof value === 'string' && (PRESET_IDS as readonly string[]).includes(value);
}

export const PRESET_GROUP_IDS = ['v1-single-dose', 'v2-multi-dose-higher-order'] as const;
export type PresetGroupId = (typeof PRESET_GROUP_IDS)[number];

export const PRESET_GROUP_LABELS: Readonly<Record<PresetGroupId, string>> = {
  'v1-single-dose': 'V1 Single-Dose',
  'v2-multi-dose-higher-order': 'V2 Multi-Dose & Higher-Order',
};

/** Exhaustive: every new preset must be assigned to a Preset Selector group. */
export const PRESET_GROUP_BY_ID: Readonly<Record<PresetId, PresetGroupId>> = {
  '1comp-iv-bolus': 'v1-single-dose',
  '2comp-iv-bolus': 'v1-single-dose',
  '3comp-iv-bolus': 'v2-multi-dose-higher-order',
  'iv-infusion': 'v1-single-dose',
  '2comp-iv-infusion': 'v2-multi-dose-higher-order',
  '3comp-iv-infusion': 'v2-multi-dose-higher-order',
  '1comp-oral': 'v1-single-dose',
  '2comp-oral': 'v2-multi-dose-higher-order',
  '1comp-oral-tlag': 'v2-multi-dose-higher-order',
  'steady-state-oral': 'v2-multi-dose-higher-order',
  'multi-dose-oral': 'v2-multi-dose-higher-order',
  '1comp-michaelis-menten': 'v1-single-dose',
  'multi-dose-michaelis-menten': 'v2-multi-dose-higher-order',
  'steady-state-michaelis-menten': 'v2-multi-dose-higher-order',
};

export interface PresetDose {
  readonly time: number;
  readonly amount: number;
}

interface RawPresetObservation {
  readonly time: number;
  readonly value: number | string;
}

interface PresetCommon {
  readonly id: PresetId;
  readonly name: string;
  readonly shortLabel: string;
  readonly summary: string;
  readonly subjectId: string;
  readonly units: ProfileUnits;
  readonly referenceNote: string;
  readonly observations: readonly RawPresetObservation[];
}

/** A preset's dosing follows its DosingMode: one dose, a Steady-State Interval, or a Dosing History. */
export type TextbookPreset = PresetCommon &
  (
    | { readonly dosingMode?: 'single'; readonly dose: number }
    | {
        readonly dosingMode: 'steady-state-interval';
        readonly dose: number;
        readonly steadyStateInterval: number;
      }
    | {
        readonly dosingMode: 'dosing-history';
        readonly doses: readonly [PresetDose, ...PresetDose[]];
      }
  );

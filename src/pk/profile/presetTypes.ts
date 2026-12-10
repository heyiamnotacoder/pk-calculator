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

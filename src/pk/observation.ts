import {
  type Observation,
  type ObservationStatusFlags,
  type ProfileUnits,
  type TerminalPhaseOverride,
} from './types';

export const DEFAULT_UNITS: ProfileUnits = {
  time: 'h',
  concentration: 'mg/L',
  dose: 'mg',
};

const BLQ_TEXT_PATTERN = /^(blq|bql|<=?\s*(?:lloq|loq|\d*\.?\d+(?:e[+-]?\d+)?))$/i;

export interface ParsedConcentration {
  readonly concentration: number | null;
  readonly blq: boolean;
  readonly rawConcentration: string;
}

export function parseConcentrationInput(raw: string): ParsedConcentration {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { concentration: null, blq: false, rawConcentration: '' };
  }

  if (BLQ_TEXT_PATTERN.test(trimmed)) {
    return { concentration: 0, blq: true, rawConcentration: trimmed };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { concentration: null, blq: false, rawConcentration: trimmed };
  }

  if (parsed === 0) {
    return { concentration: 0, blq: true, rawConcentration: trimmed };
  }

  return { concentration: parsed, blq: false, rawConcentration: trimmed };
}

export function buildObservationFlags(params: {
  readonly concentration: number | null;
  readonly blq: boolean;
  readonly excluded: boolean;
  readonly terminalOverride: TerminalPhaseOverride;
}): ObservationStatusFlags {
  const blq = params.blq || params.concentration === 0;
  return {
    blq,
    excluded: params.excluded,
    terminalOverride: params.terminalOverride,
  };
}

export interface CreateObservationInput {
  readonly id: string;
  readonly time: number;
  readonly concentration: number | null;
  readonly rawConcentration?: string;
  readonly blq?: boolean;
  readonly excluded?: boolean;
  readonly terminalOverride?: TerminalPhaseOverride;
}

export function createObservation(input: CreateObservationInput): Observation {
  const blq = input.blq ?? input.concentration === 0;
  const excluded = input.excluded ?? false;
  const terminalOverride = input.terminalOverride ?? null;
  const flags = buildObservationFlags({
    concentration: input.concentration,
    blq,
    excluded,
    terminalOverride,
  });

  return {
    id: input.id,
    time: input.time,
    concentration: input.concentration,
    ...(input.rawConcentration !== undefined ? { rawConcentration: input.rawConcentration } : {}),
    flags,
  };
}

/**
 * Single authoritative predicate determining whether an Observation is quantifiable (active):
 * finite non-negative time, strictly positive finite concentration, not BLQ, and not excluded.
 */
export function isQuantifiableObservation(obs: Observation): boolean {
  return (
    !obs.flags.excluded &&
    !obs.flags.blq &&
    obs.concentration !== null &&
    Number.isFinite(obs.concentration) &&
    obs.concentration > 0 &&
    Number.isFinite(obs.time) &&
    obs.time >= 0
  );
}

export function sortObservationsByTime(observations: readonly Observation[]): readonly Observation[] {
  return observations
    .map((obs, index) => ({ obs, index }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.obs.time);
      const bValid = Number.isFinite(b.obs.time);
      if (aValid && bValid && a.obs.time !== b.obs.time) {
        return a.obs.time - b.obs.time;
      }
      if (aValid !== bValid) {
        return aValid ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map(({ obs }) => obs);
}

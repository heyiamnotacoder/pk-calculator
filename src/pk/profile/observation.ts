import {
  type NormalizedObservation,
  type Observation,
  type ObservationStatusFlags,
  type ProfileUnits,
  type TerminalPhaseOverride,
} from '../core/types';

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

function buildObservationFlags(params: {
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

/**
 * An Observation the user has actually recorded: a finite non-negative time and either a
 * concentration value or a BLQ flag. Rows still waiting for their concentration are not recorded.
 * Exclusion does not matter here; an excluded Observation is still recorded.
 */
export function isRecordedObservation(obs: Observation): boolean {
  const hasValue =
    obs.flags.blq || (obs.concentration !== null && Number.isFinite(obs.concentration));
  return Number.isFinite(obs.time) && obs.time >= 0 && hasValue;
}

export interface QuantifiablePoint {
  readonly id: string;
  readonly timeHours: number;
  readonly concentrationBase: number;
  readonly lnConcBase: number;
  readonly terminalOverride: NormalizedObservation['flags']['terminalOverride'];
}

/**
 * Single authoritative predicate determining whether a NormalizedObservation is quantifiable (active).
 */
export function isActiveNormalizedObservation(obs: NormalizedObservation): boolean {
  return (
    obs.blqDisposition === 'active' &&
    obs.concentrationBase !== null &&
    Number.isFinite(obs.concentrationBase) &&
    obs.concentrationBase > 0
  );
}

/**
 * Converts a validated active NormalizedObservation into a QuantifiablePoint for regression/NCA.
 */
export function toQuantifiablePoint(obs: NormalizedObservation): QuantifiablePoint {
  const conc = obs.concentrationBase as number;
  return {
    id: obs.id,
    timeHours: obs.timeHours,
    concentrationBase: conc,
    lnConcBase: Math.log(conc),
    terminalOverride: obs.flags.terminalOverride,
  };
}

/**
 * Single authoritative filter extracting strictly positive active Observations from a
 * NormalizedProfile for Terminal Phase regression, NCA, Feathering, and compartmental fitting.
 */
export function extractQuantifiablePoints(
  observations: readonly NormalizedObservation[],
): QuantifiablePoint[] {
  const activePoints: QuantifiablePoint[] = [];
  for (const obs of observations) {
    if (isActiveNormalizedObservation(obs)) {
      activePoints.push(toQuantifiablePoint(obs));
    }
  }
  return activePoints;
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

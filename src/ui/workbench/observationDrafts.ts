import {
  createObservation,
  parseConcentrationInput,
  sortObservationsByTime,
  type Observation,
  type TerminalPhaseOverride,
} from '../../pk';

export interface ObservationDraftRow {
  readonly id: string;
  readonly timeInput: string;
  readonly concentrationInput: string;
  readonly excluded: boolean;
  readonly terminalOverride: TerminalPhaseOverride;
}

const STARTER_ROW_COUNT = 3;

export function createEmptyDraftRow(id: string): ObservationDraftRow {
  return {
    id,
    timeInput: '',
    concentrationInput: '',
    excluded: false,
    terminalOverride: null,
  };
}

export function createStarterDraftRows(startCounter = 1): ObservationDraftRow[] {
  return Array.from({ length: STARTER_ROW_COUNT }, (_, idx) =>
    createEmptyDraftRow(`obs-${startCounter + idx}`),
  );
}

export function observationsToDraftRows(observations: readonly Observation[]): ObservationDraftRow[] {
  if (observations.length === 0) {
    return createStarterDraftRows(1);
  }
  return observations.map((obs) => ({
    id: obs.id,
    timeInput: Number.isFinite(obs.time) ? String(obs.time) : '',
    concentrationInput:
      obs.rawConcentration !== undefined
        ? obs.rawConcentration
        : obs.flags.blq
          ? 'BLQ'
          : obs.concentration !== null
            ? String(obs.concentration)
            : '',
    excluded: obs.flags.excluded,
    terminalOverride: obs.flags.terminalOverride,
  }));
}

export function draftRowsToObservations(rows: readonly ObservationDraftRow[]): readonly Observation[] {
  const observations: Observation[] = [];

  for (const row of rows) {
    const trimmedTime = row.timeInput.trim();
    const trimmedConc = row.concentrationInput.trim();
    if (trimmedTime === '' && trimmedConc === '') {
      continue;
    }

    const parsedTime = trimmedTime === '' ? Number.NaN : Number(trimmedTime);
    const parsedConc = parseConcentrationInput(row.concentrationInput);

    observations.push(
      createObservation({
        id: row.id,
        time: parsedTime,
        concentration: parsedConc.concentration,
        rawConcentration: parsedConc.rawConcentration,
        blq: parsedConc.blq,
        excluded: row.excluded,
        terminalOverride: row.terminalOverride,
      }),
    );
  }

  return sortObservationsByTime(observations);
}

export function getNextObservationId(rows: readonly ObservationDraftRow[]): string {
  let maxNum = 0;
  for (const row of rows) {
    const match = /^obs-(\d+)$/.exec(row.id);
    if (match?.[1]) {
      const parsed = Number(match[1]);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `obs-${maxNum + 1}`;
}

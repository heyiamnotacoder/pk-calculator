import {
  createObservation,
  parseConcentrationInput,
  sortObservationsByTime,
  type Observation,
  type TerminalPhaseOverride,
} from '../../../pk';

export interface ObservationDraft {
  readonly id: string;
  readonly timeInput: string;
  readonly concentrationInput: string;
  readonly excluded: boolean;
  readonly terminalOverride: TerminalPhaseOverride;
}

export type DraftObservationStatus = 'empty' | 'incomplete' | 'invalid-time' | 'blq' | 'excluded' | 'active';

const STARTER_DRAFT_COUNT = 3;

export function createEmptyDraft(id: string): ObservationDraft {
  return {
    id,
    timeInput: '',
    concentrationInput: '',
    excluded: false,
    terminalOverride: null,
  };
}

export function createStarterDrafts(startCounter = 1): ObservationDraft[] {
  return Array.from({ length: STARTER_DRAFT_COUNT }, (_, idx) =>
    createEmptyDraft(`obs-${startCounter + idx}`),
  );
}

export function observationsToDrafts(observations: readonly Observation[]): ObservationDraft[] {
  if (observations.length === 0) {
    return createStarterDrafts(1);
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

export function isDraftEmpty(draft: ObservationDraft): boolean {
  return draft.timeInput.trim() === '' && draft.concentrationInput.trim() === '';
}

export function hasPopulatedDrafts(drafts: readonly ObservationDraft[]): boolean {
  return drafts.some((draft) => !isDraftEmpty(draft));
}

export function getDraftStatus(draft: ObservationDraft): DraftObservationStatus {
  const trimmedTime = draft.timeInput.trim();

  if (isDraftEmpty(draft)) {
    return 'empty';
  }

  const parsedTime = trimmedTime === '' ? Number.NaN : Number(trimmedTime);
  if (trimmedTime !== '' && (!Number.isFinite(parsedTime) || parsedTime < 0)) {
    return 'invalid-time';
  }

  const parsedConc = parseConcentrationInput(draft.concentrationInput);
  if (trimmedTime === '' || (parsedConc.concentration === null && !parsedConc.blq)) {
    return 'incomplete';
  }

  if (draft.excluded) {
    return 'excluded';
  }

  if (parsedConc.blq) {
    return 'blq';
  }

  if (parsedConc.concentration !== null && parsedConc.concentration > 0) {
    return 'active';
  }

  return 'incomplete';
}

export function draftsToObservations(drafts: readonly ObservationDraft[]): readonly Observation[] {
  const observations: Observation[] = [];

  for (const draft of drafts) {
    if (isDraftEmpty(draft)) {
      continue;
    }

    const trimmedTime = draft.timeInput.trim();
    // Only emit observations with finite numeric time so partial mid-typing entries never inject NaN
    if (trimmedTime === '') {
      continue;
    }
    const parsedTime = Number(trimmedTime);
    if (!Number.isFinite(parsedTime)) {
      continue;
    }

    const parsedConc = parseConcentrationInput(draft.concentrationInput);

    observations.push(
      createObservation({
        id: draft.id,
        time: parsedTime,
        concentration: parsedConc.concentration,
        rawConcentration: parsedConc.rawConcentration,
        blq: parsedConc.blq,
        excluded: draft.excluded,
        terminalOverride: draft.terminalOverride,
      }),
    );
  }

  return sortObservationsByTime(observations);
}

export function getNextObservationId(drafts: readonly ObservationDraft[]): string {
  let maxNum = 0;
  for (const draft of drafts) {
    const match = /^obs-(\d+)$/.exec(draft.id);
    if (match?.[1]) {
      const parsed = Number(match[1]);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `obs-${maxNum + 1}`;
}

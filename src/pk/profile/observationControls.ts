import { isQuantifiableObservation } from './observation';
import { updateObservation } from './profile';
import { type ConcentrationTimeProfile, type TerminalPhaseOverride } from '../core/types';

export interface TerminalPhaseSelectionSnapshot {
  readonly selectedIds: readonly string[];
  readonly autoSelectedIds: readonly string[];
}

export function computeNextTerminalOverride(
  observationId: string,
  selection: TerminalPhaseSelectionSnapshot,
): TerminalPhaseOverride {
  const isCurrentlySelected = selection.selectedIds.includes(observationId);
  const isAutoSelected = selection.autoSelectedIds.includes(observationId);
  if (isCurrentlySelected) {
    return isAutoSelected ? 'exclude' : null;
  }
  return isAutoSelected ? null : 'include';
}

export function toggleObservationExclusion(
  profile: ConcentrationTimeProfile,
  observationId: string,
): ConcentrationTimeProfile {
  const target = profile.observations.find((obs) => obs.id === observationId);
  if (!target) {
    return profile;
  }
  return updateObservation(profile, observationId, {
    excluded: !target.flags.excluded,
  });
}

export function toggleObservationTerminalPhase(
  profile: ConcentrationTimeProfile,
  observationId: string,
  selection: TerminalPhaseSelectionSnapshot,
): ConcentrationTimeProfile {
  const target = profile.observations.find((obs) => obs.id === observationId);
  if (!target || !isQuantifiableObservation(target)) {
    return profile;
  }
  return updateObservation(profile, observationId, {
    terminalOverride: computeNextTerminalOverride(observationId, selection),
  });
}

export function resetTerminalPhaseOverrides(
  profile: ConcentrationTimeProfile,
): ConcentrationTimeProfile {
  const hasAnyOverride = profile.observations.some((obs) => obs.flags.terminalOverride !== null);
  if (!hasAnyOverride) {
    return profile;
  }
  return {
    ...profile,
    observations: profile.observations.map((obs) =>
      obs.flags.terminalOverride === null
        ? obs
        : {
            ...obs,
            flags: {
              ...obs.flags,
              terminalOverride: null,
            },
          },
    ),
  };
}

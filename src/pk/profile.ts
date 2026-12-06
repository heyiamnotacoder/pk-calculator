import { resolveBlqPolicy } from './blq';
import {
  DEFAULT_UNITS,
  buildObservationFlags,
  createObservation,
  isQuantifiableObservation,
  parseConcentrationInput,
  sortObservationsByTime,
  type CreateObservationInput,
  type ParsedConcentration,
} from './observation';
import {
  DEFAULT_BLQ_POLICY,
  DEFAULT_TRAPEZOIDAL_RULE,
  PROFILE_SCHEMA_VERSION,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type Covariates,
  type DosingEvent,
  type GateIssue,
  type NormalizedDosingEvent,
  type NormalizedObservation,
  type NormalizedProfile,
  type Observation,
  type ProfileGateResult,
  type ProfileUnits,
  type TerminalPhaseOverride,
  type TrapezoidalRule,
} from './types';
import {
  getDerivedDisplayUnits,
  isConcentrationUnit,
  isDoseUnit,
  isTimeUnit,
  isWeightBasedDoseUnit,
  normalizeConcentration,
  normalizeDoseToMg,
  normalizeTimeToHours,
} from './units';

export {
  DEFAULT_UNITS,
  createObservation,
  isQuantifiableObservation,
  parseConcentrationInput,
  sortObservationsByTime,
  type CreateObservationInput,
  type ParsedConcentration,
};

export const MIN_ACTIVE_OBSERVATIONS = 3;

export interface ObservationPatch {
  readonly time?: number;
  readonly concentration?: number | null;
  readonly rawConcentration?: string;
  readonly blq?: boolean;
  readonly excluded?: boolean;
  readonly terminalOverride?: TerminalPhaseOverride;
}

export function createBlankProfile(
  overrides?: Partial<{
    readonly id: string;
    readonly subjectId: string;
    readonly label: string;
    readonly units: ProfileUnits;
    readonly blqPolicy: BlqPolicy;
    readonly trapezoidalRule: TrapezoidalRule;
    readonly dosingEvents: readonly DosingEvent[];
    readonly bodyWeightKg: number | null;
    readonly molecularWeightGPerMol: number | null;
    readonly observations: readonly Observation[];
    readonly covariates: Covariates;
  }>,
): ConcentrationTimeProfile {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    id: overrides?.id ?? 'profile-1',
    subjectId: overrides?.subjectId ?? 'SUBJ-01',
    ...(overrides?.label !== undefined ? { label: overrides.label } : {}),
    units: overrides?.units ?? { ...DEFAULT_UNITS },
    blqPolicy: overrides?.blqPolicy ?? DEFAULT_BLQ_POLICY,
    trapezoidalRule: overrides?.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE,
    dosingEvents: overrides?.dosingEvents ?? [{ id: 'dose-1', time: 0, amount: null }],
    bodyWeightKg: overrides?.bodyWeightKg ?? null,
    ...(overrides?.molecularWeightGPerMol !== undefined
      ? { molecularWeightGPerMol: overrides.molecularWeightGPerMol }
      : {}),
    observations: overrides?.observations ? sortObservationsByTime(overrides.observations) : [],
    covariates: overrides?.covariates ?? {},
  };
}

export function insertObservation(
  profile: ConcentrationTimeProfile,
  observation: Observation,
): ConcentrationTimeProfile {
  return {
    ...profile,
    observations: sortObservationsByTime([...profile.observations, observation]),
  };
}

export function updateObservation(
  profile: ConcentrationTimeProfile,
  observationId: string,
  patch: ObservationPatch,
): ConcentrationTimeProfile {
  const updated = profile.observations.map((obs) => {
    if (obs.id !== observationId) {
      return obs;
    }
    const nextConcentration =
      patch.concentration !== undefined ? patch.concentration : obs.concentration;
    const nextBlq =
      patch.blq !== undefined
        ? patch.blq
        : patch.concentration !== undefined
          ? nextConcentration === 0
          : obs.flags.blq;
    const nextExcluded = patch.excluded !== undefined ? patch.excluded : obs.flags.excluded;
    const nextTerminalOverride =
      patch.terminalOverride !== undefined
        ? patch.terminalOverride
        : obs.flags.terminalOverride;
    const nextRaw =
      patch.rawConcentration !== undefined ? patch.rawConcentration : obs.rawConcentration;

    return {
      id: obs.id,
      time: patch.time !== undefined ? patch.time : obs.time,
      concentration: nextConcentration,
      ...(nextRaw !== undefined ? { rawConcentration: nextRaw } : {}),
      flags: buildObservationFlags({
        concentration: nextConcentration,
        blq: nextBlq,
        excluded: nextExcluded,
        terminalOverride: nextTerminalOverride,
      }),
    };
  });

  return {
    ...profile,
    observations: sortObservationsByTime(updated),
  };
}

export function deleteObservation(
  profile: ConcentrationTimeProfile,
  observationId: string,
): ConcentrationTimeProfile {
  return {
    ...profile,
    observations: profile.observations.filter((obs) => obs.id !== observationId),
  };
}

export function setPrimaryDose(
  profile: ConcentrationTimeProfile,
  amount: number | null,
): ConcentrationTimeProfile {
  const [first, ...rest] = profile.dosingEvents;
  const updatedFirst: DosingEvent = first
    ? { ...first, amount }
    : { id: 'dose-1', time: 0, amount };
  return {
    ...profile,
    dosingEvents: [updatedFirst, ...rest],
  };
}

export function evaluateProfileGate(profile: ConcentrationTimeProfile): ProfileGateResult {
  const issues: GateIssue[] = [];

  const hasValidUnits =
    isTimeUnit(profile.units.time) &&
    isConcentrationUnit(profile.units.concentration) &&
    isDoseUnit(profile.units.dose);

  if (!hasValidUnits) {
    issues.push({
      code: 'EXPLICIT_UNITS',
      message: 'Select explicit time, concentration, and dose units.',
    });
  }

  const primaryDose = profile.dosingEvents[0]?.amount ?? null;
  if (primaryDose === null || !Number.isFinite(primaryDose) || primaryDose <= 0) {
    issues.push({
      code: 'POSITIVE_DOSE',
      message: 'Enter a positive administered Dose (> 0).',
    });
  }

  const requiresBodyWeight = hasValidUnits && isWeightBasedDoseUnit(profile.units.dose);
  if (
    requiresBodyWeight &&
    (profile.bodyWeightKg === null ||
      !Number.isFinite(profile.bodyWeightKg) ||
      profile.bodyWeightKg <= 0)
  ) {
    issues.push({
      code: 'BODY_WEIGHT_REQUIRED',
      message: `Enter Body Weight (kg) because the selected dose unit (${profile.units.dose}) is weight-based.`,
    });
  }

  const hasInvalidObservationTimes = profile.observations.some(
    (obs) => !Number.isFinite(obs.time) || obs.time < 0,
  );
  if (hasInvalidObservationTimes) {
    issues.push({
      code: 'VALID_OBSERVATION_TIMES',
      message: 'All Observation times must be finite numbers greater than or equal to 0.',
    });
  }

  const activeObservationCount = profile.observations.filter(isQuantifiableObservation).length;

  if (activeObservationCount < MIN_ACTIVE_OBSERVATIONS) {
    const remaining = MIN_ACTIVE_OBSERVATIONS - activeObservationCount;
    issues.push({
      code: 'MIN_OBSERVATIONS',
      message: `Add at least ${remaining} more positive, non-BLQ Observation${remaining === 1 ? '' : 's'} (${activeObservationCount}/${MIN_ACTIVE_OBSERVATIONS} active).`,
    });
  }

  return {
    ready: issues.length === 0,
    activeObservationCount,
    requiresBodyWeight,
    issues,
  };
}

export function normalizeProfile(profile: ConcentrationTimeProfile): NormalizedProfile {
  const gate = evaluateProfileGate(profile);
  if (!gate.ready) {
    throw new Error(
      `Cannot normalize Concentration–Time Profile until mandatory gate passes: ${gate.issues.map((i) => i.message).join(' ')}`,
    );
  }

  const canonicalConcMeta = normalizeConcentration(
    1,
    profile.units.concentration,
    profile.molecularWeightGPerMol,
  );

  const normalizedDoses: NormalizedDosingEvent[] = profile.dosingEvents.map((event) => {
    if (event.amount === null || !Number.isFinite(event.amount) || event.amount <= 0) {
      throw new Error(`Dosing event ${event.id} must have a positive dose amount.`);
    }
    return {
      id: event.id,
      timeHours: normalizeTimeToHours(event.time, profile.units.time),
      amountMg: normalizeDoseToMg(event.amount, profile.units.dose, profile.bodyWeightKg),
      ...(event.route !== undefined ? { route: event.route } : {}),
      ...(event.infusionDuration !== undefined
        ? { infusionDurationHours: normalizeTimeToHours(event.infusionDuration, profile.units.time) }
        : {}),
      ...(event.bioavailability !== undefined ? { bioavailability: event.bioavailability } : {}),
    };
  });

  const blqPolicy = profile.blqPolicy ?? DEFAULT_BLQ_POLICY;
  const sortedObservations = sortObservationsByTime(profile.observations);
  const blqResolution = resolveBlqPolicy(sortedObservations, blqPolicy);
  const dispositionById = new Map(
    blqResolution.entries.map((entry) => [entry.observation.id, entry.disposition]),
  );

  const normalizedObservations: NormalizedObservation[] = sortedObservations.map((obs) => {
    const normalizedConc =
      obs.concentration !== null && Number.isFinite(obs.concentration)
        ? normalizeConcentration(
            obs.concentration,
            profile.units.concentration,
            profile.molecularWeightGPerMol,
          ).value
        : null;

    return {
      id: obs.id,
      timeHours: normalizeTimeToHours(obs.time, profile.units.time),
      concentrationBase: normalizedConc,
      concentrationUnit: canonicalConcMeta.unit,
      flags: obs.flags,
      blqDisposition: dispositionById.get(obs.id) ?? 'incomplete',
    };
  });

  return {
    profileId: profile.id,
    subjectId: profile.subjectId,
    blqPolicy,
    canonicalUnits: {
      time: 'h',
      dose: 'mg',
      concentration: canonicalConcMeta.unit,
    },
    dosingEvents: normalizedDoses,
    observations: normalizedObservations,
    displayUnits: getDerivedDisplayUnits(profile.units, {
      bodyWeightKg: profile.bodyWeightKg,
      molecularWeightGPerMol: profile.molecularWeightGPerMol,
    }),
  };
}

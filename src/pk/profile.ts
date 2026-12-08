import { resolveBlqPolicy } from './blq';
import {
  getEffectiveDosingEvents,
  resolveProfileSharedBioavailability,
  resolveProfileSharedRoute,
  sortDosingEventsByTime,
} from './dosingHistory';
import { DEFAULT_UNITS, createObservation, sortObservationsByTime } from './observation';
import { evaluateProfileGate, MIN_ACTIVE_OBSERVATIONS } from './profileGate';
import {
  DEFAULT_BLQ_POLICY,
  DEFAULT_DOSING_MODE,
  DEFAULT_LAG_TIME_MODE,
  DEFAULT_TRAPEZOIDAL_RULE,
  DEFAULT_WEIGHTING_SCHEME,
  PROFILE_SCHEMA_VERSION,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type Covariates,
  type DosingEvent,
  type DosingMode,
  type LagTimeMode,
  type NormalizedDosingEvent,
  type NormalizedObservation,
  type NormalizedProfile,
  type Observation,
  type ProfileUnits,
  type TerminalPhaseOverride,
  type TrapezoidalRule,
  type WeightingScheme,
} from './types';
import {
  getDerivedDisplayUnits,
  normalizeConcentration,
  normalizeDoseToMg,
  normalizeTimeToHours,
} from './units';

export { evaluateProfileGate, MIN_ACTIVE_OBSERVATIONS };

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
    readonly weightingScheme: WeightingScheme;
    readonly lagTimeMode: LagTimeMode;
    readonly dosingMode: DosingMode;
    readonly steadyStateInterval: number | null;
    readonly dosingEvents: readonly DosingEvent[];
    readonly bodyWeightKg: number | null;
    readonly molecularWeightGPerMol: number | null;
    readonly observations: readonly Observation[];
    readonly covariates: Covariates;
  }>,
): ConcentrationTimeProfile {
  const dosingMode = overrides?.dosingMode ?? DEFAULT_DOSING_MODE;
  const dosingEvents = overrides?.dosingEvents
    ? sortDosingEventsByTime(overrides.dosingEvents)
    : [{ id: 'dose-1', time: 0, amount: null }];

  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    id: overrides?.id ?? 'profile-1',
    subjectId: overrides?.subjectId ?? 'SUBJ-01',
    ...(overrides?.label !== undefined ? { label: overrides.label } : {}),
    units: overrides?.units ?? { ...DEFAULT_UNITS },
    blqPolicy: overrides?.blqPolicy ?? DEFAULT_BLQ_POLICY,
    trapezoidalRule: overrides?.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE,
    weightingScheme: overrides?.weightingScheme ?? DEFAULT_WEIGHTING_SCHEME,
    lagTimeMode: overrides?.lagTimeMode ?? DEFAULT_LAG_TIME_MODE,
    dosingMode,
    ...(overrides?.steadyStateInterval !== undefined
      ? { steadyStateInterval: overrides.steadyStateInterval }
      : {}),
    dosingEvents,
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

    return createObservation({
      id: obs.id,
      time: patch.time !== undefined ? patch.time : obs.time,
      concentration: nextConcentration,
      ...(nextRaw !== undefined ? { rawConcentration: nextRaw } : {}),
      blq: nextBlq,
      excluded: nextExcluded,
      terminalOverride: nextTerminalOverride,
    });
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

export function normalizeProfile(profile: ConcentrationTimeProfile): NormalizedProfile {
  const gate = evaluateProfileGate(profile);
  if (!gate.ready) {
    throw new Error(
      `Cannot normalize Concentration–Time Profile until mandatory gate passes: ${gate.issues.map((i) => i.message).join(' ')}`,
    );
  }

  const dosingMode: DosingMode = profile.dosingMode ?? DEFAULT_DOSING_MODE;
  const effectiveDoses = getEffectiveDosingEvents(profile);
  const sharedRoute = resolveProfileSharedRoute(effectiveDoses);
  const sharedBioavailability = resolveProfileSharedBioavailability(effectiveDoses);

  const canonicalConcMeta = normalizeConcentration(
    1,
    profile.units.concentration,
    profile.molecularWeightGPerMol,
  );

  const normalizedDoses: NormalizedDosingEvent[] = effectiveDoses.map((event) => {
    if (event.amount === null || !Number.isFinite(event.amount) || event.amount <= 0) {
      throw new Error(`Dosing event ${event.id} must have a positive dose amount.`);
    }
    return {
      id: event.id,
      timeHours: normalizeTimeToHours(event.time, profile.units.time),
      amountMg: normalizeDoseToMg(event.amount, profile.units.dose, profile.bodyWeightKg),
      ...(sharedRoute !== undefined ? { route: sharedRoute } : {}),
      ...(event.infusionDuration !== undefined
        ? { infusionDurationHours: normalizeTimeToHours(event.infusionDuration, profile.units.time) }
        : {}),
      ...(sharedBioavailability !== undefined ? { bioavailability: sharedBioavailability } : {}),
    };
  });

  const steadyStateIntervalHours =
    dosingMode === 'steady-state-interval' &&
    profile.steadyStateInterval !== undefined &&
    profile.steadyStateInterval !== null &&
    Number.isFinite(profile.steadyStateInterval) &&
    profile.steadyStateInterval > 0
      ? normalizeTimeToHours(profile.steadyStateInterval, profile.units.time)
      : null;

  const blqPolicy = profile.blqPolicy ?? DEFAULT_BLQ_POLICY;
  const sortedObservations = sortObservationsByTime(profile.observations);
  const blqResolution = resolveBlqPolicy(sortedObservations, blqPolicy, {
    dosingMode,
    dosingEvents: effectiveDoses,
  });
  const entryById = new Map(blqResolution.entries.map((entry) => [entry.observation.id, entry]));

  const normalizedObservations: NormalizedObservation[] = sortedObservations.map((obs) => {
    const normalizedConc =
      obs.concentration !== null && Number.isFinite(obs.concentration)
        ? normalizeConcentration(
            obs.concentration,
            profile.units.concentration,
            profile.molecularWeightGPerMol,
          ).value
        : null;
    const resolvedEntry = entryById.get(obs.id);

    return {
      id: obs.id,
      timeHours: normalizeTimeToHours(obs.time, profile.units.time),
      concentrationBase: normalizedConc,
      concentrationUnit: canonicalConcMeta.unit,
      flags: obs.flags,
      blqDisposition: resolvedEntry?.disposition ?? 'incomplete',
      preDoseTrough: resolvedEntry?.preDoseTrough ?? false,
      dosingIntervalIndex: resolvedEntry?.dosingIntervalIndex ?? 0,
    };
  });

  return {
    profileId: profile.id,
    subjectId: profile.subjectId,
    dosingMode,
    steadyStateIntervalHours,
    blqPolicy,
    canonicalUnits: {
      time: 'h',
      dose: 'mg',
      concentration: canonicalConcMeta.unit,
    },
    dosingEvents: normalizedDoses,
    observations: normalizedObservations,
    warnings: gate.warnings,
    displayUnits: getDerivedDisplayUnits(profile.units, {
      bodyWeightKg: profile.bodyWeightKg,
      molecularWeightGPerMol: profile.molecularWeightGPerMol,
    }),
  };
}

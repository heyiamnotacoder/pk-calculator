import {
  DEFAULT_BLQ_POLICY,
  DEFAULT_DOSING_MODE,
  DEFAULT_LAG_TIME_MODE,
  DEFAULT_TRAPEZOIDAL_RULE,
  DEFAULT_WEIGHTING_SCHEME,
  PROFILE_SCHEMA_VERSION,
  createObservation,
  isAdministrationRoute,
  isBlqPolicy,
  isConcentrationUnit,
  isDoseUnit,
  isDosingMode,
  isLagTimeMode,
  isTimeUnit,
  isTrapezoidalRule,
  isWeightingScheme,
  sortDosingEventsByTime,
  sortObservationsByTime,
  type ConcentrationTimeProfile,
  type Covariates,
  type DosingEvent,
  type Observation,
  type TerminalPhaseOverride,
} from '../pk';

export const PROFILE_STORAGE_KEY = 'pk-calculator:active-profile:v1';

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createMemoryStorageAdapter(
  initial?: Readonly<Record<string, string>>,
): StorageAdapter {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem(key) {
      return store.get(key) ?? null;
    },
    setItem(key, value) {
      store.set(key, value);
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

export function createBrowserStorageAdapter(storage?: Storage): StorageAdapter {
  const getTarget = (): Storage | null => {
    if (storage) {
      return storage;
    }
    if (typeof window === 'undefined') {
      return null;
    }
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };

  return {
    getItem(key) {
      try {
        return getTarget()?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        getTarget()?.setItem(key, value);
      } catch {
        // Ignore quota/private-mode storage errors silently
      }
    },
    removeItem(key) {
      try {
        getTarget()?.removeItem(key);
      } catch {
        // Ignore private-mode storage errors silently
      }
    },
  };
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isRecord = isPlainRecord;

function isTerminalOverride(value: unknown): value is TerminalPhaseOverride {
  return value === null || value === 'include' || value === 'exclude';
}

function parseObservation(raw: unknown): Observation | null {
  if (
    !isRecord(raw) ||
    typeof raw.id !== 'string' ||
    typeof raw.time !== 'number' ||
    !Number.isFinite(raw.time)
  ) {
    return null;
  }
  const concentration =
    raw.concentration === null || typeof raw.concentration === 'number' ? raw.concentration : null;
  if (raw.concentration !== null && typeof raw.concentration !== 'number') {
    return null;
  }
  if (!isRecord(raw.flags)) {
    return null;
  }
  if (
    typeof raw.flags.blq !== 'boolean' ||
    typeof raw.flags.excluded !== 'boolean' ||
    !isTerminalOverride(raw.flags.terminalOverride)
  ) {
    return null;
  }

  // Reconstruct via createObservation so any legacy v1 stored flags.active is dropped cleanly
  return createObservation({
    id: raw.id,
    time: raw.time,
    concentration,
    ...(typeof raw.rawConcentration === 'string' ? { rawConcentration: raw.rawConcentration } : {}),
    blq: raw.flags.blq,
    excluded: raw.flags.excluded,
    terminalOverride: raw.flags.terminalOverride,
  });
}

function parseDosingEvent(raw: unknown): DosingEvent | null {
  if (
    !isRecord(raw) ||
    typeof raw.id !== 'string' ||
    typeof raw.time !== 'number' ||
    !Number.isFinite(raw.time)
  ) {
    return null;
  }
  if (raw.amount !== null && (typeof raw.amount !== 'number' || !Number.isFinite(raw.amount))) {
    return null;
  }
  const route = isAdministrationRoute(raw.route) ? raw.route : undefined;
  return {
    id: raw.id,
    time: raw.time,
    amount: raw.amount,
    ...(route !== undefined ? { route } : {}),
    ...(typeof raw.infusionDuration === 'number' && Number.isFinite(raw.infusionDuration)
      ? { infusionDuration: raw.infusionDuration }
      : {}),
    ...(typeof raw.bioavailability === 'number' && Number.isFinite(raw.bioavailability)
      ? { bioavailability: raw.bioavailability }
      : {}),
  };
}

function parseCovariates(raw: unknown): Covariates {
  if (!isRecord(raw)) {
    return {};
  }
  const result: Record<string, number | string | boolean> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean') {
      result[key] = val;
    }
  }
  return result;
}

export function parseProfilePayload(parsed: unknown): ConcentrationTimeProfile | null {
  if (!isRecord(parsed) || (parsed.schemaVersion !== 1 && parsed.schemaVersion !== PROFILE_SCHEMA_VERSION)) {
    return null;
  }
  if (typeof parsed.id !== 'string' || typeof parsed.subjectId !== 'string') {
    return null;
  }
  if (
    !isRecord(parsed.units) ||
    !isTimeUnit(parsed.units.time) ||
    !isConcentrationUnit(parsed.units.concentration) ||
    !isDoseUnit(parsed.units.dose)
  ) {
    return null;
  }
  if (!Array.isArray(parsed.dosingEvents) || !Array.isArray(parsed.observations)) {
    return null;
  }

  const dosingEvents: DosingEvent[] = [];
  for (const item of parsed.dosingEvents) {
    const event = parseDosingEvent(item);
    if (!event) {
      return null;
    }
    dosingEvents.push(event);
  }

  const observations: Observation[] = [];
  for (const item of parsed.observations) {
    const obs = parseObservation(item);
    if (!obs) {
      return null;
    }
    observations.push(obs);
  }

  const bodyWeightKg =
    parsed.bodyWeightKg === null || typeof parsed.bodyWeightKg === 'number'
      ? parsed.bodyWeightKg
      : null;

  const dosingMode = isDosingMode(parsed.dosingMode) ? parsed.dosingMode : DEFAULT_DOSING_MODE;
  const steadyStateInterval =
    parsed.steadyStateInterval === null ||
    (typeof parsed.steadyStateInterval === 'number' && Number.isFinite(parsed.steadyStateInterval))
      ? parsed.steadyStateInterval
      : undefined;

  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    id: parsed.id,
    subjectId: parsed.subjectId,
    ...(typeof parsed.label === 'string' ? { label: parsed.label } : {}),
    units: {
      time: parsed.units.time,
      concentration: parsed.units.concentration,
      dose: parsed.units.dose,
    },
    blqPolicy: isBlqPolicy(parsed.blqPolicy) ? parsed.blqPolicy : DEFAULT_BLQ_POLICY,
    trapezoidalRule: isTrapezoidalRule(parsed.trapezoidalRule)
      ? parsed.trapezoidalRule
      : DEFAULT_TRAPEZOIDAL_RULE,
    weightingScheme: isWeightingScheme(parsed.weightingScheme)
      ? parsed.weightingScheme
      : DEFAULT_WEIGHTING_SCHEME,
    lagTimeMode: isLagTimeMode(parsed.lagTimeMode)
      ? parsed.lagTimeMode
      : DEFAULT_LAG_TIME_MODE,
    dosingMode,
    ...(steadyStateInterval !== undefined ? { steadyStateInterval } : {}),
    dosingEvents: sortDosingEventsByTime(dosingEvents),
    bodyWeightKg,
    ...(parsed.molecularWeightGPerMol === null || typeof parsed.molecularWeightGPerMol === 'number'
      ? { molecularWeightGPerMol: parsed.molecularWeightGPerMol }
      : {}),
    observations: sortObservationsByTime(observations),
    covariates: parseCovariates(parsed.covariates),
  };
}

export function loadPersistedProfile(adapter: StorageAdapter): ConcentrationTimeProfile | null {
  const serialized = adapter.getItem(PROFILE_STORAGE_KEY);
  if (!serialized) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return null;
  }

  return parseProfilePayload(parsed);
}

export function sanitizeProfileForPersistence(
  profile: ConcentrationTimeProfile,
): ConcentrationTimeProfile {
  const sanitizedDoses: DosingEvent[] = profile.dosingEvents
    .filter((event) => Number.isFinite(event.time))
    .map((event) => {
      const sanitizedAmount =
        event.amount !== null && Number.isFinite(event.amount) ? event.amount : null;
      return {
        id: event.id,
        time: event.time,
        amount: sanitizedAmount,
        ...(event.route !== undefined ? { route: event.route } : {}),
        ...(event.infusionDuration !== undefined && Number.isFinite(event.infusionDuration)
          ? { infusionDuration: event.infusionDuration }
          : {}),
        ...(event.bioavailability !== undefined && Number.isFinite(event.bioavailability)
          ? { bioavailability: event.bioavailability }
          : {}),
      };
    });

  return {
    ...profile,
    dosingEvents: sanitizedDoses,
    observations: profile.observations.filter((obs) => Number.isFinite(obs.time)),
  };
}

export function savePersistedProfile(
  adapter: StorageAdapter,
  profile: ConcentrationTimeProfile,
): void {
  adapter.setItem(PROFILE_STORAGE_KEY, JSON.stringify(sanitizeProfileForPersistence(profile)));
}

export function clearPersistedProfile(adapter: StorageAdapter): void {
  adapter.removeItem(PROFILE_STORAGE_KEY);
}

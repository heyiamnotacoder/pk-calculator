import { formatDisplayNumber } from '../core/numericFormat';
import { isQuantifiableObservation } from './observation';
import {
  DEFAULT_DOSING_MODE,
  resolveValidBioavailability,
  resolveValidInfusionDuration,
  resolveValidPositiveDose,
  type AdministrationRoute,
  type ConcentrationTimeProfile,
  type DosingEvent,
  type DosingMode,
  type Observation,
  type ProfileWarning,
  type TimeUnit,
} from '../core/types';

export const TIME_COMPARISON_TOLERANCE = 1e-9;
export const MIN_DOSING_HISTORY_EVENTS = 2;
export const MAX_QUICK_REPEAT_DOSES = 200;

export function areTimesEqual(a: number, b: number, tolerance = TIME_COMPARISON_TOLERANCE): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return false;
  }
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= tolerance * scale;
}

/**
 * Whether `time` falls strictly after a dose at `doseTime`, i.e. that dose has taken effect.
 * A time equal to the dose timestamp (within tolerance) is the pre-dose trough C(t_dose⁻).
 */
export function isStrictlyAfterDose(time: number, doseTime: number): boolean {
  return time > doseTime && !areTimesEqual(time, doseTime);
}

/** The earliest sampling instant after a dose that already counts as post-dose (for plotting jumps). */
export function postDoseInstant(doseTime: number): number {
  return doseTime + 4 * TIME_COMPARISON_TOLERANCE * Math.max(1, Math.abs(doseTime));
}

export function roundCleanTime(value: number): number {
  return Number(value.toPrecision(12));
}

export function isValidDosingEvent(event: DosingEvent): boolean {
  return (
    Number.isFinite(event.time) &&
    event.time >= 0 &&
    resolveValidPositiveDose(event.amount) !== null
  );
}

export function sortDosingEventsByTime(events: readonly DosingEvent[]): readonly DosingEvent[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.event.time);
      const bValid = Number.isFinite(b.event.time);
      if (aValid && bValid && a.event.time !== b.event.time) {
        return a.event.time - b.event.time;
      }
      if (aValid !== bValid) {
        return aValid ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map(({ event }) => event);
}

/**
 * Resolve the single shared Administration Route across all Dosing Events in a profile.
 */
export function resolveProfileSharedRoute(
  dosingEvents: readonly DosingEvent[],
): AdministrationRoute | undefined {
  for (const event of dosingEvents) {
    if (event.route !== undefined) {
      return event.route;
    }
  }
  return undefined;
}

/**
 * Resolve the single shared optional bioavailability F in (0, 1] across a profile.
 */
export function resolveProfileSharedBioavailability(
  dosingEvents: readonly DosingEvent[],
): number | undefined {
  for (const event of dosingEvents) {
    const valid = resolveValidBioavailability(event.bioavailability);
    if (valid !== null) {
      return valid;
    }
  }
  return undefined;
}

/**
 * Return the effective sorted Dosing Events for the profile's active DosingMode.
 */
export function getEffectiveDosingEvents(
  profile: Pick<ConcentrationTimeProfile, 'dosingMode' | 'dosingEvents'>,
): readonly DosingEvent[] {
  const mode: DosingMode = profile.dosingMode ?? DEFAULT_DOSING_MODE;
  const sorted = sortDosingEventsByTime(profile.dosingEvents);
  if (mode === 'dosing-history') {
    return sorted;
  }
  const primary = sorted[0];
  if (!primary) {
    return [];
  }
  if (mode === 'steady-state-interval') {
    return [{ ...primary, time: 0 }];
  }
  return [primary];
}

export interface ObservationDosingContext {
  /**
   * 0-based dosing interval index to which this Observation belongs:
   * -1 if strictly before the first Dosing Event (pre-first-dose),
   * otherwise 0..m-1. An Observation at exact subsequent dose timestamp t = t_{dose,i} (i >= 2)
   * is evaluated strictly as the pre-dose trough C(t^-) of interval i - 1.
   */
  readonly dosingIntervalIndex: number;
  /**
   * True when t_obs = t_{dose,i} for i >= 2 in Dosing History, or t_obs = 0 in Steady-State Interval.
   * Evaluated strictly as the pre-dose trough C(t^-) before the new dose is applied (ADR-0006).
   */
  readonly preDoseTrough: boolean;
}

export function classifyObservationDosingContext(
  time: number,
  dosingMode: DosingMode,
  sortedDosingEvents: readonly DosingEvent[],
): ObservationDosingContext {
  if (!Number.isFinite(time)) {
    return { dosingIntervalIndex: 0, preDoseTrough: false };
  }

  if (dosingMode === 'steady-state-interval') {
    return {
      dosingIntervalIndex: 0,
      preDoseTrough: areTimesEqual(time, 0),
    };
  }

  const validDoseTimes = sortedDosingEvents
    .map((event) => event.time)
    .filter((t) => Number.isFinite(t));

  if (validDoseTimes.length === 0) {
    return { dosingIntervalIndex: 0, preDoseTrough: false };
  }

  const firstDoseTime = validDoseTimes[0]!;
  if (time < firstDoseTime && !areTimesEqual(time, firstDoseTime)) {
    return { dosingIntervalIndex: -1, preDoseTrough: false };
  }

  if (dosingMode !== 'dosing-history' || validDoseTimes.length === 1) {
    return { dosingIntervalIndex: 0, preDoseTrough: false };
  }

  // Exact match on a subsequent Dosing Event (i >= 1, i.e., D2, D3, ...) -> pre-dose trough C(t^-)
  // belonging to the preceding interval (i - 1) before dose i+1 enters the body.
  for (let i = 1; i < validDoseTimes.length; i += 1) {
    if (areTimesEqual(time, validDoseTimes[i]!)) {
      return {
        dosingIntervalIndex: i - 1,
        preDoseTrough: true,
      };
    }
  }

  // Strictly after dose k and strictly before dose k+1 (or after the final dose)
  let intervalIndex = 0;
  for (let i = 1; i < validDoseTimes.length; i += 1) {
    if (isStrictlyAfterDose(time, validDoseTimes[i]!)) {
      intervalIndex = i;
    } else {
      break;
    }
  }

  return {
    dosingIntervalIndex: intervalIndex,
    preDoseTrough: false,
  };
}

/**
 * ADR-0006 pre-first-dose rule:
 * Observations occurring strictly before the first Dosing Event (t < t_{dose,1})
 * accept BLQ/zero silently and emit a non-blocking carryover warning when positive/quantifiable.
 */
export function detectPreFirstDoseCarryoverWarnings(
  observations: readonly Observation[],
  dosingMode: DosingMode,
  sortedDosingEvents: readonly DosingEvent[],
  timeUnit: TimeUnit,
): readonly ProfileWarning[] {
  if (dosingMode === 'steady-state-interval') {
    return [];
  }
  const firstDoseTime = sortedDosingEvents.find((event) => Number.isFinite(event.time))?.time;
  if (firstDoseTime === undefined || firstDoseTime <= 0) {
    return [];
  }

  const carryoverObs = observations.filter(
    (obs) =>
      isQuantifiableObservation(obs) &&
      obs.time < firstDoseTime &&
      !areTimesEqual(obs.time, firstDoseTime),
  );

  if (carryoverObs.length === 0) {
    return [];
  }

  const timeList = carryoverObs
    .map((obs) => `${formatDisplayNumber(obs.time)} ${timeUnit}`)
    .join(', ');
  const plural = carryoverObs.length > 1;
  return [
    {
      code: 'PRE_DOSE_CARRYOVER',
      observationIds: carryoverObs.map((obs) => obs.id),
      message: `Pre-first-dose quantifiable Observation${plural ? 's' : ''} detected at t = ${timeList} (before first Dosing Event at t = ${formatDisplayNumber(firstDoseTime)} ${timeUnit}); possible residual drug carryover from a prior unrecorded dose.`,
    },
  ];
}

export interface QuickRepeatScheduleSpec {
  readonly startTime?: number;
  readonly loadingDose?: number | null;
  readonly maintenanceDose: number;
  readonly interval: number;
  readonly doseCount: number;
  readonly infusionDuration?: number | null;
  readonly route?: AdministrationRoute;
  readonly bioavailability?: number;
}

/**
 * Deterministically generates a chronological Dosing History from a quick-repeat specification:
 * optional loading dose (replaces D1) + repeating maintenance dose D every tau for N total doses.
 */
export function generateQuickRepeatDosingEvents(
  spec: QuickRepeatScheduleSpec,
): readonly DosingEvent[] {
  const startTime = spec.startTime ?? 0;
  if (!Number.isFinite(startTime) || startTime < 0) {
    throw new Error('Start time must be a finite number >= 0.');
  }
  if (!Number.isFinite(spec.maintenanceDose) || spec.maintenanceDose <= 0) {
    throw new Error('Maintenance dose must be a positive finite number.');
  }
  if (!Number.isFinite(spec.interval) || spec.interval <= 0) {
    throw new Error('Dosing interval (tau) must be a positive finite number.');
  }
  if (
    !Number.isInteger(spec.doseCount) ||
    spec.doseCount < MIN_DOSING_HISTORY_EVENTS ||
    spec.doseCount > MAX_QUICK_REPEAT_DOSES
  ) {
    throw new Error(
      `Total doses (N) must be an integer between ${MIN_DOSING_HISTORY_EVENTS} and ${MAX_QUICK_REPEAT_DOSES}.`,
    );
  }
  const loadingDose =
    spec.loadingDose !== undefined && spec.loadingDose !== null ? spec.loadingDose : null;
  if (loadingDose !== null && (!Number.isFinite(loadingDose) || loadingDose <= 0)) {
    throw new Error('Loading dose must be a positive finite number when provided.');
  }
  const validInfusion = resolveValidInfusionDuration(spec.infusionDuration ?? undefined);
  if (
    spec.infusionDuration !== undefined &&
    spec.infusionDuration !== null &&
    validInfusion === null
  ) {
    throw new Error('Infusion duration (T_inf) must be a positive finite number when provided.');
  }
  const validBioavailability = resolveValidBioavailability(spec.bioavailability);

  const events: DosingEvent[] = [];
  for (let i = 0; i < spec.doseCount; i += 1) {
    const time = roundCleanTime(startTime + i * spec.interval);
    const amount = i === 0 && loadingDose !== null ? loadingDose : spec.maintenanceDose;
    events.push({
      id: `dose-${i + 1}`,
      time,
      amount,
      ...(spec.route !== undefined ? { route: spec.route } : {}),
      ...(validInfusion !== null ? { infusionDuration: validInfusion } : {}),
      ...(validBioavailability !== null ? { bioavailability: validBioavailability } : {}),
    });
  }

  return events;
}

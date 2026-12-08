import {
  MIN_DOSING_HISTORY_EVENTS,
  areTimesEqual,
  detectPreFirstDoseCarryoverWarnings,
  getEffectiveDosingEvents,
} from './dosingHistory';
import { isQuantifiableObservation } from './observation';
import {
  DEFAULT_DOSING_MODE,
  type ConcentrationTimeProfile,
  type DosingEvent,
  type DosingMode,
  type GateIssue,
  type ProfileGateResult,
} from './types';
import { isConcentrationUnit, isDoseUnit, isTimeUnit, isWeightBasedDoseUnit } from './units';

export const MIN_ACTIVE_OBSERVATIONS = 3;

function hasDuplicateDoseTimes(sortedEvents: readonly DosingEvent[]): boolean {
  for (let i = 1; i < sortedEvents.length; i += 1) {
    const prev = sortedEvents[i - 1]!.time;
    const curr = sortedEvents[i]!.time;
    if (Number.isFinite(prev) && Number.isFinite(curr) && areTimesEqual(prev, curr)) {
      return true;
    }
  }
  return false;
}

function hasInvalidInfusionDuration(event: DosingEvent, maxDuration?: number): boolean {
  if (event.infusionDuration === undefined) {
    return false;
  }
  if (!Number.isFinite(event.infusionDuration) || event.infusionDuration <= 0) {
    return true;
  }
  if (
    maxDuration !== undefined &&
    event.infusionDuration > maxDuration &&
    !areTimesEqual(event.infusionDuration, maxDuration)
  ) {
    return true;
  }
  return false;
}

export function evaluateProfileGate(profile: ConcentrationTimeProfile): ProfileGateResult {
  const issues: GateIssue[] = [];
  const dosingMode: DosingMode = profile.dosingMode ?? DEFAULT_DOSING_MODE;
  const effectiveDoses = getEffectiveDosingEvents(profile);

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

  if (dosingMode === 'dosing-history') {
    if (effectiveDoses.length < MIN_DOSING_HISTORY_EVENTS) {
      issues.push({
        code: 'MIN_DOSING_EVENTS',
        message: 'Add at least 2 Dosing Events for Multiple Doses (Dosing History) mode.',
      });
    }
    const hasMissingOrNonPositiveAmount =
      effectiveDoses.length === 0 ||
      effectiveDoses.some(
        (event) => event.amount === null || !Number.isFinite(event.amount) || event.amount <= 0,
      );
    if (hasMissingOrNonPositiveAmount) {
      issues.push({
        code: 'POSITIVE_DOSE',
        message: 'Every Dosing Event must have a positive administered Dose (> 0).',
      });
    }
    const hasBadTimesOrInfusion =
      effectiveDoses.some(
        (event) =>
          !Number.isFinite(event.time) || event.time < 0 || hasInvalidInfusionDuration(event),
      ) || hasDuplicateDoseTimes(effectiveDoses);
    if (hasBadTimesOrInfusion) {
      issues.push({
        code: 'INVALID_DOSING_EVENTS',
        message:
          'Each Dosing Event must have a distinct finite time ≥ 0 and positive optional infusion duration (T_inf > 0).',
      });
    }
  } else if (dosingMode === 'steady-state-interval') {
    const maintenanceDose = effectiveDoses[0]?.amount ?? null;
    if (maintenanceDose === null || !Number.isFinite(maintenanceDose) || maintenanceDose <= 0) {
      issues.push({
        code: 'POSITIVE_DOSE',
        message: 'Enter a positive repeating Maintenance Dose (> 0).',
      });
    }
    const tau = profile.steadyStateInterval ?? null;
    const validTau = tau !== null && Number.isFinite(tau) && tau > 0;
    if (!validTau) {
      issues.push({
        code: 'STEADY_STATE_INTERVAL_REQUIRED',
        message: 'Enter a positive Dosing Interval (τ > 0) for Steady-State Interval mode.',
      });
    }
    if (
      effectiveDoses[0] &&
      hasInvalidInfusionDuration(effectiveDoses[0], validTau ? tau : undefined)
    ) {
      issues.push({
        code: 'INVALID_DOSING_EVENTS',
        message:
          'Infusion duration (T_inf) must be positive and cannot exceed the Dosing Interval (τ).',
      });
    }
    if (
      validTau &&
      profile.observations.some(
        (obs) => Number.isFinite(obs.time) && obs.time > tau && !areTimesEqual(obs.time, tau),
      )
    ) {
      issues.push({
        code: 'STEADY_STATE_OBSERVATION_OUT_OF_RANGE',
        message: `All Observations in Steady-State Interval mode must fall within [0, ${tau} ${profile.units.time}].`,
      });
    }
  } else {
    const primaryDose = effectiveDoses[0]?.amount ?? null;
    if (primaryDose === null || !Number.isFinite(primaryDose) || primaryDose <= 0) {
      issues.push({
        code: 'POSITIVE_DOSE',
        message: 'Enter a positive administered Dose (> 0).',
      });
    }
    if (
      effectiveDoses[0] &&
      (!Number.isFinite(effectiveDoses[0].time) ||
        effectiveDoses[0].time < 0 ||
        hasInvalidInfusionDuration(effectiveDoses[0]))
    ) {
      issues.push({
        code: 'INVALID_DOSING_EVENTS',
        message:
          'Dosing Event time must be ≥ 0 and optional infusion duration (T_inf) must be > 0.',
      });
    }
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

  const warnings = detectPreFirstDoseCarryoverWarnings(
    profile.observations,
    dosingMode,
    effectiveDoses,
    profile.units.time,
  );

  return {
    ready: issues.length === 0,
    activeObservationCount,
    requiresBodyWeight,
    issues,
    warnings,
  };
}

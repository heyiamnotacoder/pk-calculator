import {
  evaluateBatemanDerivatives,
  evaluateBatemanFactor,
  evaluateBatemanTimeDerivative,
  evaluateInfusionBasis,
  evaluateInfusionBasisDerivative,
  evaluateTwoCompExtravascularTimeDerivative,
  evaluateTwoCompExtravascularUnit,
} from './linearBasis';
import {
  backScaleSteadyStateIntercept,
  evaluateSteadyStateInfusionBasis,
  evaluateSteadyStateInfusionBasisDerivative,
  steadyStateExpBasis,
  steadyStateExpBasisDerivative,
} from './steadyStateCore';
import {
  evaluateSteadyStateBatemanDerivatives,
  evaluateSteadyStateBatemanFactor,
  evaluateSteadyStateBatemanTimeDerivative,
  evaluateSteadyStateTwoCompExtravascularTimeDerivative,
  evaluateSteadyStateTwoCompExtravascularUnit,
} from './steadyStateExtravascularMath';
import { areTimesEqual } from '../profile/dosingHistory';
import {
  resolveValidSteadyStateInterval,
  type NormalizedDosingEvent,
  type NormalizedProfile,
} from '../core/types';

/**
 * The dosing regimen a linear Structural Model is evaluated under (ADR-0006). Every linear basis
 * (bolus exponential, zero-order infusion, Bateman absorption, 2-Compartment Extravascular unit)
 * dispatches on it, so fitters and curves never branch on the dosing mode themselves.
 *
 * Times (`tau`) are in whatever unit the caller evaluates in: base hours inside fitters, display
 * units inside a candidate's `curveDisplay`.
 *
 * - `single`: one dose at t = 0 (the V1 semantics).
 * - `steady-state`: the closed-form repeating interval [0, tau] (Steady-State Interval mode).
 * - `history`: exact linear superposition over an explicit Dosing History (ADR-0006):
 *   C(t) = sum over doses with t_j < t of scale_j * C_unit(t - t_j). The sum is strict, so an
 *   Observation at a dose timestamp evaluates as the pre-dose trough C(t_j^-).
 */
export type LinearDosingRegimen =
  | { readonly kind: 'single' }
  | { readonly kind: 'steady-state'; readonly tau: number }
  | { readonly kind: 'history'; readonly doses: readonly RegimenDose[] };

/**
 * One Dosing Event of a `history` regimen. `scale` is its amount relative to the reference dose
 * (the first Dosing Event) that the fitted intercepts describe; `infusionDuration`, when present,
 * overrides the model's T_inf for this event only.
 */
export interface RegimenDose {
  readonly time: number;
  readonly scale: number;
  readonly infusionDuration?: number;
}

export const SINGLE_DOSE_REGIMEN: LinearDosingRegimen = { kind: 'single' };

/**
 * Build a Dosing History regimen (base hours) from a profile's Dosing Events, scaling every dose
 * against the first event's amount. Per-event T_inf is kept unless `ignoreEventInfusionDurations`
 * (a post-plot T_inf override applies one duration to every event).
 */
export function buildDosingHistoryRegimen(
  events: readonly Pick<NormalizedDosingEvent, 'timeHours' | 'amountMg' | 'infusionDurationHours'>[],
  options?: { readonly ignoreEventInfusionDurations?: boolean },
): LinearDosingRegimen {
  const sorted = [...events].sort((a, b) => a.timeHours - b.timeHours);
  const referenceMg = sorted[0]?.amountMg ?? 0;
  if (!(referenceMg > 0)) {
    return SINGLE_DOSE_REGIMEN;
  }
  return {
    kind: 'history',
    doses: sorted.map((event) => ({
      time: event.timeHours,
      scale: event.amountMg / referenceMg,
      ...(!options?.ignoreEventInfusionDurations &&
      event.infusionDurationHours !== undefined &&
      event.infusionDurationHours > 0
        ? { infusionDuration: event.infusionDurationHours }
        : {}),
    })),
  };
}

/**
 * The regimen a normalized profile is modeled under, from its DosingMode: Single Dose, the
 * Steady-State Interval [0, tau], or exact superposition over its Dosing History.
 */
export function resolveProfileRegimen(
  profile: Pick<NormalizedProfile, 'dosingMode' | 'steadyStateIntervalHours' | 'dosingEvents'>,
  options?: { readonly infusionDurationOverridden?: boolean },
): LinearDosingRegimen {
  switch (profile.dosingMode) {
    case 'single':
      return SINGLE_DOSE_REGIMEN;
    case 'steady-state-interval':
      return resolveSteadyStateRegimen(profile.steadyStateIntervalHours);
    case 'dosing-history':
      return profile.dosingEvents.length >= 2
        ? buildDosingHistoryRegimen(profile.dosingEvents, {
            ignoreEventInfusionDurations: options?.infusionDurationOverridden ?? false,
          })
        : SINGLE_DOSE_REGIMEN;
  }
}

/** Pure selector returning the regimen's Dosing History doses (empty for other regimens). */
export function getRegimenHistoryDoses(regimen: LinearDosingRegimen): readonly RegimenDose[] {
  return regimen.kind === 'history' ? regimen.doses : [];
}

/**
 * Index of the dose whose interval contains `time` (the last dose strictly before it), or -1
 * before the first dose. A sample at a dose timestamp belongs to the previous interval (trough).
 */
export function findRegimenDoseIndexBefore(doses: readonly RegimenDose[], time: number): number {
  let index = -1;
  for (let j = 0; j < doses.length; j += 1) {
    const dose = doses[j]!;
    if (!(dose.time < time) || areTimesEqual(dose.time, time)) {
      break;
    }
    index = j;
  }
  return index;
}

/** Shift every dose of a regimen later by `offset` (an Absorption Lag Time is exactly such a shift). */
export function delayRegimenDoses(regimen: LinearDosingRegimen, offset: number): LinearDosingRegimen {
  if (regimen.kind !== 'history' || !(offset > 0)) {
    return regimen;
  }
  return {
    kind: 'history',
    doses: regimen.doses.map((dose) => ({ ...dose, time: dose.time + offset })),
  };
}

/**
 * Exact linear superposition sum over doses strictly before `time` (doses sorted ascending):
 * sum of scale_j * unit(time - t_j, dose_j). A dose at `time` itself is excluded (pre-dose trough).
 */
function superpose(
  doses: readonly RegimenDose[],
  time: number,
  unit: (elapsed: number, dose: RegimenDose) => number,
): number {
  let sum = 0;
  for (const dose of doses) {
    if (!(dose.time < time) || areTimesEqual(dose.time, time)) {
      break;
    }
    sum += dose.scale * unit(time - dose.time, dose);
  }
  return sum;
}

/** Element-wise superposition for derivative tuples. */
function superposeTuple<T extends readonly number[]>(
  doses: readonly RegimenDose[],
  time: number,
  zero: T,
  unit: (elapsed: number, dose: RegimenDose) => T,
): T {
  const sum = [...zero];
  for (const dose of doses) {
    if (!(dose.time < time) || areTimesEqual(dose.time, time)) {
      break;
    }
    const term = unit(time - dose.time, dose);
    for (let i = 0; i < sum.length; i += 1) {
      sum[i] = sum[i]! + dose.scale * term[i]!;
    }
  }
  return sum as unknown as T;
}

/** A Steady-State Interval regimen when tau is a valid positive interval, otherwise a single dose. */
export function resolveSteadyStateRegimen(tau: number | null | undefined): LinearDosingRegimen {
  const valid = resolveValidSteadyStateInterval(tau);
  return valid !== null ? { kind: 'steady-state', tau: valid } : SINGLE_DOSE_REGIMEN;
}

/** The regimen's steady-state Dosing Interval tau, or null for every non-steady-state regimen. */
export function getRegimenSteadyStateInterval(regimen: LinearDosingRegimen): number | null {
  return regimen.kind === 'steady-state' ? regimen.tau : null;
}

/** Convert the regimen's time quantities with a unit conversion (e.g. base hours → display units). */
export function convertRegimenTime(
  regimen: LinearDosingRegimen,
  convertTime: (time: number) => number,
): LinearDosingRegimen {
  switch (regimen.kind) {
    case 'single':
      return regimen;
    case 'steady-state':
      return { kind: 'steady-state', tau: convertTime(regimen.tau) };
    case 'history':
      return {
        kind: 'history',
        doses: regimen.doses.map((dose) => ({
          time: convertTime(dose.time),
          scale: dose.scale,
          ...(dose.infusionDuration !== undefined
            ? { infusionDuration: convertTime(dose.infusionDuration) }
            : {}),
        })),
      };
  }
}

/**
 * Convert a Stage 1 Feathering intercept to the single-dose intercept the fitters parameterize:
 * steady-state intercepts are back-scaled by (1 - exp(-rate * tau)); others are already single-dose.
 */
export function backScaleRegimenIntercept(
  intercept: number,
  rate: number,
  regimen: LinearDosingRegimen,
): number {
  return regimen.kind === 'steady-state'
    ? backScaleSteadyStateIntercept(intercept, rate, regimen.tau)
    : intercept;
}

/** IV Bolus exponential basis per unit intercept: exp(-rate * t) under the regimen. */
export function evaluateRegimenBolusBasis(
  rate: number,
  time: number,
  regimen: LinearDosingRegimen,
): number {
  switch (regimen.kind) {
    case 'single':
      return Math.exp(-rate * time);
    case 'steady-state':
      return steadyStateExpBasis(rate, time, regimen.tau, true);
    case 'history':
      return superpose(regimen.doses, time, (elapsed) => Math.exp(-rate * elapsed));
  }
}

/** Exact d/d(rate) of evaluateRegimenBolusBasis. */
export function evaluateRegimenBolusBasisDerivative(
  rate: number,
  time: number,
  regimen: LinearDosingRegimen,
): number {
  switch (regimen.kind) {
    case 'single':
      return -time * Math.exp(-rate * time);
    case 'steady-state':
      return steadyStateExpBasisDerivative(rate, time, regimen.tau, true);
    case 'history':
      return superpose(regimen.doses, time, (elapsed) => -elapsed * Math.exp(-rate * elapsed));
  }
}

/** Zero-order IV Infusion basis per bolus-equivalent intercept A = D/V under the regimen. */
export function evaluateRegimenInfusionBasis(
  rate: number,
  time: number,
  tInf: number,
  regimen: LinearDosingRegimen,
): number {
  switch (regimen.kind) {
    case 'single':
      return evaluateInfusionBasis(rate, time, tInf);
    case 'steady-state':
      return evaluateSteadyStateInfusionBasis(rate, time, tInf, regimen.tau);
    case 'history':
      return superpose(regimen.doses, time, (elapsed, dose) =>
        evaluateInfusionBasis(rate, elapsed, dose.infusionDuration ?? tInf),
      );
  }
}

/** Exact d/d(rate) of evaluateRegimenInfusionBasis. */
export function evaluateRegimenInfusionBasisDerivative(
  rate: number,
  time: number,
  tInf: number,
  regimen: LinearDosingRegimen,
): number {
  switch (regimen.kind) {
    case 'single':
      return evaluateInfusionBasisDerivative(rate, time, tInf);
    case 'steady-state':
      return evaluateSteadyStateInfusionBasisDerivative(rate, time, tInf, regimen.tau);
    case 'history':
      return superpose(regimen.doses, time, (elapsed, dose) =>
        evaluateInfusionBasisDerivative(rate, elapsed, dose.infusionDuration ?? tInf),
      );
  }
}

/** Dimensionless Bateman absorption factor under the regimen, with optional Absorption Lag Time. */
export function evaluateRegimenBatemanFactor(
  ka: number,
  ke: number,
  time: number,
  regimen: LinearDosingRegimen,
  tLag = 0,
): number {
  switch (regimen.kind) {
    case 'single':
      return evaluateBatemanFactor(ka, ke, time - tLag);
    case 'steady-state':
      return evaluateSteadyStateBatemanFactor(ka, ke, time, regimen.tau, tLag);
    case 'history':
      return superpose(regimen.doses, time, (elapsed) => evaluateBatemanFactor(ka, ke, elapsed - tLag));
  }
}

/** Natural-parameter derivatives [dC/d(scale), dC/d(ka), dC/d(ke)] of scale * Bateman under the regimen. */
export function evaluateRegimenBatemanDerivatives(
  scale: number,
  ka: number,
  ke: number,
  time: number,
  regimen: LinearDosingRegimen,
  tLag = 0,
): readonly [number, number, number] {
  switch (regimen.kind) {
    case 'single':
      return evaluateBatemanDerivatives(scale, ka, ke, time - tLag);
    case 'steady-state':
      return evaluateSteadyStateBatemanDerivatives(scale, ka, ke, time, regimen.tau, tLag);
    case 'history':
      return superposeTuple(regimen.doses, time, [0, 0, 0] as const, (elapsed) =>
        evaluateBatemanDerivatives(scale, ka, ke, elapsed - tLag),
      );
  }
}

/** Exact d/dt of evaluateRegimenBatemanFactor (lag sensitivity is dC/d(t_lag) = -scale * d/dt). */
export function evaluateRegimenBatemanTimeDerivative(
  ka: number,
  ke: number,
  time: number,
  regimen: LinearDosingRegimen,
  tLag = 0,
): number {
  switch (regimen.kind) {
    case 'single':
      return evaluateBatemanTimeDerivative(ka, ke, time - tLag);
    case 'steady-state':
      return evaluateSteadyStateBatemanTimeDerivative(ka, ke, time, regimen.tau, tLag);
    case 'history':
      return superpose(regimen.doses, time, (elapsed) =>
        evaluateBatemanTimeDerivative(ka, ke, elapsed - tLag),
      );
  }
}

/** 2-Compartment Extravascular unit response (per F*D/Vc) under the regimen. */
export function evaluateRegimenTwoCompExtravascularUnit(
  k10: number,
  k12: number,
  k21: number,
  ka: number,
  time: number,
  regimen: LinearDosingRegimen,
  tLag = 0,
): number {
  switch (regimen.kind) {
    case 'single':
      return evaluateTwoCompExtravascularUnit(k10, k12, k21, ka, time - tLag);
    case 'steady-state':
      return evaluateSteadyStateTwoCompExtravascularUnit(k10, k12, k21, ka, time, regimen.tau, tLag);
    case 'history':
      return superpose(regimen.doses, time, (elapsed) =>
        evaluateTwoCompExtravascularUnit(k10, k12, k21, ka, elapsed - tLag),
      );
  }
}

/** Exact d/dt of evaluateRegimenTwoCompExtravascularUnit. */
export function evaluateRegimenTwoCompExtravascularTimeDerivative(
  k10: number,
  k12: number,
  k21: number,
  ka: number,
  time: number,
  regimen: LinearDosingRegimen,
  tLag = 0,
): number {
  switch (regimen.kind) {
    case 'single':
      return evaluateTwoCompExtravascularTimeDerivative(k10, k12, k21, ka, time - tLag);
    case 'steady-state':
      return evaluateSteadyStateTwoCompExtravascularTimeDerivative(
        k10,
        k12,
        k21,
        ka,
        time,
        regimen.tau,
        tLag,
      );
    case 'history':
      return superpose(regimen.doses, time, (elapsed) =>
        evaluateTwoCompExtravascularTimeDerivative(k10, k12, k21, ka, elapsed - tLag),
      );
  }
}

/**
 * Whether the regimen leaves concentration identically zero at `time` for every parameter set
 * (a single dose before the lagged onset), so a fitter can skip finite-difference work there.
 */
export function isRegimenBeforeOnset(
  time: number,
  regimen: LinearDosingRegimen,
  tLag = 0,
): boolean {
  switch (regimen.kind) {
    case 'single':
      return time - tLag <= 0;
    case 'steady-state':
      return false;
    case 'history': {
      const first = regimen.doses[0];
      return first === undefined || time - first.time - tLag <= 0;
    }
  }
}

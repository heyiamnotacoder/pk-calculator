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
import { resolveValidSteadyStateInterval } from '../core/types';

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
 */
export type LinearDosingRegimen =
  | { readonly kind: 'single' }
  | { readonly kind: 'steady-state'; readonly tau: number };

export const SINGLE_DOSE_REGIMEN: LinearDosingRegimen = { kind: 'single' };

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
  return regimen.kind === 'single' && time - tLag <= 0;
}

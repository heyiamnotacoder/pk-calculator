/**
 * The Disposition of a linear Structural Model (ADR-0012): its concentration response to a unit dose
 * placed directly in the central compartment, as a sum of exponential phases c_i * exp(-lambda_i * t).
 * It covers distribution and elimination only; absorption and infusion are input terms kept beside it.
 *
 * Every volume, clearance and half-life a Disposition implies is derived here on demand, never stored.
 */

/** One exponential phase: coefficient c_i (concentration per unit dose) and exponent lambda_i (1/time). */
export interface DispositionPhase {
  readonly coefficient: number;
  readonly rate: number;
}

/** One phase per compartment, each with a positive finite coefficient and rate. */
export type Disposition = readonly DispositionPhase[];

export interface DispositionMetrics {
  /** CL = 1 / sum(c_i / lambda_i). */
  readonly clearance: number;
  /** V_c = 1 / sum(c_i). */
  readonly centralVolume: number;
  /** MRT = sum(c_i / lambda_i^2) / sum(c_i / lambda_i). */
  readonly meanResidenceTime: number;
  /** V_ss = CL * MRT. */
  readonly steadyStateVolume: number;
  /** lambda_z: the slowest exponent. */
  readonly terminalRate: number;
  /** V_term = CL / lambda_z (V_d,beta or V_d,gamma for 2-/3-compartment models). */
  readonly terminalVolume: number;
  /** ln 2 / lambda_z. */
  readonly terminalHalfLife: number;
  /** Effective Half-Life = ln 2 * MRT. */
  readonly effectiveHalfLife: number;
}

/** The one-phase Disposition of a 1-compartment model with volume V and elimination rate constant k. */
export function oneCompartmentDisposition(volume: number, rate: number): Disposition {
  return [{ coefficient: 1 / volume, rate }];
}

/** Derive CL, V_c, MRT, V_ss, the terminal phase and the Effective Half-Life from a Disposition. */
export function deriveDispositionMetrics(disposition: Disposition): DispositionMetrics {
  let coefficientSum = 0;
  let auc = 0;
  let aumc = 0;
  let terminalRate = Infinity;
  for (const { coefficient, rate } of disposition) {
    coefficientSum += coefficient;
    auc += coefficient / rate;
    aumc += coefficient / (rate * rate);
    terminalRate = Math.min(terminalRate, rate);
  }
  const clearance = 1 / auc;
  const meanResidenceTime = aumc / auc;
  return {
    clearance,
    centralVolume: 1 / coefficientSum,
    meanResidenceTime,
    steadyStateVolume: clearance * meanResidenceTime,
    terminalRate,
    terminalVolume: clearance / terminalRate,
    terminalHalfLife: Math.LN2 / terminalRate,
    effectiveHalfLife: Math.LN2 * meanResidenceTime,
  };
}

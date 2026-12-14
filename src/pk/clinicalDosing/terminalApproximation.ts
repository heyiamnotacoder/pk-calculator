import { type ResolvedLinearPkParameters } from './clinicalDosingTypes';
import { deriveDispositionMetrics, oneCompartmentDisposition } from '../kinetics/disposition';

/**
 * The 1-compartment terminal approximation of a Disposition: systemic CL, the terminal volume
 * (V_d,β / V_d,γ) and the terminal phase's rate and half-life. For a 1-compartment model it is exact.
 *
 * The linear Clinical Dosing solvers read this view until each mode moves to exact evaluation on
 * the whole Disposition (ADR-0012); it is derived on demand, never stored.
 */
export interface TerminalApproximationPk {
  readonly clBase: number;
  readonly vdBase: number;
  readonly keBase: number;
  readonly tHalfBase: number;
}

export function getTerminalApproximationPk(
  params: Pick<ResolvedLinearPkParameters, 'disposition'>,
): TerminalApproximationPk {
  const metrics = deriveDispositionMetrics(params.disposition);
  return {
    clBase: metrics.clearance,
    vdBase: metrics.terminalVolume,
    keBase: metrics.terminalRate,
    tHalfBase: metrics.terminalHalfLife,
  };
}

/**
 * The same parameters with clearance replaced by a patient's implied clearance (from an observed
 * level), keeping the terminal volume: a one-phase Disposition with ke = CL_implied / V_d.
 */
export function withImpliedClearance(
  params: ResolvedLinearPkParameters,
  impliedClearanceBase: number,
): ResolvedLinearPkParameters {
  const { vdBase } = getTerminalApproximationPk(params);
  return {
    ...params,
    disposition: oneCompartmentDisposition(vdBase, impliedClearanceBase / vdBase),
  };
}

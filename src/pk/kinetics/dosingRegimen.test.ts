import { describe, expect, it } from 'vitest';
import {
  convertRegimenTime,
  evaluateRegimenBolusBasis,
  getRegimenSteadyStateInterval,
  resolveSteadyStateRegimen,
  SINGLE_DOSE_REGIMEN,
} from './dosingRegimen';

describe('LinearDosingRegimen', () => {
  it('resolves a missing or invalid tau to the single-dose regimen', () => {
    expect(resolveSteadyStateRegimen(null)).toEqual(SINGLE_DOSE_REGIMEN);
    expect(resolveSteadyStateRegimen(-4)).toEqual(SINGLE_DOSE_REGIMEN);
  });

  it('resolves a valid tau to a steady-state regimen', () => {
    expect(resolveSteadyStateRegimen(12)).toEqual({ kind: 'steady-state', tau: 12 });
  });

  it('converts steady-state tau into display units', () => {
    const regimen = convertRegimenTime({ kind: 'steady-state', tau: 12 }, (t) => t * 60);
    expect(getRegimenSteadyStateInterval(regimen)).toBe(720);
  });

  it('evaluates the steady-state bolus basis at t = 0 as the pre-dose trough C_ss(tau)', () => {
    const regimen = resolveSteadyStateRegimen(12);
    expect(evaluateRegimenBolusBasis(0.2, 0, regimen)).toBeCloseTo(
      evaluateRegimenBolusBasis(0.2, 12, regimen),
      12,
    );
  });
});

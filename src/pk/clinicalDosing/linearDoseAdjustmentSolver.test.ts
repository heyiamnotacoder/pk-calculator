import { describe, expect, it } from 'vitest';
import {
  formatSignedDoseDelta,
  resolveStandaloneLinearParameters,
  solveLinearDoseAdjustment,
} from '../index';

describe('solveLinearDoseAdjustment', () => {
  it('computes new intermittent dose and exact positive signed delta (+150 mg q12h)', () => {
    const sol = solveLinearDoseAdjustment(null, {
      regimenStyle: 'intermittent',
      currentDoseOrRateDisplay: 300,
      currentIntervalDisplay: 12,
      observedCssDisplay: 10,
      targetCssDisplay: 15,
      includeLoadingBoost: false,
      fallbackUnits: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    });

    expect(sol.status).toBe('ok');
    expect(sol.newDoseOrRate!.display).toBeCloseTo(450, 6);
    expect(sol.signedDelta!.display).toBeCloseTo(150, 6);
    expect(sol.formattedSignedDelta).toBe('+150 mg q12h');
    expect(sol.formattedNewRegimen).toBe('450 mg q12h');
    expect(sol.percentChange).toBeCloseTo(50, 6);
    expect(sol.impliedClearance!.display).toBeCloseTo(2.5, 6);
  });

  it('computes negative signed delta and washout hold time when reducing concentration with known Vd', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 2.5,
      vdDisplay: 35,
    });

    const sol = solveLinearDoseAdjustment(resolved.params, {
      regimenStyle: 'intermittent',
      currentDoseOrRateDisplay: 500,
      currentIntervalDisplay: 12,
      observedCssDisplay: 20,
      targetCssDisplay: 12,
      includeLoadingBoost: false,
    });

    const impliedCl = 500 / (20 * 12);
    const impliedKe = impliedCl / 35;
    const expectedHold = Math.log(20 / 12) / impliedKe;

    expect(sol.status).toBe('ok');
    expect(sol.newDoseOrRate!.display).toBeCloseTo(300, 4);
    expect(sol.signedDelta!.display).toBeCloseTo(-200, 4);
    expect(sol.formattedSignedDelta).toBe('-200 mg q12h');
    expect(sol.percentChange).toBeCloseTo(-40, 4);
    expect(sol.washoutHoldTime!.display).toBeCloseTo(expectedHold, 3);
    expect(sol.catchUpLoadingBoost).toBeNull();
  });

  it('computes catch-up loading boost when raising concentration with known Vd', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3,
      vdDisplay: 35,
      bioavailability: 0.8,
    });

    const sol = solveLinearDoseAdjustment(resolved.params, {
      regimenStyle: 'intermittent',
      currentDoseOrRateDisplay: 300,
      currentIntervalDisplay: 12,
      observedCssDisplay: 10,
      targetCssDisplay: 15,
      includeLoadingBoost: true,
    });

    expect(sol.status).toBe('ok');
    expect(sol.catchUpLoadingBoost!.display).toBeCloseTo(218.75, 4);
  });

  it('rejects continuous IV infusion dose adjustment when active PK parameters are extravascular', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3,
      vdDisplay: 35,
      bioavailability: 0.8,
    });

    const sol = solveLinearDoseAdjustment(resolved.params, {
      regimenStyle: 'continuous-infusion',
      currentDoseOrRateDisplay: 40,
      observedCssDisplay: 8,
      targetCssDisplay: 12,
      includeLoadingBoost: false,
    });

    expect(sol.status).toBe('invalid');
    expect(sol.errors.some((e) => /continuous iv infusion/i.test(e))).toBe(true);
  });

  it('supports continuous IV infusion rate adjustment with exact signed delta', () => {
    const sol = solveLinearDoseAdjustment(null, {
      regimenStyle: 'continuous-infusion',
      currentDoseOrRateDisplay: 40,
      observedCssDisplay: 8,
      targetCssDisplay: 12,
      includeLoadingBoost: false,
      fallbackUnits: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    });

    expect(sol.status).toBe('ok');
    expect(sol.newDoseOrRate!.display).toBeCloseTo(60, 6);
    expect(sol.signedDelta!.display).toBeCloseTo(20, 6);
    expect(sol.formattedSignedDelta).toBe('+20 mg/h');
    expect(sol.formattedNewRegimen).toBe('60 mg/h');
    expect(sol.percentChange).toBeCloseTo(50, 6);
  });

  it('scales intermittent dose proportionally when changing dosing interval (q12h -> q8h)', () => {
    const sol = solveLinearDoseAdjustment(null, {
      regimenStyle: 'intermittent',
      currentDoseOrRateDisplay: 300,
      currentIntervalDisplay: 12,
      targetIntervalDisplay: 8,
      observedCssDisplay: 10,
      targetCssDisplay: 15,
      includeLoadingBoost: false,
      fallbackUnits: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    });

    expect(sol.status).toBe('ok');
    expect(sol.newDoseOrRate!.display).toBeCloseTo(300, 6);
    expect(sol.formattedNewRegimen).toBe('300 mg q8h');
    expect(sol.percentChange).toBeCloseTo(50, 6);
  });

  it('formats signed dose deltas cleanly for positive, negative, and zero changes', () => {
    expect(formatSignedDoseDelta(150, 'mg', 12, 'h')).toBe('+150 mg q12h');
    expect(formatSignedDoseDelta(-50, 'mg', 8, 'h')).toBe('-50 mg q8h');
    expect(formatSignedDoseDelta(0, 'mg', 12, 'h')).toBe('0 mg q12h');
    expect(formatSignedDoseDelta(25, 'mg/h', null, 'h')).toBe('+25 mg/h');
  });
});

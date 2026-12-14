import { describe, expect, it } from 'vitest';
import {
  extractLinkedLinearParameters,
  identifyModels,
  loadPresetProfile,
  resolveStandaloneLinearParameters,
  selectActiveModelCandidate,
  getTerminalApproximationPk,
} from '../index';

describe('extractLinkedLinearParameters', () => {
  it('extracts exact CL, Vd, ke, and t1/2 from a fitted 1-Compartment IV Bolus profile', () => {
    const profile = loadPresetProfile('1comp-iv-bolus');
    const modeling = identifyModels(profile);
    const candidate = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('ready');
    expect(extracted.params).not.toBeNull();
    expect(extracted.params!.route).toBe('iv-bolus');
    expect(extracted.params!.apparentParameters).toBe(false);
    expect(extracted.params!.bioavailability).toBe(1);
    expect(getTerminalApproximationPk(extracted.params!).clBase).toBeCloseTo(3.75, 2);
    expect(getTerminalApproximationPk(extracted.params!).vdBase).toBeCloseTo(25, 2);
    expect(getTerminalApproximationPk(extracted.params!).keBase).toBeCloseTo(0.15, 3);
    expect(getTerminalApproximationPk(extracted.params!).tHalfBase).toBeCloseTo(Math.LN2 / 0.15, 2);
  });

  it('extracts CL, Vd, and T_inf from a fitted IV Infusion profile', () => {
    const profile = loadPresetProfile('iv-infusion');
    const modeling = identifyModels(profile);
    const candidate = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('ready');
    expect(extracted.params!.route).toBe('iv-infusion');
    expect(getTerminalApproximationPk(extracted.params!).clBase).toBeCloseTo(6.0, 2);
    expect(getTerminalApproximationPk(extracted.params!).vdBase).toBeCloseTo(40.0, 2);
    expect(extracted.params!.infusionDurationBase).toBeCloseTo(2.0, 1);
  });

  it('links CL/F and Vd/F fitted over a Dosing History into Clinical Dosing', () => {
    const profile = loadPresetProfile('multi-dose-oral');
    const candidate = selectActiveModelCandidate(identifyModels(profile), null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('ready');
    expect(extracted.params!.route).toBe('extravascular');
    expect(getTerminalApproximationPk(extracted.params!).clBase).toBeCloseTo(4, 2);
    expect(getTerminalApproximationPk(extracted.params!).vdBase).toBeCloseTo(40, 1);
  });

  it('preserves Apparent Parameters (CL/F, Vd/F) and effective F=1 for an Extravascular profile without bioavailability', () => {
    const profile = loadPresetProfile('1comp-oral');
    const modeling = identifyModels(profile);
    const candidate = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('ready');
    expect(extracted.params!.route).toBe('extravascular');
    expect(extracted.params!.apparentParameters).toBe(true);
    expect(extracted.params!.bioavailability).toBe(1);
    expect(getTerminalApproximationPk(extracted.params!).clBase).toBeCloseTo(2.72, 2);
    expect(getTerminalApproximationPk(extracted.params!).vdBase).toBeCloseTo(32.0, 2);
    expect(extracted.params!.kaBase).toBeCloseTo(1.5, 2);
    expect(extracted.params!.notes.some((w) => w.code === 'APPARENT_PARAMETERS')).toBe(true);
  });

  it('uses true CL, Vd, and F when post-plot bioavailability F is provided on an Extravascular profile', () => {
    const base = loadPresetProfile('1comp-oral');
    const profile = {
      ...base,
      dosingEvents: [
        { ...base.dosingEvents[0]!, route: 'extravascular' as const, bioavailability: 0.8 },
      ],
    };
    const modeling = identifyModels(profile);
    const candidate = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('ready');
    expect(extracted.params!.apparentParameters).toBe(false);
    expect(extracted.params!.bioavailability).toBeCloseTo(0.8, 6);
    expect(getTerminalApproximationPk(extracted.params!).clBase).toBeCloseTo(2.72 * 0.8, 2);
    expect(getTerminalApproximationPk(extracted.params!).vdBase).toBeCloseTo(32.0 * 0.8, 2);
  });

  it('flags 2-Compartment linked fits with a 1-compartment terminal approximation note', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const modeling = identifyModels(profile);
    const candidate = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('ready');
    expect(extracted.params!.disposition).toHaveLength(2);
    expect(extracted.params!.notes.some((w) => w.code === 'TWO_COMP_APPROXIMATION')).toBe(true);
    expect(getTerminalApproximationPk(extracted.params!).clBase).toBeCloseTo(4.55, 1);
    expect(getTerminalApproximationPk(extracted.params!).keBase).toBeCloseTo(0.12, 2);
  });

  it('rejects a Non-Linear Elimination (Michaelis–Menten) fitted profile for linear dosing', () => {
    const profile = loadPresetProfile('1comp-michaelis-menten');
    const modeling = identifyModels(profile);
    const candidate = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('non-linear-profile');
    expect(extracted.params).toBeNull();
    expect(extracted.message).toMatch(/Non-Linear Elimination|Michaelis/i);
  });
});

describe('resolveStandaloneLinearParameters', () => {
  it('resolves CL & Vd parameterization into consistent ke and t1/2', () => {
    const res = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3.75,
      vdDisplay: 25,
    });

    expect(res.valid).toBe(true);
    expect(getTerminalApproximationPk(res.params!).clBase).toBeCloseTo(3.75, 6);
    expect(getTerminalApproximationPk(res.params!).vdBase).toBeCloseTo(25, 6);
    expect(getTerminalApproximationPk(res.params!).keBase).toBeCloseTo(0.15, 6);
    expect(getTerminalApproximationPk(res.params!).tHalfBase).toBeCloseTo(Math.LN2 / 0.15, 6);
  });

  it('resolves ke & Vd parameterization into CL and t1/2', () => {
    const res = resolveStandaloneLinearParameters({
      paramMode: 'ke-vd',
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      keDisplay: 0.1,
      vdDisplay: 35,
      bioavailability: 0.8,
    });

    expect(res.valid).toBe(true);
    expect(getTerminalApproximationPk(res.params!).clBase).toBeCloseTo(3.5, 6);
    expect(getTerminalApproximationPk(res.params!).tHalfBase).toBeCloseTo(Math.LN2 / 0.1, 6);
    expect(res.params!.bioavailability).toBeCloseTo(0.8, 6);
  });

  it('resolves t1/2 & Vd parameterization into ke and CL', () => {
    const res = resolveStandaloneLinearParameters({
      paramMode: 'thalf-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      tHalfDisplay: 8,
      vdDisplay: 35,
    });

    expect(res.valid).toBe(true);
    expect(getTerminalApproximationPk(res.params!).keBase).toBeCloseTo(Math.LN2 / 8, 6);
    expect(getTerminalApproximationPk(res.params!).clBase).toBeCloseTo((Math.LN2 / 8) * 35, 6);
  });

  it('resolves CL & t1/2 parameterization into ke and Vd', () => {
    const res = resolveStandaloneLinearParameters({
      paramMode: 'cl-thalf',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 4.2,
      tHalfDisplay: 3,
    });

    expect(res.valid).toBe(true);
    expect(getTerminalApproximationPk(res.params!).keBase).toBeCloseTo(Math.LN2 / 3, 6);
    expect(getTerminalApproximationPk(res.params!).vdBase).toBeCloseTo(4.2 / (Math.LN2 / 3), 6);
  });

  it('normalizes non-hour time units (min) and weight-based dose units (mg/kg) accurately', () => {
    const res = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'min', concentration: 'mg/L', dose: 'mg/kg' },
      bodyWeightKg: 70,
      clDisplay: 0.1,
      vdDisplay: 30,
    });

    expect(res.valid).toBe(true);
    expect(getTerminalApproximationPk(res.params!).clBase).toBeCloseTo(6.0, 6);
    expect(getTerminalApproximationPk(res.params!).keBase).toBeCloseTo(0.2, 6);
  });

  it('rejects weight-based dose units when body weight is missing', () => {
    const res = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg/kg' },
      bodyWeightKg: null,
      clDisplay: 4,
      vdDisplay: 30,
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => /body weight/i.test(e))).toBe(true);
  });

  it('rejects bioavailability outside (0, 1] or NaN for extravascular route', () => {
    const resHigh = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3,
      vdDisplay: 35,
      bioavailability: 1.25,
    });
    const resMalformed = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3,
      vdDisplay: 35,
      bioavailability: Number.NaN,
    });

    expect(resHigh.valid).toBe(false);
    expect(resHigh.errors.some((e) => /bioavailability/i.test(e))).toBe(true);
    expect(resMalformed.valid).toBe(false);
    expect(resMalformed.errors.some((e) => /bioavailability/i.test(e))).toBe(true);
  });
});

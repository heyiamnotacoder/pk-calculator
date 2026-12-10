import { describe, expect, it } from 'vitest';
import {
  estimateMichaelisMentenTwoPoint,
  extractLinkedMichaelisMentenParameters,
  identifyModels,
  loadPresetProfile,
  resolveStandaloneManualMmParameters,
  selectActiveModelCandidate,
  type ProfileUnits,
} from '../index';

const STANDARD_UNITS: ProfileUnits = {
  time: 'h',
  concentration: 'mg/L',
  dose: 'mg',
};

describe('V1.8 Michaelis–Menten Clinical Parameters & 2-Point Estimator (Seam 1)', () => {
  it('estimates exact Vmax and Km from classic published Phenytoin free-acid 2-point steady-state pairs', () => {
    // Classic textbook phenytoin free acid (S = 1, F = 1):
    // Pair 1: 300 mg/day -> 10 mg/L; Pair 2: 400 mg/day -> 20 mg/L
    // Expected: Km = (400 - 300) / (300/10 - 400/20) = 100 / 10 = 10 mg/L
    //           Vmax = 300 * (1 + 10/10) = 600 mg/day = 25 mg/h
    const result = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 400,
      css2Display: 20,
      saltFactor: 1,
      bioavailability: 1,
      vdDisplay: 45,
    });

    expect(result.valid).toBe(true);
    expect(result.params).not.toBeNull();
    expect(result.params!.kmBase).toBeCloseTo(10, 8);
    expect(result.params!.vmaxBase).toBeCloseTo(25, 8);
    expect(result.params!.vmaxBase * 24).toBeCloseTo(600, 8);
    expect(result.params!.vdBase).toBeCloseTo(45, 8);
    expect(result.params!.estimationMethod).toBe('two-point');
  });

  it('accounts for sodium phenytoin salt factor (S = 0.92) and bioavailability (F) in 2-point estimation', () => {
    // Sodium phenytoin capsules (S = 0.92, F = 1.0):
    // Pair 1: 300 mg/day (R1 = 276 mg/day) -> 8 mg/L (CL1 = 34.5 L/day)
    // Pair 2: 400 mg/day (R2 = 368 mg/day) -> 20 mg/L (CL2 = 18.4 L/day)
    // Km = (368 - 276) / (34.5 - 18.4) = 92 / 16.1 = 5.71428571 mg/L
    // Vmax = 276 * (1 + 5.71428571 / 8) = 473.142857 mg/day = 19.7142857 mg/h
    const result = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 8,
      dailyDose2Display: 400,
      css2Display: 20,
      saltFactor: 0.92,
      bioavailability: 1,
    });

    expect(result.valid).toBe(true);
    expect(result.params!.kmBase).toBeCloseTo(92 / 16.1, 8);
    expect(result.params!.vmaxBase * 24).toBeCloseTo(473.14285714, 6);
    expect(result.params!.saltFactor).toBeCloseTo(0.92, 8);
    expect(result.params!.vdBase).toBeNull();
  });

  it('produces identical Vmax and Km regardless of whether the higher or lower dose pair is entered first', () => {
    const forward = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 400,
      css2Display: 20,
    });
    const reversed = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 400,
      css1Display: 20,
      dailyDose2Display: 300,
      css2Display: 10,
    });

    expect(reversed.valid).toBe(true);
    expect(reversed.params!.vmaxBase).toBeCloseTo(forward.params!.vmaxBase, 10);
    expect(reversed.params!.kmBase).toBeCloseTo(forward.params!.kmBase, 10);
    // Preserves entry order so Pair 2 remains the patient's most recent steady-state regimen
    expect(reversed.params!.referencePairs![1].dailyDoseDisplay).toBe(300);
    expect(reversed.params!.referencePairs![1].cssDisplay).toBe(10);
  });

  it('flags non-monotonic steady-state pairs where a higher dose yields a lower concentration', () => {
    const result = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 15,
      dailyDose2Display: 400,
      css2Display: 12,
    });

    expect(result.valid).toBe(false);
    expect(result.params).toBeNull();
    expect(result.errors.some((e) => /non-monotonic/i.test(e))).toBe(true);
  });

  it('flags sub-proportional pairs that imply impossible negative Km / Vmax', () => {
    // 300 -> 10 (CL = 30), 600 -> 15 (CL = 40 > 30) => Km = 300 / (-10) = -30 mg/L (impossible)
    const result = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 600,
      css2Display: 15,
    });

    expect(result.valid).toBe(false);
    expect(result.params).toBeNull();
    expect(result.errors.some((e) => /negative km/i.test(e))).toBe(true);
  });

  it('flags strictly dose-proportional (linear) steady-state pairs where Km is undefined', () => {
    // 300 -> 10 (CL = 30), 450 -> 15 (CL = 30) => linear kinetics
    const result = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 450,
      css2Display: 15,
    });

    expect(result.valid).toBe(false);
    expect(result.params).toBeNull();
    expect(result.errors.some((e) => /dose-proportional|linear/i.test(e))).toBe(true);
  });

  it('flags duplicate steady-state daily doses cleanly', () => {
    const sameDose = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 300,
      css2Display: 15,
    });
    expect(sameDose.valid).toBe(false);
    expect(sameDose.errors.some((e) => /distinct/i.test(e))).toBe(true);
  });

  it('flags duplicate steady-state concentrations cleanly', () => {
    const sameCss = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 400,
      css2Display: 10,
    });
    expect(sameCss.valid).toBe(false);
    expect(sameCss.errors.some((e) => /distinct/i.test(e))).toBe(true);
  });

  it('validates salt factor S and bioavailability F bounds in 2-point estimation', () => {
    const badSalt = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 400,
      css2Display: 20,
      saltFactor: 1.5,
    });
    expect(badSalt.valid).toBe(false);
    expect(badSalt.errors.some((e) => /salt factor/i.test(e))).toBe(true);
  });

  it('resolves manually entered (Vmax, Km, Vd) parameters when Vmax is given per day', () => {
    const perDay = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 480, // 480 mg/day = 20 mg/h
      kmDisplay: 4,
      vdDisplay: 45,
      saltFactor: 0.92,
      bioavailability: 1,
    });
    expect(perDay.valid).toBe(true);
    expect(perDay.params!.vmaxBase).toBeCloseTo(20, 8);
    expect(perDay.params!.kmBase).toBeCloseTo(4, 8);
    expect(perDay.params!.vdBase).toBeCloseTo(45, 8);
  });

  it('resolves manually entered (Vmax, Km, Vd) parameters when Vmax is given per display time unit', () => {
    const perHour = resolveStandaloneManualMmParameters({
      route: 'iv-bolus',
      units: STANDARD_UNITS,
      vmaxPeriod: 'time-unit',
      vmaxDisplay: 80, // 80 mg/h = 1920 mg/day
      kmDisplay: 4,
      vdDisplay: 40,
    });
    expect(perHour.valid).toBe(true);
    expect(perHour.params!.vmaxBase).toBeCloseTo(80, 8);
    expect(perHour.params!.kmBase).toBeCloseTo(4, 8);
    expect(perHour.params!.vdBase).toBeCloseTo(40, 8);
  });

  it('extracts linked (Vmax, Km, Vd) from a fitted Non-Linear Elimination (Michaelis–Menten) profile', () => {
    // Built-in 1comp-michaelis-menten preset: D = 1000 mg, Vd = 40 L, Vmax = 80 mg/h, Km = 4.0 mg/L
    const profile = loadPresetProfile('1comp-michaelis-menten');
    const idResult = identifyModels(profile);
    const activeCandidate = selectActiveModelCandidate(idResult, null);

    const linked = extractLinkedMichaelisMentenParameters(profile, activeCandidate);
    expect(linked.status).toBe('ready');
    expect(linked.params).not.toBeNull();
    expect(linked.params!.estimationMethod).toBe('linked-profile');
    expect(linked.params!.vmaxBase).toBeCloseTo(80, 1);
    expect(linked.params!.kmBase).toBeCloseTo(4.0, 1);
    expect(linked.params!.vdBase!).toBeCloseTo(40, 1);
  });

  it('reports linear-profile status when attempting to link a linear Structural Model into MM mode', () => {
    const profile = loadPresetProfile('1comp-iv-bolus');
    const idResult = identifyModels(profile);
    const activeCandidate = selectActiveModelCandidate(idResult, null);

    const linked = extractLinkedMichaelisMentenParameters(profile, activeCandidate);
    expect(linked.status).toBe('linear-profile');
    expect(linked.params).toBeNull();
    expect(linked.message).toMatch(/linear/i);
  });
});

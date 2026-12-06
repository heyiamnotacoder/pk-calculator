import { describe, expect, it } from 'vitest';
import {
  CLINICAL_DOSING_DISCLAIMER,
  extractLinkedLinearParameters,
  formatSignedDoseDelta,
  identifyModels,
  loadPresetProfile,
  resolveStandaloneLinearParameters,
  selectActiveModelCandidate,
  solveLinearDoseAdjustment,
  solveTargetCssAvg,
  solveTargetPeakTrough,
  suggestPracticalDosingIntervalHours,
} from './index';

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
    expect(extracted.params!.clBase).toBeCloseTo(3.75, 2);
    expect(extracted.params!.vdBase).toBeCloseTo(25, 2);
    expect(extracted.params!.keBase).toBeCloseTo(0.15, 3);
    expect(extracted.params!.tHalfBase).toBeCloseTo(Math.LN2 / 0.15, 2);
  });

  it('extracts CL, Vd, and T_inf from a fitted IV Infusion profile', () => {
    const profile = loadPresetProfile('iv-infusion');
    const modeling = identifyModels(profile);
    const candidate = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('ready');
    expect(extracted.params!.route).toBe('iv-infusion');
    expect(extracted.params!.clBase).toBeCloseTo(6.0, 2);
    expect(extracted.params!.vdBase).toBeCloseTo(40.0, 2);
    expect(extracted.params!.infusionDurationBase).toBeCloseTo(2.0, 1);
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
    expect(extracted.params!.clBase).toBeCloseTo(2.72, 2);
    expect(extracted.params!.vdBase).toBeCloseTo(32.0, 2);
    expect(extracted.params!.kaBase).toBeCloseTo(1.5, 2);
    expect(extracted.params!.notes.some((w) => w.code === 'APPARENT_PARAMETERS')).toBe(true);
  });

  it('uses true CL, Vd, and F when post-plot bioavailability F is provided on an Extravascular profile', () => {
    const base = loadPresetProfile('1comp-oral');
    const profile = {
      ...base,
      dosingEvents: [{ ...base.dosingEvents[0]!, route: 'extravascular' as const, bioavailability: 0.8 }],
    };
    const modeling = identifyModels(profile);
    const candidate = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('ready');
    expect(extracted.params!.apparentParameters).toBe(false);
    expect(extracted.params!.bioavailability).toBeCloseTo(0.8, 6);
    expect(extracted.params!.clBase).toBeCloseTo(2.72 * 0.8, 2);
    expect(extracted.params!.vdBase).toBeCloseTo(32.0 * 0.8, 2);
  });

  it('flags 2-Compartment linked fits with a 1-compartment terminal approximation note', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const modeling = identifyModels(profile);
    const candidate = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, candidate);

    expect(extracted.status).toBe('ready');
    expect(extracted.params!.approximatedFromTwoComp).toBe(true);
    expect(extracted.params!.notes.some((w) => w.code === 'TWO_COMP_APPROXIMATION')).toBe(true);
    expect(extracted.params!.clBase).toBeCloseTo(4.55, 1);
    expect(extracted.params!.keBase).toBeCloseTo(0.12, 2);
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
    expect(res.params!.clBase).toBeCloseTo(3.75, 6);
    expect(res.params!.vdBase).toBeCloseTo(25, 6);
    expect(res.params!.keBase).toBeCloseTo(0.15, 6);
    expect(res.params!.tHalfBase).toBeCloseTo(Math.LN2 / 0.15, 6);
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
    expect(res.params!.clBase).toBeCloseTo(3.5, 6);
    expect(res.params!.tHalfBase).toBeCloseTo(Math.LN2 / 0.1, 6);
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
    expect(res.params!.keBase).toBeCloseTo(Math.LN2 / 8, 6);
    expect(res.params!.clBase).toBeCloseTo((Math.LN2 / 8) * 35, 6);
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
    expect(res.params!.keBase).toBeCloseTo(Math.LN2 / 3, 6);
    expect(res.params!.vdBase).toBeCloseTo(4.2 / (Math.LN2 / 3), 6);
  });

  it('normalizes non-hour time units (min) and weight-based dose units (mg/kg) accurately', () => {
    const res = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'min', concentration: 'mg/L', dose: 'mg/kg' },
      bodyWeightKg: 70,
      clDisplay: 0.1, // 0.1 L/min = 6 L/h
      vdDisplay: 30, // 30 L
    });

    expect(res.valid).toBe(true);
    expect(res.params!.clBase).toBeCloseTo(6.0, 6);
    expect(res.params!.keBase).toBeCloseTo(0.2, 6); // 6 / 30 = 0.2 h^-1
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

  it('rejects bioavailability outside (0, 1] for extravascular route', () => {
    const res = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3,
      vdDisplay: 35,
      bioavailability: 1.25,
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => /bioavailability/i.test(e))).toBe(true);
  });
});

describe('solveTargetCssAvg', () => {
  it('solves classic oral theophylline intermittent maintenance and loading dose', () => {
    // Classic textbook: CL = 2.8 L/h, Vd = 35 L, F = 0.8, target Css,avg = 12 mg/L, tau = 12 h
    // MD = (2.8 * 12 * 12) / 0.8 = 504 mg; LD = (35 * 12) / 0.8 = 525 mg
    // ke = 2.8 / 35 = 0.08 h^-1, t1/2 = 8.6643 h, time to SS = 34.66 - 43.32 h
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 2.8,
      vdDisplay: 35,
      bioavailability: 0.8,
    });

    const sol = solveTargetCssAvg(resolved.params!, {
      targetCssDisplay: 12,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: true,
    });

    expect(sol.status).toBe('ok');
    expect(sol.maintenanceDose!.display).toBeCloseTo(504, 4);
    expect(sol.loadingDose!.display).toBeCloseTo(525, 4);
    expect(sol.dailyDose!.display).toBeCloseTo(1008, 4);
    expect(sol.timeToSteadyStateMin!.display).toBeCloseTo(4 * (Math.LN2 / 0.08), 3);
    expect(sol.timeToSteadyStateMax!.display).toBeCloseTo(5 * (Math.LN2 / 0.08), 3);
    expect(sol.disclaimer).toBe(CLINICAL_DOSING_DISCLAIMER);
    expect(sol.assumptions.length).toBeGreaterThan(0);
  });

  it('solves continuous IV infusion rate R0 and IV bolus loading dose LD', () => {
    // Textbook continuous infusion: CL = 3.0 L/h, Vd = 35 L, target Css = 15 mg/L
    // R0 = 45 mg/h (1080 mg/day), LD = 525 mg
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-infusion',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3.0,
      vdDisplay: 35,
    });

    const sol = solveTargetCssAvg(resolved.params!, {
      targetCssDisplay: 15,
      regimenStyle: 'continuous-infusion',
      includeLoadingDose: true,
    });

    expect(sol.status).toBe('ok');
    expect(sol.infusionRate!.display).toBeCloseTo(45, 4);
    expect(sol.infusionRate!.unit).toBe('mg/h');
    expect(sol.dailyDose!.display).toBeCloseTo(1080, 4);
    expect(sol.loadingDose!.display).toBeCloseTo(525, 4);
    expect(sol.maintenanceDose).toBeNull();
    expect(sol.predictedSteadyStatePeak!.display).toBeCloseTo(15, 4);
    expect(sol.predictedSteadyStateTrough!.display).toBeCloseTo(15, 4);
  });

  it('computes identical oral maintenance dose whether linked from apparent CL/F or true CL with F', () => {
    const apparentProfile = loadPresetProfile('1comp-oral');
    const trueProfile = {
      ...apparentProfile,
      dosingEvents: [
        { ...apparentProfile.dosingEvents[0]!, route: 'extravascular' as const, bioavailability: 0.75 },
      ],
    };

    const apparentExtracted = extractLinkedLinearParameters(
      apparentProfile,
      selectActiveModelCandidate(identifyModels(apparentProfile), null),
    );
    const trueExtracted = extractLinkedLinearParameters(
      trueProfile,
      selectActiveModelCandidate(identifyModels(trueProfile), null),
    );

    const solApparent = solveTargetCssAvg(apparentExtracted.params!, {
      targetCssDisplay: 10,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: true,
    });
    const solTrue = solveTargetCssAvg(trueExtracted.params!, {
      targetCssDisplay: 10,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: true,
    });

    expect(solApparent.status).toBe('ok');
    expect(solTrue.status).toBe('ok');
    expect(solApparent.maintenanceDose!.display).toBeCloseTo(solTrue.maintenanceDose!.display, 2);
    expect(solApparent.loadingDose!.display).toBeCloseTo(solTrue.loadingDose!.display, 2);
  });

  it('rejects intermittent IV infusion when infusion duration >= dosing interval', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-infusion',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 6,
      vdDisplay: 40,
      infusionDurationDisplay: 8,
    });

    const sol = solveTargetCssAvg(resolved.params!, {
      targetCssDisplay: 10,
      regimenStyle: 'intermittent',
      intervalDisplay: 6,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('invalid');
    expect(sol.errors.some((e) => /infusion duration/i.test(e))).toBe(true);
  });
});

describe('suggestPracticalDosingIntervalHours', () => {
  it('picks the largest standard clinical dosing interval <= tauMax', () => {
    expect(suggestPracticalDosingIntervalHours(9.4, 0.5)).toBe(8);
    expect(suggestPracticalDosingIntervalHours(8.0, 0)).toBe(8);
    expect(suggestPracticalDosingIntervalHours(15.2, 0)).toBe(12);
    expect(suggestPracticalDosingIntervalHours(26.0, 0)).toBe(24);
  });

  it('returns null when tauMax is shorter than every standard clinical interval', () => {
    expect(suggestPracticalDosingIntervalHours(0.4, 0)).toBeNull();
  });
});

describe('solveTargetPeakTrough', () => {
  it('solves exact IV bolus peak/trough textbook problem (Vd=35 L, t1/2=8 h, peak=20, trough=10)', () => {
    // tauMax = ln(20/10) / (ln2 / 8) = 8 h -> suggested = 8 h
    // MD = 35 * (20 - 10) = 350 mg q8h, LD = 35 * 20 = 700 mg
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'thalf-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      tHalfDisplay: 8,
      vdDisplay: 35,
    });

    const sol = solveTargetPeakTrough(resolved.params!, {
      targetPeakDisplay: 20,
      targetTroughDisplay: 10,
      includeLoadingDose: true,
    });

    expect(sol.status).toBe('ok');
    expect(sol.tauMax!.display).toBeCloseTo(8.0, 4);
    expect(sol.suggestedInterval!.display).toBe(8);
    expect(sol.selectedInterval!.display).toBe(8);
    expect(sol.maintenanceDose!.display).toBeCloseTo(350, 3);
    expect(sol.maintenanceDoseMin!.display).toBeCloseTo(350, 3);
    expect(sol.maintenanceDoseMax!.display).toBeCloseTo(350, 3);
    expect(sol.loadingDose!.display).toBeCloseTo(700, 3);
    expect(sol.predictedSteadyStatePeak!.display).toBeCloseTo(20, 3);
    expect(sol.predictedSteadyStateTrough!.display).toBeCloseTo(10, 3);
  });

  it('solves Sawchuk-Zaske aminoglycoside intermittent IV infusion peak/trough problem', () => {
    // Classic aminoglycoside: CL = 4.2 L/h, Vd = 18 L (ke = 0.23333 h^-1), T_inf = 0.5 h
    // Target peak = 8 mg/L, trough = 1 mg/L
    // tauMax = ln(8)/0.23333 + 0.5 = 9.4117 h -> suggested practical interval = 8 h
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-infusion',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 4.2,
      vdDisplay: 18,
      infusionDurationDisplay: 0.5,
    });

    const sol = solveTargetPeakTrough(resolved.params!, {
      targetPeakDisplay: 8,
      targetTroughDisplay: 1,
      includeLoadingDose: true,
    });

    const ke = 4.2 / 18;
    const expectedTauMax = Math.log(8 / 1) / ke + 0.5;
    const expectedMd =
      (4.2 * 0.5 * 8 * (1 - Math.exp(-ke * 8))) / (1 - Math.exp(-ke * 0.5));
    const expectedLd = expectedMd / (1 - Math.exp(-ke * 8));

    expect(sol.status).toBe('ok');
    expect(sol.tauMax!.display).toBeCloseTo(expectedTauMax, 4);
    expect(sol.suggestedInterval!.display).toBe(8);
    expect(sol.maintenanceDose!.display).toBeCloseTo(expectedMd, 3);
    expect(sol.loadingDose!.display).toBeCloseTo(expectedLd, 3);
    expect(sol.predictedSteadyStatePeak!.display).toBeCloseTo(8.0, 4);
    expect(sol.predictedSteadyStateTrough!.display).toBeGreaterThanOrEqual(1.0);
    expect(sol.predictedSteadyStateTrough!.display).toBeCloseTo(
      8 * Math.exp(-ke * (8 - 0.5)),
      4,
    );
  });

  it('flags infeasible window when target peak <= target trough', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3,
      vdDisplay: 30,
    });

    const sol = solveTargetPeakTrough(resolved.params!, {
      targetPeakDisplay: 10,
      targetTroughDisplay: 12,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('infeasible');
    expect(sol.warnings.some((w) => w.code === 'INFEASIBLE_WINDOW')).toBe(true);
  });

  it('flags infeasible window cleanly when custom interval tau exceeds tauMax', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'thalf-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      tHalfDisplay: 8,
      vdDisplay: 35,
    });

    const sol = solveTargetPeakTrough(resolved.params!, {
      targetPeakDisplay: 20,
      targetTroughDisplay: 10,
      intervalDisplay: 12, // tauMax is 8 h
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('infeasible');
    expect(sol.tauMax!.display).toBeCloseTo(8, 3);
    expect(sol.suggestedInterval!.display).toBe(8);
    expect(sol.warnings.some((w) => w.code === 'INFEASIBLE_WINDOW')).toBe(true);
  });

  it('flags impractical intermittent interval when tauMax is shorter than q1h', () => {
    // Very short half-life (t1/2 = 0.5 h) with narrow window (20 to 15) -> tauMax = 0.2075 h
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'thalf-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      tHalfDisplay: 0.5,
      vdDisplay: 20,
    });

    const sol = solveTargetPeakTrough(resolved.params!, {
      targetPeakDisplay: 20,
      targetTroughDisplay: 15,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('infeasible');
    expect(sol.suggestedInterval).toBeNull();
    expect(sol.warnings.some((w) => w.code === 'IMPRACTICAL_INTERVAL')).toBe(true);
  });
});

describe('solveLinearDoseAdjustment', () => {
  it('computes new intermittent dose and exact positive signed delta (+150 mg q12h)', () => {
    // D1 = 300 mg q12h, C_obs = 10 mg/L, C_target = 15 mg/L -> D_new = 450 mg q12h, delta = +150 mg q12h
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
    // D1 = 500 mg q12h, C_obs = 20 mg/L, C_target = 12 mg/L -> D_new = 300 mg q12h, delta = -200 mg q12h
    // Implied CL = 500 / (20 * 12) = 2.0833 L/h; Vd = 35 L -> ke = 2.0833 / 35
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

    // deltaLD = 35 * (15 - 10) / 0.8 = 218.75 mg
    expect(sol.status).toBe('ok');
    expect(sol.catchUpLoadingBoost!.display).toBeCloseTo(218.75, 4);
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
    // 300 mg q12h (25 mg/h) -> C_obs = 10 -> C_target = 15 requires 37.5 mg/h -> 300 mg q8h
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

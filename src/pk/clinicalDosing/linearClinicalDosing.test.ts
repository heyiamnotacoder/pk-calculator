import { describe, expect, it } from 'vitest';
import {
  CLINICAL_DOSING_DISCLAIMER,
  extractLinkedLinearParameters,
  identifyModels,
  loadPresetProfile,
  resolveStandaloneLinearParameters,
  selectActiveModelCandidate,
  solveTargetCssAvg,
  solveTargetPeakTrough,
  suggestPracticalDosingIntervalHours,
} from '../index';

describe('solveTargetCssAvg', () => {
  it('solves classic oral theophylline intermittent maintenance and accumulation-based loading dose', () => {
    // Classic textbook: CL = 2.8 L/h, Vd = 35 L, F = 0.8, target Css,avg = 12 mg/L, tau = 12 h
    // MD = (2.8 * 12 * 12) / 0.8 = 504 mg; ke = 0.08 h^-1; R_acc = 1 / (1 - exp(-0.96))
    // LD = MD * R_acc = 816.71 mg (always > MD, achieving steady state on dose 1)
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

    const expectedLd = 504 / (1 - Math.exp(-0.08 * 12));

    expect(sol.status).toBe('ok');
    expect(sol.maintenanceDose!.display).toBeCloseTo(504, 4);
    expect(sol.loadingDose!.display).toBeCloseTo(expectedLd, 3);
    expect(sol.loadingDose!.display).toBeGreaterThan(sol.maintenanceDose!.display);
    expect(sol.dailyDose!.display).toBeCloseTo(1008, 4);
    expect(sol.timeToSteadyStateMin!.display).toBeCloseTo(4 * (Math.LN2 / 0.08), 3);
    expect(sol.timeToSteadyStateMax!.display).toBeCloseTo(5 * (Math.LN2 / 0.08), 3);
    expect(sol.disclaimer).toBe(CLINICAL_DOSING_DISCLAIMER);
    expect(sol.assumptions.length).toBeGreaterThan(0);
  });

  it('keeps intermittent loading dose strictly above maintenance dose even when ke * tau > 1', () => {
    // 1-Comp IV Bolus preset: CL = 3.75 L/h, Vd = 25 L, ke = 0.15 h^-1, tau = 12 h -> ke*tau = 1.8 > 1
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3.75,
      vdDisplay: 25,
    });

    const sol = solveTargetCssAvg(resolved.params!, {
      targetCssDisplay: 10,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: true,
    });

    const expectedMd = 450;
    const expectedLd = expectedMd / (1 - Math.exp(-0.15 * 12));

    expect(sol.status).toBe('ok');
    expect(sol.maintenanceDose!.display).toBeCloseTo(expectedMd, 4);
    expect(sol.loadingDose!.display).toBeCloseTo(expectedLd, 3);
    expect(sol.loadingDose!.display).toBeGreaterThan(expectedMd);
  });

  it('solves continuous IV infusion rate R0 and IV bolus loading dose LD = Vd * Css', () => {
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

  it('computes identical oral maintenance and loading doses whether linked from apparent CL/F or true CL with F', () => {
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
      intervalDisplay: 12,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('infeasible');
    expect(sol.tauMax!.display).toBeCloseTo(8, 3);
    expect(sol.suggestedInterval!.display).toBe(8);
    expect(sol.warnings.some((w) => w.code === 'INFEASIBLE_WINDOW')).toBe(true);
  });

  it('flags impractical intermittent interval when tauMax is shorter than q1h', () => {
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

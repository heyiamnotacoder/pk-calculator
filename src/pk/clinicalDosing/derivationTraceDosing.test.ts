import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid, findStep } from '../derivationTraceTestUtils';
import {
  estimateMichaelisMentenTwoPoint,
  formatDisplayNumber,
  resolveStandaloneLinearParameters,
  solveLinearDoseAdjustment,
  solveMichaelisMentenTargetDose,
  solveTargetCssAvg,
  solveTargetPeakTrough,
} from '../index';

describe('Clinical Dosing Derivation Traces — Linear & Michaelis–Menten (Seam 1)', () => {
  it('emits intermittent Target Css,avg Derivation Trace matching MD, LD, and F', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 4,
      vdDisplay: 40,
      bioavailability: 0.8,
    });
    const sol = solveTargetCssAvg(resolved.params!, {
      targetCssDisplay: 10,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: true,
    });

    expect(sol.derivationTrace.sections[0]?.stage).toBe('linear-dosing');
    const mdStep = findStep(sol.derivationTrace, 'dosing-css-maintenance');
    expect(mdStep.resultFormatted).toBe(formatDisplayNumber(sol.maintenanceDose!.display));
    expect(mdStep.substitutedLatex).toContain('0.8');

    const ldStep = findStep(sol.derivationTrace, 'dosing-css-loading');
    expect(ldStep.resultFormatted).toBe(formatDisplayNumber(sol.loadingDose!.display));
    assertAllLatexStrictlyValid(sol.derivationTrace);
  });

  it('includes explicit dimensional conversion factor in substituted equations when conc/dose units differ (ng/mL + mg/kg)', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'ng/mL', dose: 'mg/kg' },
      bodyWeightKg: 70,
      clDisplay: 5,
      vdDisplay: 40,
    });
    const sol = solveTargetCssAvg(resolved.params!, {
      targetCssDisplay: 10000,
      regimenStyle: 'continuous-infusion',
      includeLoadingDose: true,
    });

    const rateStep = findStep(sol.derivationTrace, 'dosing-css-infusion-rate');
    // scale = 1e-3 / 70 ≈ 1.4286e-5
    expect(rateStep.substitutedLatex).toContain('10^{-5}');
    expect(rateStep.resultFormatted).toBe(formatDisplayNumber(sol.infusionRate!.display));
    assertAllLatexStrictlyValid(sol.derivationTrace);
  });

  it('emits continuous IV infusion Target Css,avg Derivation Trace matching R0 and LD', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 5,
      vdDisplay: 35,
    });
    const sol = solveTargetCssAvg(resolved.params!, {
      targetCssDisplay: 12,
      regimenStyle: 'continuous-infusion',
      includeLoadingDose: true,
    });

    const rateStep = findStep(sol.derivationTrace, 'dosing-css-infusion-rate');
    expect(rateStep.resultFormatted).toBe(formatDisplayNumber(sol.infusionRate!.display));
    const ldStep = findStep(sol.derivationTrace, 'dosing-css-loading');
    expect(ldStep.resultFormatted).toBe(formatDisplayNumber(sol.loadingDose!.display));
    assertAllLatexStrictlyValid(sol.derivationTrace);
  });

  it('emits Sawchuk–Zaske Peak & Trough Window Derivation Trace incorporating T_inf', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-infusion',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 4.5,
      vdDisplay: 30,
      infusionDurationDisplay: 1,
    });
    const sol = solveTargetPeakTrough(resolved.params!, {
      targetPeakDisplay: 30,
      targetTroughDisplay: 10,
      intervalDisplay: null,
      infusionDurationDisplay: 1,
      includeLoadingDose: true,
    });

    const tauStep = findStep(sol.derivationTrace, 'dosing-pt-tau-max');
    expect(tauStep.symbolicLatex).toContain('T_{\\text{inf}}');
    expect(tauStep.resultFormatted).toBe(formatDisplayNumber(sol.tauMax!.display));

    const mdStep = findStep(sol.derivationTrace, 'dosing-pt-maintenance');
    expect(mdStep.resultFormatted).toBe(formatDisplayNumber(sol.maintenanceDose!.display));
    assertAllLatexStrictlyValid(sol.derivationTrace);
  });

  it('emits tau_max proof even when Peak & Trough custom interval is infeasible', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'ke-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      keDisplay: 0.2,
      vdDisplay: 25,
    });
    const sol = solveTargetPeakTrough(resolved.params!, {
      targetPeakDisplay: 20,
      targetTroughDisplay: 10,
      intervalDisplay: 24,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('infeasible');
    const tauStep = findStep(sol.derivationTrace, 'dosing-pt-tau-max');
    expect(tauStep.resultFormatted).toBe(formatDisplayNumber(sol.tauMax!.display));
    assertAllLatexStrictlyValid(sol.derivationTrace);
  });

  it('emits Linear Dose Adjustment Derivation Trace with catch-up loading boost when C_target > C_obs', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 5,
      vdDisplay: 40,
    });
    const upSol = solveLinearDoseAdjustment(resolved.params, {
      regimenStyle: 'intermittent',
      currentDoseOrRateDisplay: 300,
      currentIntervalDisplay: 12,
      observedCssDisplay: 10,
      targetCssDisplay: 15,
      includeLoadingBoost: true,
    });

    expect(findStep(upSol.derivationTrace, 'dosing-adj-proportional').resultFormatted).toBe(
      formatDisplayNumber(upSol.newDoseOrRate!.display),
    );
    expect(findStep(upSol.derivationTrace, 'dosing-adj-transition').resultFormatted).toBe(
      formatDisplayNumber(upSol.catchUpLoadingBoost!.display),
    );
    assertAllLatexStrictlyValid(upSol.derivationTrace);
  });

  it('emits Linear Dose Adjustment Derivation Trace with washout hold time when C_target < C_obs', () => {
    const resolved = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 5,
      vdDisplay: 40,
    });
    const downSol = solveLinearDoseAdjustment(resolved.params, {
      regimenStyle: 'intermittent',
      currentDoseOrRateDisplay: 500,
      currentIntervalDisplay: 12,
      observedCssDisplay: 25,
      targetCssDisplay: 15,
      includeLoadingBoost: false,
    });

    expect(findStep(downSol.derivationTrace, 'dosing-adj-transition').resultFormatted).toBe(
      formatDisplayNumber(downSol.washoutHoldTime!.display),
    );
    assertAllLatexStrictlyValid(downSol.derivationTrace);
  });

  it('emits 2-Point Phenytoin Michaelis–Menten Derivation Trace covering Mullen Vmax/Km, R, S·F, sensitivity & substituted t90%', () => {
    const est = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 400,
      css2Display: 20,
      saltFactor: 0.92,
      bioavailability: 1,
      vdDisplay: 45,
    });
    const sol = solveMichaelisMentenTargetDose(est.params!, {
      targetCssDisplay: 15,
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      includeLoadingDose: true,
    });

    expect(sol.derivationTrace.sections[0]?.stage).toBe('mm-dosing');
    expect(findStep(sol.derivationTrace, 'mm-two-point-estimation').substitutedLatex).toContain(
      formatDisplayNumber(sol.km!.display),
    );
    expect(findStep(sol.derivationTrace, 'mm-required-rate').resultFormatted).toBe(
      formatDisplayNumber(sol.requiredDailyDose!.display),
    );
    expect(findStep(sol.derivationTrace, 'mm-practical-dose').resultFormatted).toBe(
      formatDisplayNumber(sol.practicalPredictedCss!.display),
    );
    expect(findStep(sol.derivationTrace, 'mm-sensitivity').substitutedLatex).toContain(
      sol.sensitivity!.localElasticity.toFixed(2),
    );
    const t90Step = findStep(sol.derivationTrace, 'mm-t90-loading');
    expect(t90Step.substitutedLatex).toContain('\\ln 10');
    expect(t90Step.resultFormatted).toBe(
      formatDisplayNumber(sol.timeTo90PercentSteadyState!.display),
    );
    assertAllLatexStrictlyValid(sol.derivationTrace);
  });

  it('produces strictly deterministic Clinical Dosing Derivation Traces', () => {
    const est = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 400,
      css2Display: 20,
      saltFactor: 0.92,
      bioavailability: 1,
      vdDisplay: 45,
    });
    const query = {
      targetCssDisplay: 15,
      regimenStyle: 'intermittent' as const,
      intervalDisplay: 24,
      includeLoadingDose: true,
    };
    const first = solveMichaelisMentenTargetDose(est.params!, query).derivationTrace;
    const second = solveMichaelisMentenTargetDose(est.params!, query).derivationTrace;
    expect(second).toEqual(first);
  });
});

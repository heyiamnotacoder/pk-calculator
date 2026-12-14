import { describe, expect, it } from 'vitest';
import {
  computeMmTimeTo90SteadyStateHours,
  estimateMichaelisMentenTwoPoint,
  resolveStandaloneManualMmParameters,
  solveMichaelisMentenTargetDose,
  type ProfileUnits,
} from '../index';

const STANDARD_UNITS: ProfileUnits = {
  time: 'h',
  concentration: 'mg/L',
  dose: 'mg',
};

describe('V1.8 Michaelis–Menten Target-to-Dose Solver (Seam 1)', () => {
  it('computes exact steady-state dosing rate, practical daily dose, and signed delta for classic 2-point Phenytoin free acid', () => {
    // 300 mg/day -> 10 mg/L, 400 mg/day -> 20 mg/L => Vmax = 600 mg/day (25 mg/h), Km = 10 mg/L
    // Target Css = 15 mg/L:
    //   R = 600 * 15 / (10 + 15) = 360 mg/day = 15 mg/h
    //   Signed delta from Pair 2 (400 mg/day): -40 mg/day (-10%)
    const est = estimateMichaelisMentenTwoPoint({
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

    const sol = solveMichaelisMentenTargetDose(est.params!, {
      targetCssDisplay: 15,
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('ok');
    expect(sol.requiredActiveRate!.display).toBeCloseTo(15, 6);
    expect(sol.requiredActiveDailyRate!.display).toBeCloseTo(360, 6);
    expect(sol.requiredDailyDose!.display).toBeCloseTo(360, 6);
    expect(sol.practicalDailyDose!.display).toBeCloseTo(360, 6);
    expect(sol.practicalPredictedCss!.display).toBeCloseTo(15, 6);
    expect(sol.signedDeltaDailyDose!.display).toBeCloseTo(-40, 6);
    expect(sol.formattedSignedDelta).toBe('-40 mg/day');
    expect(sol.dosePercentChange).toBeCloseTo(-10, 6);
  });

  it('scales prescribed daily dose accurately for sodium phenytoin salt factor (S = 0.92) and bioavailability (F)', () => {
    // Manual active-drug Vmax = 500 mg/day, Km = 4 mg/L, S = 0.92, F = 0.9
    // Target Css = 15 mg/L:
    //   Active R_daily = 500 * 15 / 19 = 394.736842 mg/day
    //   Prescribed daily dose = 394.736842 / (0.92 * 0.9) = 476.735317 mg/day
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 500,
      kmDisplay: 4,
      vdDisplay: 45.5,
      saltFactor: 0.92,
      bioavailability: 0.9,
    });

    const sol = solveMichaelisMentenTargetDose(manual.params!, {
      targetCssDisplay: 15,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      currentDailyDoseDisplay: 400,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('ok');
    expect(sol.requiredActiveDailyRate!.display).toBeCloseTo(500 * 15 / 19, 5);
    expect(sol.requiredDailyDose!.display).toBeCloseTo((500 * 15 / 19) / (0.92 * 0.9), 5);
    expect(sol.maintenanceDosePerInterval!.display).toBeCloseTo(
      ((500 * 15 / 19) / (0.92 * 0.9)) / 2,
      5,
    );
    expect(sol.signedDeltaDailyDose!.display).toBeCloseTo(
      (500 * 15 / 19) / (0.92 * 0.9) - 400,
      5,
    );
  });

  it('computes disproportionate-jump sensitivity metrics and plain-language percentage ratio statements', () => {
    // Vmax = 600 mg/day, Km = 10 mg/L, Pair 1 (300 -> 10), Pair 2 (300 -> 10 override), Target = 15:
    //   Saturation = 15 / 25 = 0.60 (60%), Local elasticity E = 1 + 15/10 = 2.5x
    //   +10% probe above target: R_probe = 396 mg/day => C_probe = 10 * 396 / (600 - 396) = 19.411765 mg/L (+29.41%)
    //   Actual step from 300 mg/day (10 mg/L) to 360 mg/day (15 mg/L): +20% dose -> +50% conc (2.5x)
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 600,
      kmDisplay: 10,
      vdDisplay: 45,
    });

    const sol = solveMichaelisMentenTargetDose(manual.params!, {
      targetCssDisplay: 15,
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      currentDailyDoseDisplay: 300,
      currentCssDisplay: 10,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('ok');
    const sens = sol.sensitivity!;
    expect(sens.saturationFraction).toBeCloseTo(0.6, 8);
    expect(sens.localElasticity).toBeCloseTo(2.5, 8);
    expect(sens.probeExceedsVmax).toBe(false);
    expect(sens.probeConcIncreasePercent!).toBeCloseTo((19.4117647 / 15 - 1) * 100, 4);
    expect(sens.probeSummary).toMatch(/10%.*29\.4%/i);
    expect(sens.actualDoseChangePercent).toBeCloseTo(20, 6);
    expect(sens.actualConcChangePercent).toBeCloseTo(50, 6);
    expect(sens.actualSensitivityRatio).toBeCloseTo(2.5, 6);
    expect(sens.actualSummary).toMatch(/20%.*50%/i);
  });

  it('triggers APPROACHING_SATURATION warning when target dosing rate reaches 70%–84% of Vmax', () => {
    // Vmax = 500 mg/day, Km = 4 mg/L, Target Css = 12 mg/L => f_sat = 12/16 = 0.75 (75% of Vmax)
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 500,
      kmDisplay: 4,
      vdDisplay: 45,
    });

    const sol = solveMichaelisMentenTargetDose(manual.params!, {
      targetCssDisplay: 12,
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('ok');
    expect(sol.warnings.some((w) => w.code === 'APPROACHING_SATURATION' && w.severity === 'warning')).toBe(
      true,
    );
    expect(sol.warnings.some((w) => w.code === 'EXTREME_SATURATION')).toBe(false);
  });

  it('triggers EXTREME_SATURATION toxicity error alert when target approaches Vmax and a +10% dose increase exceeds Vmax', () => {
    // Vmax = 500 mg/day, Km = 4 mg/L, Target Css = 40 mg/L => f_sat = 40/44 = 90.91% of Vmax
    // +10% probe = 1.1 * 454.55 = 500 mg/day >= Vmax => unbounded accumulation!
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 500,
      kmDisplay: 4,
      vdDisplay: 45,
    });

    const sol = solveMichaelisMentenTargetDose(manual.params!, {
      targetCssDisplay: 40,
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('ok');
    expect(sol.sensitivity!.probeExceedsVmax).toBe(true);
    expect(sol.sensitivity!.probeConcIncreasePercent).toBeNull();
    expect(sol.sensitivity!.probeSummary).toMatch(/exceeds vmax/i);
    expect(sol.warnings.some((w) => w.code === 'EXTREME_SATURATION' && w.severity === 'error')).toBe(
      true,
    );
  });

  it('matches the published Bauer/Winter analytical t90% formula from C0 = 0 under nonlinear kinetics', () => {
    // Vmax = 500 mg/day = 500/24 mg/h, Km = 4 mg/L, Vd = 45.5 L, C_target = 16 mg/L (R = 400 mg/day)
    // Published formula: t90 (days) = Km * Vd / (Vmax - R)^2 * (ln(10) * Vmax - 0.9 * R)
    //   = 4 * 45.5 / (100)^2 * (2.302585093 * 500 - 0.9 * 400)
    //   = 0.0182 * 791.2925465 = 14.401524 days = 345.63658 hours
    const expectedDays = ((4 * 45.5) / (100 * 100)) * (Math.LN10 * 500 - 0.9 * 400);
    const t90Hours = computeMmTimeTo90SteadyStateHours({
      vmaxBase: 500 / 24,
      kmBase: 4,
      vdBase: 45.5,
      targetCssBase: 16,
      initialCssBase: 0,
    });

    expect(t90Hours / 24).toBeCloseTo(expectedDays, 8);
    expect(t90Hours).toBeCloseTo(expectedDays * 24, 6);
  });

  it('converges to exact linear t90% = ln(10)/ke when C_target << Km', () => {
    // Linear limit: Vmax = 1000 mg/h, Km = 1000 mg/L => CL = 1 L/h, Vd = 20 L => ke = 0.05 h^-1
    // Linear t90 = ln(10) / 0.05 = 46.051702 h
    const t90Hours = computeMmTimeTo90SteadyStateHours({
      vmaxBase: 1000,
      kmBase: 1000,
      vdBase: 20,
      targetCssBase: 0.001,
      initialCssBase: 0,
    });

    expect(t90Hours).toBeCloseTo(Math.LN10 / 0.05, 3);
  });

  it('computes exact nonlinear t90% for downward dose reduction (washout from high saturated Css)', () => {
    // Stepping down from C0 = 25 mg/L to C_target = 15 mg/L takes longer than stepping up from 5 to 15
    // because elimination is capped at Vmax while concentration is elevated.
    const stepUpHours = computeMmTimeTo90SteadyStateHours({
      vmaxBase: 500 / 24,
      kmBase: 4,
      vdBase: 45,
      targetCssBase: 15,
      initialCssBase: 5,
    });
    const stepDownHours = computeMmTimeTo90SteadyStateHours({
      vmaxBase: 500 / 24,
      kmBase: 4,
      vdBase: 45,
      targetCssBase: 15,
      initialCssBase: 25,
    });

    expect(stepUpHours).toBeGreaterThan(0);
    expect(stepDownHours).toBeGreaterThan(stepUpHours);
  });

  it('solves target dose cleanly without Vd while emitting MISSING_VD_FOR_SIMULATION info note', () => {
    const est = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 400,
      css2Display: 20,
    });

    const sol = solveMichaelisMentenTargetDose(est.params!, {
      targetCssDisplay: 15,
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('ok');
    expect(sol.requiredDailyDose!.display).toBeCloseTo(360, 6);
    expect(sol.timeTo90PercentSteadyState).toBeNull();
    expect(sol.loadingDose).toBeNull();
    expect(sol.warnings.some((w) => w.code === 'MISSING_VD_FOR_SIMULATION')).toBe(true);
  });

  it('validates custom therapeutic target band bounds cleanly', () => {
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 500,
      kmDisplay: 4,
      vdDisplay: 45,
    });

    const invalidBand = solveMichaelisMentenTargetDose(manual.params!, {
      targetCssDisplay: 15,
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      targetBandLowDisplay: 20,
      targetBandHighDisplay: 10,
      includeLoadingDose: false,
    });

    expect(invalidBand.status).toBe('invalid');
    expect(invalidBand.errors.some((e) => /band/i.test(e))).toBe(true);
  });

  it('reports independent dose and concentration directions when an off-curve current pair moves in opposite directions', () => {
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 600,
      kmDisplay: 10,
      vdDisplay: 45,
    });

    const sol = solveMichaelisMentenTargetDose(manual.params!, {
      targetCssDisplay: 15, // requires 360 mg/day (-10% from 400)
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      currentDailyDoseDisplay: 400,
      currentCssDisplay: 12, // +25% concentration increase from 12 to 15
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('ok');
    expect(sol.sensitivity!.actualSummary).toMatch(/10% dose decrease.*25% concentration increase/i);
  });

  it('does not mix Pair 2 dose with a manually overridden currentCssDisplay in 2-point mode', () => {
    const est = estimateMichaelisMentenTwoPoint({
      route: 'extravascular',
      units: STANDARD_UNITS,
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 400,
      css2Display: 20,
      vdDisplay: 45,
    });

    const sol = solveMichaelisMentenTargetDose(est.params!, {
      targetCssDisplay: 15,
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      currentCssDisplay: 12,
      includeLoadingDose: false,
    });

    expect(sol.status).toBe('ok');
    expect(sol.currentCss!.display).toBeCloseTo(12, 6);
    expect(sol.currentDailyDose).toBeNull();
    expect(sol.signedDeltaDailyDose).toBeNull();
  });
});

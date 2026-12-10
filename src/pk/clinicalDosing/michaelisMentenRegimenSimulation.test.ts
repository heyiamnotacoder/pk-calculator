import { describe, expect, it } from 'vitest';
import {
  computeMmTimeTo90SteadyStateHours,
  resolveStandaloneManualMmParameters,
  simulateMichaelisMentenRegimen,
  type ProfileUnits,
} from '../index';

const STANDARD_UNITS: ProfileUnits = {
  time: 'h',
  concentration: 'mg/L',
  dose: 'mg',
};

describe('V1.8 Michaelis–Menten Multi-Dose RK4 Regimen Simulation (Seam 1)', () => {
  it('converges continuous IV infusion to exact Css and hits 90% of Css at analytical t90%', () => {
    // Vmax = 500 mg/day = 500/24 mg/h, Km = 4 mg/L, Vd = 45.5 L
    // Target Css = 16 mg/L => R = 400 mg/day = 400/24 mg/h
    const manual = resolveStandaloneManualMmParameters({
      route: 'iv-bolus',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 500,
      kmDisplay: 4,
      vdDisplay: 45.5,
    });
    const params = manual.params!;
    const t90Hours = computeMmTimeTo90SteadyStateHours({
      vmaxBase: params.vmaxBase,
      kmBase: params.kmBase,
      vdBase: params.vdBase!,
      targetCssBase: 16,
      initialCssBase: 0,
    });

    const sim = simulateMichaelisMentenRegimen({
      params,
      regimenStyle: 'continuous-infusion',
      maintenanceDoseOrRateBase: 400 / 24,
      useLoadingDose: false,
      timeTo90SteadyStateHours: t90Hours,
      targetOverlay: { kind: 'single-target', targetDisplay: 16, bandLowDisplay: 12.8, bandHighDisplay: 19.2 },
    });

    expect(sim.points.length).toBeGreaterThan(50);
    // Find the exact t90 timestamp included in the continuous grid
    const atT90 = sim.points.find((pt) => Math.abs(pt.timeHours - t90Hours) < 1e-6);
    expect(atT90).toBeDefined();
    expect(atT90!.concentrationDisplay).toBeCloseTo(0.9 * 16, 3);

    // Final point approaches 16 mg/L closely
    const lastPt = sim.points[sim.points.length - 1]!;
    expect(lastPt.concentrationDisplay).toBeGreaterThan(15.2);
    expect(lastPt.concentrationDisplay).toBeLessThanOrEqual(16.001);
    expect(sim.steadyStateAvgDisplay).toBeCloseTo(16, 4);
  });

  it('simulates multi-dose intermittent Phenytoin accumulation via RK4 converging around Target Css', () => {
    // Vmax = 600 mg/day (25 mg/h), Km = 10 mg/L, Vd = 45 L, S = 1, F = 1
    // Target Css = 15 mg/L => 360 mg q24h
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 600,
      kmDisplay: 10,
      vdDisplay: 45,
    });
    const params = manual.params!;
    const t90Hours = computeMmTimeTo90SteadyStateHours({
      vmaxBase: params.vmaxBase,
      kmBase: params.kmBase,
      vdBase: params.vdBase!,
      targetCssBase: 15,
      initialCssBase: 0,
    });

    const sim = simulateMichaelisMentenRegimen({
      params,
      regimenStyle: 'intermittent',
      maintenanceDoseOrRateBase: 360,
      intervalHours: 24,
      useLoadingDose: false,
      timeTo90SteadyStateHours: t90Hours,
      doseCount: 16,
      targetOverlay: { kind: 'single-target', targetDisplay: 15, bandLowDisplay: 10, bandHighDisplay: 20 },
    });

    expect(sim.doseCount).toBe(16);
    expect(sim.doseTimesDisplay).toHaveLength(16);
    expect(sim.steadyStatePeakDisplay).toBeGreaterThan(15);
    expect(sim.steadyStateTroughDisplay).toBeLessThan(15);
    // Steady-state time-averaged concentration is very close to 15 mg/L (slightly above due to Jensen's inequality)
    expect(sim.steadyStateAvgDisplay).toBeGreaterThan(14.8);
    expect(sim.steadyStateAvgDisplay).toBeLessThan(16.0);
    // Accumulation occurs across doses: steady-state peak > dose-1 peak (360/45 = 8 mg/L)
    expect(sim.firstDosePeakDisplay).toBeCloseTo(8, 4);
    expect(sim.steadyStatePeakDisplay).toBeGreaterThan(sim.firstDosePeakDisplay + 6);
  });

  it('simulates intermittent extravascular two-ODE (ka + MM) multi-dose absorption and elimination', () => {
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 600,
      kmDisplay: 10,
      vdDisplay: 45,
      kaDisplay: 0.6,
    });
    const params = manual.params!;

    const sim = simulateMichaelisMentenRegimen({
      params,
      regimenStyle: 'intermittent',
      maintenanceDoseOrRateBase: 180, // 360 mg/day given q12h
      intervalHours: 12,
      useLoadingDose: false,
      doseCount: 32, // 16 days (~1.94 * t90) for full nonlinear steady-state convergence
      targetOverlay: { kind: 'single-target', targetDisplay: 15 },
    });

    // Starts smoothly at C(0) = 0 with oral absorption lag
    expect(sim.points[0]!.concentrationDisplay).toBe(0);
    expect(sim.firstDosePeakDisplay).toBeGreaterThan(2);
    expect(sim.firstDosePeakDisplay).toBeLessThan(180 / 45);
    expect(sim.steadyStateAvgDisplay).toBeGreaterThan(14.5);
    expect(sim.steadyStateAvgDisplay).toBeLessThan(16.0);
  });

  it('simulates intermittent IV infusion multi-dose MM accumulation split cleanly at T_inf', () => {
    const manual = resolveStandaloneManualMmParameters({
      route: 'iv-infusion',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 600,
      kmDisplay: 10,
      vdDisplay: 45,
      infusionDurationDisplay: 2,
    });
    const params = manual.params!;

    const sim = simulateMichaelisMentenRegimen({
      params,
      regimenStyle: 'intermittent',
      maintenanceDoseOrRateBase: 180,
      intervalHours: 12,
      infusionDurationHours: 2,
      useLoadingDose: false,
      doseCount: 32, // 16 days (~1.94 * t90) for full nonlinear steady-state convergence
      targetOverlay: { kind: 'single-target', targetDisplay: 15 },
    });

    expect(sim.points[0]!.concentrationDisplay).toBe(0);
    // Dose 1 peak occurs at T_inf = 2 h
    const atTinf = sim.points.find((pt) => Math.abs(pt.timeHours - 2) < 1e-6);
    expect(atTinf).toBeDefined();
    expect(atTinf!.concentrationDisplay).toBeCloseTo(sim.firstDosePeakDisplay, 4);
    expect(sim.steadyStateAvgDisplay).toBeGreaterThan(14.5);
    expect(sim.steadyStateAvgDisplay).toBeLessThan(16.0);
  });

  it('simulates nonlinear washout transition when stepping down from high initial observed Css', () => {
    const manual = resolveStandaloneManualMmParameters({
      route: 'iv-bolus',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 600,
      kmDisplay: 10,
      vdDisplay: 45,
    });

    const sim = simulateMichaelisMentenRegimen({
      params: manual.params!,
      regimenStyle: 'continuous-infusion',
      maintenanceDoseOrRateBase: 360 / 24,
      useLoadingDose: false,
      initialConcentrationBase: 25,
      targetOverlay: { kind: 'single-target', targetDisplay: 15, observedDisplay: 25 },
    });

    expect(sim.points[0]!.concentrationDisplay).toBeCloseTo(25, 6);
    const lastPt = sim.points[sim.points.length - 1]!;
    expect(lastPt.concentrationDisplay).toBeLessThan(16.5);
    expect(lastPt.concentrationDisplay).toBeGreaterThan(14.99);
  });

  it('applies optional loading dose at t = 0 to jump immediately to target concentration', () => {
    // Vd = 45 L, Target Css = 15 mg/L, S = 0.92 => LD = 45 * 15 / 0.92 = 733.69565 mg
    const manual = resolveStandaloneManualMmParameters({
      route: 'iv-bolus',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 600,
      kmDisplay: 10,
      vdDisplay: 45,
      saltFactor: 0.92,
    });

    const sim = simulateMichaelisMentenRegimen({
      params: manual.params!,
      regimenStyle: 'continuous-infusion',
      maintenanceDoseOrRateBase: 360 / 24 / 0.92,
      loadingDoseBase: (45 * 15) / 0.92,
      useLoadingDose: true,
      targetOverlay: { kind: 'single-target', targetDisplay: 15 },
    });

    expect(sim.usedLoadingDose).toBe(true);
    // Starts right at 15 mg/L and stays flat at 15 mg/L!
    expect(sim.points[0]!.concentrationDisplay).toBeCloseTo(15, 5);
    expect(sim.points[sim.points.length - 1]!.concentrationDisplay).toBeCloseTo(15, 4);
  });

  it('produces bit-identical results across repeated RK4 multi-dose runs', () => {
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 500,
      kmDisplay: 4,
      vdDisplay: 45,
      saltFactor: 0.92,
    });
    const input = {
      params: manual.params!,
      regimenStyle: 'intermittent' as const,
      maintenanceDoseOrRateBase: 400,
      intervalHours: 24,
      useLoadingDose: false,
      doseCount: 14,
      targetOverlay: { kind: 'single-target' as const, targetDisplay: 15 },
    };

    const run1 = simulateMichaelisMentenRegimen(input);
    const run2 = simulateMichaelisMentenRegimen(input);
    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
  });

  it('auto-extends intermittent horizon past t90% for high-saturation q12h phenytoin regimens', () => {
    // Vmax = 500 mg/day, Km = 4 mg/L, Vd = 45.5 L, Target Css = 18 mg/L (R = 409.09 mg/day, t90 ≈ 17.2 days)
    const manual = resolveStandaloneManualMmParameters({
      route: 'extravascular',
      units: STANDARD_UNITS,
      vmaxPeriod: 'day',
      vmaxDisplay: 500,
      kmDisplay: 4,
      vdDisplay: 45.5,
    });
    const params = manual.params!;
    const t90Hours = computeMmTimeTo90SteadyStateHours({
      vmaxBase: params.vmaxBase,
      kmBase: params.kmBase,
      vdBase: params.vdBase!,
      targetCssBase: 18,
      initialCssBase: 0,
    });

    const sim = simulateMichaelisMentenRegimen({
      params,
      regimenStyle: 'intermittent',
      maintenanceDoseOrRateBase: (500 * 18) / (4 + 18) / 2,
      intervalHours: 12,
      useLoadingDose: false,
      timeTo90SteadyStateHours: t90Hours,
      targetOverlay: { kind: 'single-target', targetDisplay: 18 },
    });

    expect(sim.horizonDisplay).toBeGreaterThan(t90Hours);
    expect(sim.steadyStateAvgDisplay).toBeGreaterThan(17.2);
  });
});

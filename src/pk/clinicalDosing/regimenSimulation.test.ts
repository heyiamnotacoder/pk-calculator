import { describe, expect, it } from 'vitest';
import {
  resolveStandaloneLinearParameters,
  simulateLinearRegimen,
  getTerminalApproximationPk,
} from '../index';

describe('simulateLinearRegimen', () => {
  it('holds constant Css identically for continuous IV infusion with bolus loading dose LD = Vd * Css', () => {
    const params = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-infusion',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 3.0,
      vdDisplay: 35,
    }).params!;

    // Target Css = 15 mg/L -> R0 = 45 mg/h, LD = 525 mg
    const sim = simulateLinearRegimen({
      params,
      regimenStyle: 'continuous-infusion',
      maintenanceDoseOrRateBase: 45,
      loadingDoseBase: 525,
      useLoadingDose: true,
      targetOverlay: { kind: 'single-target', targetDisplay: 15 },
    });

    expect(sim.usedLoadingDose).toBe(true);
    expect(sim.points.length).toBeGreaterThan(20);
    for (const pt of sim.points) {
      expect(pt.concentrationDisplay).toBeCloseTo(15, 6);
    }
  });

  it('reaches 93.75% of Css at 4*t1/2 and 96.875% at 5*t1/2 for continuous IV infusion without LD', () => {
    const params = resolveStandaloneLinearParameters({
      paramMode: 'thalf-vd',
      route: 'iv-infusion',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      tHalfDisplay: 6,
      vdDisplay: 30,
    }).params!;

    const targetCss = 10;
    const r0 = getTerminalApproximationPk(params).clBase * targetCss;

    const sim = simulateLinearRegimen({
      params,
      regimenStyle: 'continuous-infusion',
      maintenanceDoseOrRateBase: r0,
      loadingDoseBase: getTerminalApproximationPk(params).vdBase * targetCss,
      useLoadingDose: false,
      targetOverlay: { kind: 'single-target', targetDisplay: targetCss },
    });

    const at4HalfLives = sim.points.find((p) => Math.abs(p.timeHours - 24) < 1e-6);
    const at5HalfLives = sim.points.find((p) => Math.abs(p.timeHours - 30) < 1e-6);

    expect(at4HalfLives).toBeDefined();
    expect(at5HalfLives).toBeDefined();
    expect(at4HalfLives!.concentrationDisplay).toBeCloseTo(targetCss * 0.9375, 4);
    expect(at5HalfLives!.concentrationDisplay).toBeCloseTo(targetCss * 0.96875, 4);
  });

  it('reaches exact steady-state peak and trough on dose 1 for intermittent IV bolus with LD = Vd * Cpeak', () => {
    // Vd = 35 L, t1/2 = 8 h, tau = 8 h, MD = 350 mg, LD = 700 mg -> Cpeak = 20, Ctrough = 10 on every dose
    const params = resolveStandaloneLinearParameters({
      paramMode: 'thalf-vd',
      route: 'iv-bolus',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      tHalfDisplay: 8,
      vdDisplay: 35,
    }).params!;

    const sim = simulateLinearRegimen({
      params,
      regimenStyle: 'intermittent',
      maintenanceDoseOrRateBase: 350,
      intervalHours: 8,
      loadingDoseBase: 700,
      useLoadingDose: true,
      doseCount: 6,
      targetOverlay: { kind: 'window', peakTargetDisplay: 20, troughTargetDisplay: 10 },
    });

    expect(sim.firstDosePeakDisplay).toBeCloseTo(20, 4);
    expect(sim.steadyStatePeakDisplay).toBeCloseTo(20, 4);
    expect(sim.steadyStateTroughDisplay).toBeCloseTo(10, 4);

    // Check every post-dose peak and pre-dose trough across all 6 intervals
    for (let k = 0; k < 6; k += 1) {
      const tDose = k * 8;
      const peakPts = sim.points.filter((p) => Math.abs(p.timeHours - tDose) < 1e-6);
      const maxAtDose = Math.max(...peakPts.map((p) => p.concentrationDisplay));
      expect(maxAtDose).toBeCloseTo(20, 4);

      const tEnd = (k + 1) * 8;
      const troughPts = sim.points.filter((p) => Math.abs(p.timeHours - tEnd) < 1e-6);
      const minAtEnd = Math.min(...troughPts.map((p) => p.concentrationDisplay));
      expect(minAtEnd).toBeCloseTo(10, 4);
    }
  });

  it('converges to exact Sawchuk-Zaske peak and trough for intermittent IV infusion', () => {
    const params = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'iv-infusion',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 4.2,
      vdDisplay: 18,
      infusionDurationDisplay: 0.5,
    }).params!;

    const ke = 4.2 / 18;
    const tau = 8;
    const tInf = 0.5;
    const md = (4.2 * tInf * 8 * (1 - Math.exp(-ke * tau))) / (1 - Math.exp(-ke * tInf));
    const ld = md / (1 - Math.exp(-ke * tau));

    const sim = simulateLinearRegimen({
      params,
      regimenStyle: 'intermittent',
      maintenanceDoseOrRateBase: md,
      intervalHours: tau,
      infusionDurationHours: tInf,
      loadingDoseBase: ld,
      useLoadingDose: true,
      doseCount: 5,
      targetOverlay: { kind: 'window', peakTargetDisplay: 8, troughTargetDisplay: 1 },
    });

    const expectedTrough = 8 * Math.exp(-ke * (tau - tInf));
    expect(sim.firstDosePeakDisplay).toBeCloseTo(8.0, 4);
    expect(sim.steadyStatePeakDisplay).toBeCloseTo(8.0, 4);
    expect(sim.steadyStateTroughDisplay).toBeCloseTo(expectedTrough, 4);
  });

  it('simulates multi-dose extravascular superposition with ka and converges to analytical Css,avg', () => {
    const params = resolveStandaloneLinearParameters({
      paramMode: 'cl-vd',
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      clDisplay: 2.72,
      vdDisplay: 32,
      bioavailability: 1,
      kaDisplay: 1.5,
    }).params!;

    // Target Css,avg = 10 mg/L, tau = 12 h -> MD = 2.72 * 10 * 12 = 326.4 mg
    const md = 326.4;
    const sim = simulateLinearRegimen({
      params,
      regimenStyle: 'intermittent',
      maintenanceDoseOrRateBase: md,
      intervalHours: 12,
      useLoadingDose: false,
      doseCount: 10,
      targetOverlay: { kind: 'single-target', targetDisplay: 10 },
    });

    // Analytical steady-state peak & trough must bracket Css,avg = 10 mg/L
    expect(sim.steadyStateAvgDisplay).toBeCloseTo(10, 4);
    expect(sim.steadyStatePeakDisplay).toBeGreaterThan(10);
    expect(sim.steadyStateTroughDisplay).toBeLessThan(10);

    // Last interval numerical average (trapezoidal) should closely match Css,avg = 10 mg/L
    const tStart = 9 * 12;
    const tEnd = 10 * 12;
    const lastIntervalPts = sim.points.filter(
      (p) => p.timeHours >= tStart - 1e-6 && p.timeHours <= tEnd + 1e-6,
    );
    let area = 0;
    for (let i = 1; i < lastIntervalPts.length; i += 1) {
      const a = lastIntervalPts[i - 1]!;
      const b = lastIntervalPts[i]!;
      area += 0.5 * (a.concentrationDisplay + b.concentrationDisplay) * (b.timeHours - a.timeHours);
    }
    const numericalAvg = area / 12;
    expect(numericalAvg).toBeCloseTo(10, 1);
  });

  it('transitions smoothly from observed Css to target Css during a dose adjustment simulation', () => {
    const params = resolveStandaloneLinearParameters({
      paramMode: 'thalf-vd',
      route: 'iv-infusion',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      tHalfDisplay: 6,
      vdDisplay: 30,
    }).params!;

    const targetCss = 15;
    const observedCss = 10;
    const r0New = getTerminalApproximationPk(params).clBase * targetCss;

    const sim = simulateLinearRegimen({
      params,
      regimenStyle: 'continuous-infusion',
      maintenanceDoseOrRateBase: r0New,
      useLoadingDose: false,
      initialConcentrationBase: observedCss,
      targetOverlay: {
        kind: 'single-target',
        targetDisplay: targetCss,
        observedDisplay: observedCss,
      },
    });

    expect(sim.points[0]!.concentrationDisplay).toBeCloseTo(observedCss, 6);
    const lastPt = sim.points[sim.points.length - 1]!;
    expect(lastPt.concentrationDisplay).toBeGreaterThan(14.5);
    expect(lastPt.concentrationDisplay).toBeLessThanOrEqual(15.0001);
  });
});

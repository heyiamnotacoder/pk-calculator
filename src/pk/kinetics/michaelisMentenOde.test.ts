import { describe, expect, it } from 'vitest';
import {
  solveMichaelisMentenExtravascular,
  solveMichaelisMentenExtravascularWithSensitivities,
  solveMichaelisMentenIvBolus,
  solveMichaelisMentenIvBolusWithSensitivities,
  solveMichaelisMentenIvInfusion,
  solveMichaelisMentenIvInfusionWithSensitivities,
} from '../index';

function relativeErrorPct(actual: number, expected: number): number {
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

/** Exact implicit solution C0 - C + Km * ln(C0 / C) = vm * t solved to 1e-13 via Newton-Raphson. */
function exactMmBolusConcentration(c0: number, vm: number, km: number, t: number): number {
  if (t <= 0) {
    return c0;
  }
  const target = c0 + km * Math.log(c0) - vm * t;
  let c = Math.min(c0, Math.max(1e-12, c0 * Math.exp((-vm * t) / (km + c0))));
  for (let iter = 0; iter < 60; iter += 1) {
    const f = c + km * Math.log(c) - target;
    const fp = 1 + km / c;
    const next = c - f / fp;
    c = next > 0 ? next : c * 0.5;
    if (Math.abs(f) < 1e-13 * Math.max(1, Math.abs(target))) {
      break;
    }
  }
  return c;
}

describe('1-Compartment Michaelis–Menten RK4 ODE Solver (Seam 1)', () => {
  it('matches the exact implicit IV Bolus Michaelis–Menten solution to < 1e-4% across saturated and first-order regimes', () => {
    const c0 = 25;
    const vm = 2.0;
    const km = 4.0;
    const times = [0, 0.5, 1, 2, 4, 8, 12, 16, 20, 24];

    const rk4 = solveMichaelisMentenIvBolus({ c0, vm, km }, times);
    for (let i = 0; i < times.length; i += 1) {
      const exact = exactMmBolusConcentration(c0, vm, km, times[i]!);
      expect(relativeErrorPct(rk4[i]!, exact)).toBeLessThan(1e-4);
    }
  });

  it('integrates IV Infusion MM across the T_inf discontinuity and conserves total eliminated dose mass', () => {
    const doseOverVd = 25;
    const vm = 2.0;
    const km = 4.0;
    const infusionDuration = 2.0;
    const times = Array.from({ length: 1201 }, (_, i) => i * 0.05);

    const concs = solveMichaelisMentenIvInfusion(
      { doseOverVd, vm, km, infusionDuration },
      times,
    );

    expect(concs[0]).toBe(0);
    const peakIndex = concs.reduce((best, val, idx) => (val > concs[best]! ? idx : best), 0);
    expect(times[peakIndex]).toBeCloseTo(infusionDuration, 8);
    expect(concs.every((c) => Number.isFinite(c) && c >= 0)).toBe(true);

    let eliminated = 0;
    for (let i = 1; i < times.length; i += 1) {
      const r1 = (vm * concs[i - 1]!) / (km + concs[i - 1]!);
      const r2 = (vm * concs[i]!) / (km + concs[i]!);
      eliminated += 0.5 * (r1 + r2) * (times[i]! - times[i - 1]!);
    }
    expect(relativeErrorPct(eliminated, doseOverVd)).toBeLessThan(0.05);
  });

  it('integrates Extravascular two-ODE MM with non-negativity and exact mass balance conservation', () => {
    const doseOverVd = 25;
    const vm = 2.0;
    const km = 4.0;
    const ka = 1.4;
    const times = Array.from({ length: 1201 }, (_, i) => i * 0.05);

    const concs = solveMichaelisMentenExtravascular({ doseOverVd, vm, km, ka }, times);

    expect(concs[0]).toBe(0);
    expect(concs.every((c) => Number.isFinite(c) && c >= 0)).toBe(true);
    expect(Math.max(...concs)).toBeGreaterThan(10);
    expect(concs[concs.length - 1]!).toBeLessThan(1e-4);

    let eliminated = 0;
    for (let i = 1; i < times.length; i += 1) {
      const r1 = (vm * concs[i - 1]!) / (km + concs[i - 1]!);
      const r2 = (vm * concs[i]!) / (km + concs[i]!);
      eliminated += 0.5 * (r1 + r2) * (times[i]! - times[i - 1]!);
    }
    expect(relativeErrorPct(eliminated, doseOverVd)).toBeLessThan(0.05);
  });

  it('computes IV Bolus forward sensitivity derivatives matching central finite differences', () => {
    const times = [0.5, 1, 2, 4, 8, 12, 18];
    const eps = 1e-5;
    const params = { c0: 25, vm: 2.0, km: 4.0 };
    const sens = solveMichaelisMentenIvBolusWithSensitivities(params, times);
    const keys = ['c0', 'vm', 'km'] as const;

    for (let j = 0; j < keys.length; j += 1) {
      const key = keys[j]!;
      const h = eps * params[key];
      const plus = solveMichaelisMentenIvBolus({ ...params, [key]: params[key] + h }, times);
      const minus = solveMichaelisMentenIvBolus({ ...params, [key]: params[key] - h }, times);
      for (let i = 0; i < times.length; i += 1) {
        const fd = (plus[i]! - minus[i]!) / (2 * h);
        expect(Math.abs(sens.sensitivities[i]![j]! - fd)).toBeLessThan(
          1e-4 * Math.max(1, Math.abs(fd)),
        );
      }
    }
  });

  it('computes IV Infusion forward sensitivity derivatives matching central finite differences', () => {
    const times = [0.5, 1, 2, 4, 8, 12, 18];
    const eps = 1e-5;
    const params = { doseOverVd: 25, vm: 2.0, km: 4.0, infusionDuration: 2.0 };
    const sens = solveMichaelisMentenIvInfusionWithSensitivities(params, times);
    const keys = ['doseOverVd', 'vm', 'km'] as const;

    for (let j = 0; j < keys.length; j += 1) {
      const key = keys[j]!;
      const h = eps * params[key];
      const plus = solveMichaelisMentenIvInfusion({ ...params, [key]: params[key] + h }, times);
      const minus = solveMichaelisMentenIvInfusion({ ...params, [key]: params[key] - h }, times);
      for (let i = 0; i < times.length; i += 1) {
        const fd = (plus[i]! - minus[i]!) / (2 * h);
        expect(Math.abs(sens.sensitivities[i]![j]! - fd)).toBeLessThan(
          1e-4 * Math.max(1, Math.abs(fd)),
        );
      }
    }
  });

  it('computes Extravascular forward sensitivity derivatives matching central finite differences', () => {
    const times = [0.5, 1, 2, 4, 8, 12, 18];
    const eps = 1e-5;
    const params = { doseOverVd: 25, vm: 2.0, km: 4.0, ka: 1.5 };
    const sens = solveMichaelisMentenExtravascularWithSensitivities(params, times);
    const keys = ['doseOverVd', 'vm', 'km', 'ka'] as const;

    for (let j = 0; j < keys.length; j += 1) {
      const key = keys[j]!;
      const h = eps * params[key];
      const plus = solveMichaelisMentenExtravascular({ ...params, [key]: params[key] + h }, times);
      const minus = solveMichaelisMentenExtravascular({ ...params, [key]: params[key] - h }, times);
      for (let i = 0; i < times.length; i += 1) {
        const fd = (plus[i]! - minus[i]!) / (2 * h);
        expect(Math.abs(sens.sensitivities[i]![j]! - fd)).toBeLessThan(
          1e-4 * Math.max(1, Math.abs(fd)),
        );
      }
    }
  });

  it('maintains equilibrium stability during stiff IV infusion without blowing up to Infinity', () => {
    // Stiff sub-saturating infusion: k0 = 10 < vm = 1000, km = 1 -> exact equilibrium cEq = 10 / 990
    const concs = solveMichaelisMentenIvInfusion(
      { doseOverVd: 20, vm: 1000, km: 1, infusionDuration: 2 },
      [0.5, 1.0, 2.0, 4.0],
    );
    expect(concs.every((c) => Number.isFinite(c) && c >= 0)).toBe(true);
    expect(concs[2]!).toBeCloseTo(10 / 990, 6);
    expect(concs[3]!).toBeLessThan(1e-12);
  });
});

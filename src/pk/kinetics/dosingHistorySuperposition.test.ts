import { describe, expect, it } from 'vitest';
import {
  buildDosingHistoryRegimen,
  evaluateRegimenBatemanFactor,
  evaluateRegimenBolusBasis,
  evaluateRegimenInfusionBasis,
  evaluateRegimenTwoCompExtravascularUnit,
  type LinearDosingRegimen,
} from './dosingRegimen';

/** Repeating maintenance doses every tau, long enough (> 10 half-lives of the slowest phase) for steady state. */
function repeatedHistory(tau: number, doseCount: number): LinearDosingRegimen {
  return buildDosingHistoryRegimen(
    Array.from({ length: doseCount }, (_, i) => ({ timeHours: i * tau, amountMg: 100 })),
  );
}

const tau = 12;
const steadyState: LinearDosingRegimen = { kind: 'steady-state', tau };
const history = repeatedHistory(tau, 60); // 720 h >> 10 × t1/2 for every rate below
const lastDose = 59 * tau;
const withinIntervalTimes = [0.25, 1, 2.5, 6, 11.5];

describe('ADR-0006 proof: Dosing History superposition converges to the Steady-State Interval', () => {
  it('matches the closed-form steady-state IV Bolus basis (1-, 2-, 3-Compartment rates)', () => {
    for (const rate of [2.1, 0.35, 0.06]) {
      for (const t of withinIntervalTimes) {
        expect(evaluateRegimenBolusBasis(rate, lastDose + t, history)).toBeCloseTo(
          evaluateRegimenBolusBasis(rate, t, steadyState),
          10,
        );
      }
    }
  });

  it('matches the closed-form steady-state IV Infusion basis', () => {
    for (const rate of [1.4, 0.2, 0.06]) {
      for (const t of withinIntervalTimes) {
        expect(evaluateRegimenInfusionBasis(rate, lastDose + t, 1.5, history)).toBeCloseTo(
          evaluateRegimenInfusionBasis(rate, t, 1.5, steadyState),
          10,
        );
      }
    }
  });

  it('matches the closed-form steady-state 1-Comp Extravascular basis with and without t_lag', () => {
    for (const tLag of [0, 0.75]) {
      for (const t of withinIntervalTimes) {
        expect(evaluateRegimenBatemanFactor(1.3, 0.1, lastDose + t, history, tLag)).toBeCloseTo(
          evaluateRegimenBatemanFactor(1.3, 0.1, t, steadyState, tLag),
          10,
        );
      }
    }
  });

  it('matches the closed-form steady-state 2-Comp Extravascular unit with and without t_lag', () => {
    for (const tLag of [0, 0.5]) {
      for (const t of withinIntervalTimes) {
        expect(
          evaluateRegimenTwoCompExtravascularUnit(0.3, 0.4, 0.2, 1.6, lastDose + t, history, tLag),
        ).toBeCloseTo(
          evaluateRegimenTwoCompExtravascularUnit(0.3, 0.4, 0.2, 1.6, t, steadyState, tLag),
          10,
        );
      }
    }
  });
});

describe('Dosing History superposition semantics', () => {
  const regimen = buildDosingHistoryRegimen([
    { timeHours: 0, amountMg: 200 },
    { timeHours: 8, amountMg: 100 },
  ]);

  it('evaluates an Observation at a later dose timestamp as the pre-dose trough C(t_dose^-)', () => {
    expect(evaluateRegimenBolusBasis(0.2, 8, regimen)).toBeCloseTo(Math.exp(-0.2 * 8), 14);
  });

  it('adds each dose scaled by its amount relative to the first (loading) dose', () => {
    const t = 10;
    expect(evaluateRegimenBolusBasis(0.2, t, regimen)).toBeCloseTo(
      Math.exp(-0.2 * t) + 0.5 * Math.exp(-0.2 * (t - 8)),
      14,
    );
  });

  it('uses a per-event infusion duration in place of the model T_inf', () => {
    const perEvent = buildDosingHistoryRegimen([
      { timeHours: 0, amountMg: 100 },
      { timeHours: 12, amountMg: 100, infusionDurationHours: 4 },
    ]);
    const shared = buildDosingHistoryRegimen([
      { timeHours: 0, amountMg: 100, infusionDurationHours: 1 },
      { timeHours: 12, amountMg: 100, infusionDurationHours: 4 },
    ]);
    expect(evaluateRegimenInfusionBasis(0.3, 14, 1, perEvent)).toBeCloseTo(
      evaluateRegimenInfusionBasis(0.3, 14, 99, shared),
      14,
    );
  });
});

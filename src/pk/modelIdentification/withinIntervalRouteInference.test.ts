import { describe, expect, it } from 'vitest';
import { createBlankProfile, createObservation, identifyModels } from '../index';
import { evaluateBatemanFactor, evaluateInfusionBasis } from '../kinetics/linearBasis';
import { evaluateSteadyStateBatemanFactor, steadyStateExpBasis } from '../kinetics/steadyStateMath';

describe('Within-interval Administration Route inference (Seam 1)', () => {
  it('infers IV Bolus on a multi-dose Dosing History IV Bolus profile despite inter-dose jumps and pre-dose troughs', () => {
    const dose = 500;
    const vd = 25;
    const ke = 0.12;
    const doseTimes = [0, 12, 24];

    const evalSuperposedBolus = (t: number) => {
      let c = 0;
      for (const td of doseTimes) {
        // Strict td < t preserves exact pre-dose trough C(t^-) at t = 12 and t = 24
        if (td < t) {
          c += (dose / vd) * Math.exp(-ke * (t - td));
        }
      }
      return c;
    };

    const sampleTimes = [0.25, 2, 6, 12, 12.25, 14, 18, 24, 24.25, 26, 30, 36];
    const profile = createBlankProfile({
      id: 'md-bolus-route',
      subjectId: 'MD-BOLUS',
      dosingMode: 'dosing-history',
      dosingEvents: doseTimes.map((t, i) => ({ id: `dose-${i + 1}`, time: t, amount: dose })),
      observations: sampleTimes.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: evalSuperposedBolus(t),
        }),
      ),
    });

    // Global Cmax occurs in interval 3 (t = 24.25 > t1 = 0.25), yet every post-dose interval declines
    const result = identifyModels(profile);
    expect(result.routeInference.mode).toBe('auto');
    expect(result.routeInference.trajectoryShape).toBe('monotonically-declining');
    expect(result.routeInference.candidateRoutes).toEqual(['iv-bolus']);
    expect(result.routeInference.resolvedRoute).toBe('iv-bolus');
  });

  it('infers IV Bolus on a Steady-State Interval profile when a pre-dose trough is recorded at t = 0', () => {
    const tau = 12;
    const A = 20;
    const k = 0.15;
    const times = [0, 0.25, 1, 2, 4, 6, 8, 12];
    const profile = createBlankProfile({
      id: 'ss-bolus-route',
      subjectId: 'SS-BOLUS',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: A * steadyStateExpBasis(k, t, tau, true),
        }),
      ),
    });

    const result = identifyModels(profile);
    expect(result.routeInference.mode).toBe('auto');
    expect(result.routeInference.trajectoryShape).toBe('monotonically-declining');
    expect(result.routeInference.candidateRoutes).toEqual(['iv-bolus']);
    expect(result.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(result.routeInference.tFirstBase).toBeCloseTo(0.25, 10);
    expect(result.routeInference.tMaxBase).toBeCloseTo(0.25, 10);
  });

  it('competes IV Infusion vs. Extravascular when a multi-dose IV Infusion profile rises within intervals', () => {
    const dose = 1000;
    const vd = 40;
    const ke = 0.15;
    const tInf = 2;
    const doseTimes = [0, 12, 24];

    const evalSuperposedInfusion = (t: number) => {
      let c = 0;
      for (const td of doseTimes) {
        if (td < t) {
          c += (dose / vd) * evaluateInfusionBasis(ke, t - td, tInf);
        }
      }
      return c;
    };

    const sampleTimes = [0.5, 1, 2, 4, 8, 12, 12.5, 13, 14, 16, 20, 24, 24.5, 26, 30, 36];
    const profile = createBlankProfile({
      id: 'md-inf-route',
      subjectId: 'MD-INF',
      dosingMode: 'dosing-history',
      dosingEvents: doseTimes.map((t, i) => ({ id: `dose-${i + 1}`, time: t, amount: dose })),
      observations: sampleTimes.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: evalSuperposedInfusion(t),
        }),
      ),
    });

    const result = identifyModels(profile);
    expect(result.routeInference.mode).toBe('auto');
    expect(result.routeInference.trajectoryShape).toBe('rising-then-declining');
    expect(result.routeInference.candidateRoutes).toEqual(['iv-infusion', 'extravascular']);
  });

  it('competes IV Infusion vs. Extravascular when only a later interval rises post-dose in a Dosing History', () => {
    const dose = 300;
    const vd = 30;
    const ka = 1.4;
    const ke = 0.12;
    const doseTimes = [0, 12, 24];

    const evalSuperposedEv = (t: number) => {
      let c = 0;
      for (const td of doseTimes) {
        if (td < t) {
          c += (dose / vd) * evaluateBatemanFactor(ka, ke, t - td);
        }
      }
      return c;
    };

    // Interval 1 only has trough at t = 12; Interval 3 is richly sampled and rises to Tmax ≈ 25.8
    const sampleTimes = [12, 24, 24.5, 25, 26, 28, 30, 32, 36];
    const profile = createBlankProfile({
      id: 'md-ev-late-route',
      subjectId: 'MD-EV-LATE',
      dosingMode: 'dosing-history',
      dosingEvents: doseTimes.map((t, i) => ({ id: `dose-${i + 1}`, time: t, amount: dose })),
      observations: sampleTimes.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: evalSuperposedEv(t),
        }),
      ),
    });

    const result = identifyModels(profile);
    expect(result.routeInference.trajectoryShape).toBe('rising-then-declining');
    expect(result.routeInference.candidateRoutes).toEqual(['iv-infusion', 'extravascular']);
  });

  function makeSteadyStateEvRouteProfile() {
    const tau = 12;
    const doseOverVd = 10;
    const ka = 1.5;
    const ke = 0.12;
    const times = [0, 0.25, 0.5, 1, 1.5, 2, 4, 6, 8, 12];
    return createBlankProfile({
      id: 'ss-ev-route',
      subjectId: 'SS-EV',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 300 }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: doseOverVd * evaluateSteadyStateBatemanFactor(ka, ke, t, tau),
        }),
      ),
    });
  }

  it('competes IV Infusion vs. Extravascular on a Steady-State Interval Extravascular profile with a t = 0 trough', () => {
    const autoResult = identifyModels(makeSteadyStateEvRouteProfile());
    expect(autoResult.routeInference.trajectoryShape).toBe('rising-then-declining');
    expect(autoResult.routeInference.candidateRoutes).toEqual(['iv-infusion', 'extravascular']);
  });

  it('preserves manual post-plot Route and T_inf overrides on Steady-State Interval profiles', () => {
    const manualInfusion = identifyModels(makeSteadyStateEvRouteProfile(), {
      routeOverride: 'iv-infusion',
      infusionDurationHours: 1.5,
    });
    expect(manualInfusion.routeInference.mode).toBe('manual');
    expect(manualInfusion.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(manualInfusion.routeInference.candidateRoutes).toEqual(['iv-infusion']);
    expect(manualInfusion.routeInference.infusionDurationMode).toBe('manual');
    expect(manualInfusion.routeInference.effectiveInfusionDurationBase).toBeCloseTo(1.5, 10);
  });
});

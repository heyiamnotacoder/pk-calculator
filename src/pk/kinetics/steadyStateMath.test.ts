import { describe, expect, it } from 'vitest';
import {
  evaluateBatemanFactor,
  evaluateCurveParameters,
  evaluateCurvePeakHint,
  evaluateInfusionBasis,
  evaluateTwoCompExtravascularUnit,
  type ModelCurveParameters,
} from '../compartmental/curveEvaluation';
import {
  backScaleSteadyStateIntercept,
  evaluateSteadyStateBatemanDerivatives,
  evaluateSteadyStateBatemanFactor,
  evaluateSteadyStateBatemanTimeDerivative,
  evaluateSteadyStateInfusionBasis,
  evaluateSteadyStateInfusionBasisDerivative,
  evaluateSteadyStateTwoCompExtravascularTimeDerivative,
  evaluateSteadyStateTwoCompExtravascularUnit,
  steadyStateAccumulationFactor,
  steadyStateAccumulationFactorDerivative,
  steadyStateExpBasis,
  steadyStateExpBasisDerivative,
} from './steadyStateMath';

/** Independent brute-force geometric superposition oracle over N prior doses (no closed-form reuse). */
function sumPriorDoses(fn: (elapsed: number) => number, t: number, tau: number, doses = 400): number {
  let total = 0;
  for (let k = 0; k < doses; k += 1) {
    const elapsed = t + k * tau;
    if (elapsed > 0) {
      total += fn(elapsed);
    }
  }
  return total;
}

describe('Steady-State Interval closed-form math & periodicity (Seam 1)', () => {
  it('computes exact steady-state accumulation factor R(λ, τ) = 1 / (1 - e^{-λτ}) and back-scales intercepts', () => {
    const rate = 0.12;
    const tau = 12;
    const expectedR = 1 / (1 - Math.exp(-rate * tau));

    expect(steadyStateAccumulationFactor(rate, tau)).toBeCloseTo(expectedR, 12);
    expect(backScaleSteadyStateIntercept(25 * expectedR, rate, tau)).toBeCloseTo(25, 11);

    const h = 1e-6;
    const fd =
      (steadyStateAccumulationFactor(rate + h, tau) -
        steadyStateAccumulationFactor(rate - h, tau)) /
      (2 * h);
    expect(steadyStateAccumulationFactorDerivative(rate, tau)).toBeCloseTo(fd, 8);
  });

  it('matches explicit multi-dose superposition and satisfies C_ss(0^-) = C_ss(τ) for IV Bolus (1-, 2-, 3-Comp)', () => {
    const tau = 12;
    const curve3c: ModelCurveParameters = {
      kind: 'iv-bolus',
      A: 60,
      alpha: 2.0,
      B: 16,
      beta: 0.4,
      C: 4,
      gamma: 0.08,
      regimen: { kind: 'steady-state', tau },
    };

    const singleDoseBolus = (s: number) =>
      60 * Math.exp(-2.0 * s) + 16 * Math.exp(-0.4 * s) + 4 * Math.exp(-0.08 * s);

    for (const t of [0.25, 1, 4, 8, 12]) {
      const closedForm = evaluateCurveParameters(curve3c, t);
      const bruteForce = sumPriorDoses(singleDoseBolus, t, tau);
      expect(closedForm).toBeCloseTo(bruteForce, 10);
    }

    // Exact periodicity at pre-dose trough t = 0 and end-of-interval t = tau
    const cZeroMinus = evaluateCurveParameters(curve3c, 0);
    const cTau = evaluateCurveParameters(curve3c, tau);
    expect(cZeroMinus).toBeCloseTo(cTau, 12);
    expect(cZeroMinus).toBeCloseTo(sumPriorDoses(singleDoseBolus, tau, tau), 10);

    // Peak hint is post-bolus C_ss(0^+) > C_ss(0^-)
    const peakHint = evaluateCurvePeakHint(curve3c);
    expect(peakHint).toBeCloseTo(
      60 / (1 - Math.exp(-2.0 * tau)) +
        16 / (1 - Math.exp(-0.4 * tau)) +
        4 / (1 - Math.exp(-0.08 * tau)),
      10,
    );
    expect(peakHint!).toBeGreaterThan(cZeroMinus);
  });

  it('matches analytical derivative of steadyStateExpBasis against finite differences including t = 0 trough', () => {
    const rate = 0.15;
    const tau = 8;
    const h = 1e-6;
    for (const t of [0, 0.5, 4, 8]) {
      const fd =
        (steadyStateExpBasis(rate + h, t, tau, true) -
          steadyStateExpBasis(rate - h, t, tau, true)) /
        (2 * h);
      expect(steadyStateExpBasisDerivative(rate, t, tau, true)).toBeCloseTo(fd, 8);
    }
  });

  it('evaluates exact closed-form steady-state IV Infusion for both T_inf <= τ and overlapping T_inf > τ with C_ss(0) = C_ss(τ)', () => {
    const tau = 8;
    for (const tInf of [1.5, 8, 12]) {
      const rate = 0.18;
      const singleDoseInf = (s: number) => evaluateInfusionBasis(rate, s, tInf);

      for (const t of [0, 0.5, 1.5, 4, 8]) {
        const closedForm = evaluateSteadyStateInfusionBasis(rate, t, tInf, tau);
        const bruteForce = sumPriorDoses(singleDoseInf, t, tau, 500);
        expect(closedForm).toBeCloseTo(bruteForce, 9);

        const h = 1e-6;
        const fd =
          (evaluateSteadyStateInfusionBasis(rate + h, t, tInf, tau) -
            evaluateSteadyStateInfusionBasis(rate - h, t, tInf, tau)) /
          (2 * h);
        expect(evaluateSteadyStateInfusionBasisDerivative(rate, t, tInf, tau)).toBeCloseTo(fd, 7);
      }

      expect(evaluateSteadyStateInfusionBasis(rate, 0, tInf, tau)).toBeCloseTo(
        evaluateSteadyStateInfusionBasis(rate, tau, tInf, tau),
        12,
      );
    }
  });

  it('evaluates exact closed-form steady-state 1-Comp Extravascular (standard, confluent ka ≈ ke, flip-flop, and wrapped +t_lag)', () => {
    const tau = 12;
    const cases = [
      { ka: 1.5, ke: 0.12, tLag: 0 },
      { ka: 0.25, ke: 0.25 + 1e-8, tLag: 0 }, // confluent limit
      { ka: 0.08, ke: 0.45, tLag: 0 }, // flip-flop
      { ka: 1.4, ke: 0.12, tLag: 1.25 }, // lagged carryover over [0, t_lag]
    ];

    for (const { ka, ke, tLag } of cases) {
      const singleDoseEv = (s: number) => evaluateBatemanFactor(ka, ke, s - tLag);
      for (const t of [0, 0.5, 1.0, 1.5, 3.0, 6.0, 12.0]) {
        const closedForm = evaluateSteadyStateBatemanFactor(ka, ke, t, tau, tLag);
        const bruteForce = sumPriorDoses(singleDoseEv, t, tau, 500);
        expect(closedForm).toBeCloseTo(bruteForce, 9);
      }

      // Periodicity C_ss(0) = C_ss(tau)
      expect(evaluateSteadyStateBatemanFactor(ka, ke, 0, tau, tLag)).toBeCloseTo(
        evaluateSteadyStateBatemanFactor(ka, ke, tau, tau, tLag),
        12,
      );
    }
  });

  it('matches finite-difference analytical derivatives for steady-state 1-Comp Bateman with wrapped +t_lag', () => {
    const tau = 12;
    const doseOverVd = 20;
    const ka = 1.4;
    const ke = 0.12;
    const tLag = 1.25;
    const h = 1e-6;
    for (const t of [0.5, 2.5, 8.0]) {
      const [dS, dKa, dKe] = evaluateSteadyStateBatemanDerivatives(doseOverVd, ka, ke, t, tau, tLag);
      const fdKa =
        (doseOverVd *
          (evaluateSteadyStateBatemanFactor(ka + h, ke, t, tau, tLag) -
            evaluateSteadyStateBatemanFactor(ka - h, ke, t, tau, tLag))) /
        (2 * h);
      const fdKe =
        (doseOverVd *
          (evaluateSteadyStateBatemanFactor(ka, ke + h, t, tau, tLag) -
            evaluateSteadyStateBatemanFactor(ka, ke - h, t, tau, tLag))) /
        (2 * h);
      const fdTLag =
        (doseOverVd *
          (evaluateSteadyStateBatemanFactor(ka, ke, t, tau, tLag + h) -
            evaluateSteadyStateBatemanFactor(ka, ke, t, tau, tLag - h))) /
        (2 * h);
      expect(dS).toBeCloseTo(evaluateSteadyStateBatemanFactor(ka, ke, t, tau, tLag), 12);
      expect(dKa).toBeCloseTo(fdKa, 6);
      expect(dKe).toBeCloseTo(fdKe, 6);
      expect(-doseOverVd * evaluateSteadyStateBatemanTimeDerivative(ka, ke, t, tau, tLag)).toBeCloseTo(
        fdTLag,
        6,
      );
    }
  });

  it('evaluates exact closed-form steady-state 2-Comp Extravascular (baseline & wrapped +t_lag) with C_ss(0) = C_ss(τ)', () => {
    const tau = 12;
    const k10 = 0.25;
    const k12 = 0.6;
    const k21 = 0.3;
    const ka = 2.5;

    for (const tLag of [0, 1.0]) {
      const singleDoseEv2 = (s: number) =>
        evaluateTwoCompExtravascularUnit(k10, k12, k21, ka, s - tLag);
      for (const t of [0, 0.4, 1.0, 1.8, 4.0, 8.0, 12.0]) {
        const closedForm = evaluateSteadyStateTwoCompExtravascularUnit(
          k10,
          k12,
          k21,
          ka,
          t,
          tau,
          tLag,
        );
        const bruteForce = sumPriorDoses(singleDoseEv2, t, tau, 500);
        expect(closedForm).toBeCloseTo(bruteForce, 9);
      }

      expect(
        evaluateSteadyStateTwoCompExtravascularUnit(k10, k12, k21, ka, 0, tau, tLag),
      ).toBeCloseTo(
        evaluateSteadyStateTwoCompExtravascularUnit(k10, k12, k21, ka, tau, tau, tLag),
        12,
      );
    }
  });

  it('matches finite-difference lag-time derivative for steady-state 2-Comp Extravascular', () => {
    const tau = 12;
    const k10 = 0.25;
    const k12 = 0.6;
    const k21 = 0.3;
    const ka = 2.5;
    const tLag = 1.0;
    const h = 1e-6;
    for (const t of [0.4, 2.2, 7.0]) {
      const fdTLag =
        (evaluateSteadyStateTwoCompExtravascularUnit(k10, k12, k21, ka, t, tau, tLag + h) -
          evaluateSteadyStateTwoCompExtravascularUnit(k10, k12, k21, ka, t, tau, tLag - h)) /
        (2 * h);
      expect(
        -evaluateSteadyStateTwoCompExtravascularTimeDerivative(k10, k12, k21, ka, t, tau, tLag),
      ).toBeCloseTo(fdTLag, 6);
    }
  });
});

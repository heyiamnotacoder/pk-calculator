import { areTimesEqual } from './dosingHistory';
import {
  deriveTwoCompExtravascularMacro,
  type TwoCompExtravascularMicroParams,
} from './linearBasis';
import {
  steadyStateAccumulationFactor,
  steadyStateExpBasis,
  steadyStateExpBasisDerivative,
} from './steadyStateCore';

/**
 * Wrap (time - tLag) modulo tau into [0, tau) for exact steady-state lagged carryover:
 * for 0 <= t <= tLag, the current dose has not started absorbing, so s = t + tau - tLag
 * evaluates the exact infinite tail of prior doses.
 */
export function wrapSteadyStateLagTime(time: number, tau: number, tLag = 0): number {
  if (!(tau > 0)) {
    return Math.max(0, time - tLag);
  }
  if (!(tLag > 0)) {
    if (areTimesEqual(time, 0) || areTimesEqual(time, tau)) {
      return 0;
    }
    return ((time % tau) + tau) % tau;
  }
  const shifted = time - tLag;
  const wrapped = ((shifted % tau) + tau) % tau;
  return areTimesEqual(wrapped, tau) ? 0 : wrapped;
}

/**
 * Exact closed-form steady-state dimensionless Bateman factor:
 * B_ss(ka, ke, t, tau, t_lag) = (ka / (ka - ke)) * (f(ke, s, tau) - f(ka, s, tau)),
 * where s = (t - t_lag) mod tau and f(r, s, tau) = exp(-r * s) / (1 - exp(-r * tau)).
 * Smoothly handles the confluent limit ka -> ke and guarantees exact periodicity C_ss(0) = C_ss(tau).
 */
export function evaluateSteadyStateBatemanFactor(
  ka: number,
  ke: number,
  time: number,
  tau: number,
  tLag = 0,
): number {
  if (!(ka > 0) || !(ke > 0) || !(tau > 0) || time < 0) {
    return 0;
  }
  const s = wrapSteadyStateLagTime(time, tau, tLag);
  const delta = ka - ke;
  const maxRate = Math.max(ka, ke);

  if (Math.abs(delta) <= 1e-5 * maxRate) {
    const mid = 0.5 * (ka + ke);
    const negDf = -steadyStateExpBasisDerivative(mid, s, tau, false);
    return ka * negDf;
  }

  const fKe = steadyStateExpBasis(ke, s, tau, false);
  const fKa = steadyStateExpBasis(ka, s, tau, false);
  return (ka / delta) * (fKe - fKa);
}

/**
 * Exact time derivative d/dt of evaluateSteadyStateBatemanFactor(ka, ke, time, tau, tLag).
 * Used for analytical lag-time sensitivity dC_ss/d(t_lag) = -dC_ss/dt on both sides of t_lag.
 */
export function evaluateSteadyStateBatemanTimeDerivative(
  ka: number,
  ke: number,
  time: number,
  tau: number,
  tLag = 0,
): number {
  if (!(ka > 0) || !(ke > 0) || !(tau > 0) || time < 0) {
    return 0;
  }
  const s = wrapSteadyStateLagTime(time, tau, tLag);
  const delta = ka - ke;
  const maxRate = Math.max(ka, ke);

  if (Math.abs(delta) <= 1e-5 * maxRate) {
    const mid = 0.5 * (ka + ke);
    const r = steadyStateAccumulationFactor(mid, tau);
    const f = Math.exp(-mid * s) * r;
    const q = tau * Math.exp(-mid * tau) * r;
    // d/ds [ka * f * (s + q)] = ka * f * (1 - mid * (s + q))
    return ka * f * (1 - mid * (s + q));
  }

  const fKe = steadyStateExpBasis(ke, s, tau, false);
  const fKa = steadyStateExpBasis(ka, s, tau, false);
  return (ka / delta) * (ka * fKa - ke * fKe);
}

/**
 * Exact natural-parameter derivatives [dC/d(doseOverVd), dC/d(ka), dC/d(ke)]
 * for 1-Compartment Extravascular steady-state concentration (with optional wrapped tLag).
 */
export function evaluateSteadyStateBatemanDerivatives(
  doseOverVd: number,
  ka: number,
  ke: number,
  time: number,
  tau: number,
  tLag = 0,
): readonly [number, number, number] {
  if (!(ka > 0) || !(ke > 0) || !(tau > 0) || time < 0) {
    return [0, 0, 0];
  }
  const factor = evaluateSteadyStateBatemanFactor(ka, ke, time, tau, tLag);
  const delta = ka - ke;
  const maxRate = Math.max(ka, ke);

  if (Math.abs(delta) > 1e-5 * maxRate) {
    const s = wrapSteadyStateLagTime(time, tau, tLag);
    const fKe = steadyStateExpBasis(ke, s, tau, false);
    const fKa = steadyStateExpBasis(ka, s, tau, false);
    const dfKe = steadyStateExpBasisDerivative(ke, s, tau, false);
    const dfKa = steadyStateExpBasisDerivative(ka, s, tau, false);
    const diff = fKe - fKa;
    const invDelta = 1 / delta;
    const invDelta2 = invDelta * invDelta;

    const dCdKa = doseOverVd * (-ke * diff * invDelta2 - ka * dfKa * invDelta);
    const dCdKe = doseOverVd * ka * (diff * invDelta2 + dfKe * invDelta);
    return [factor, dCdKa, dCdKe];
  }

  const hKa = 1e-6 * Math.max(ka, 1e-4);
  const hKe = 1e-6 * Math.max(ke, 1e-4);
  const dCdKa =
    (doseOverVd *
      (evaluateSteadyStateBatemanFactor(ka + hKa, ke, time, tau, tLag) -
        evaluateSteadyStateBatemanFactor(ka - hKa, ke, time, tau, tLag))) /
    (2 * hKa);
  const dCdKe =
    (doseOverVd *
      (evaluateSteadyStateBatemanFactor(ka, ke + hKe, time, tau, tLag) -
        evaluateSteadyStateBatemanFactor(ka, ke - hKe, time, tau, tLag))) /
    (2 * hKe);
  return [factor, dCdKa, dCdKe];
}

/**
 * Exact closed-form steady-state 2-Compartment Extravascular unit response (per doseOverVc = F*D / Vc),
 * smooth across all regimes including confluent limits and wrapped lag carryover.
 */
export function evaluateSteadyStateTwoCompExtravascularUnit(
  k10: number,
  k12: number,
  k21: number,
  ka: number,
  time: number,
  tau: number,
  tLag = 0,
): number {
  if (!(tau > 0) || time < 0) {
    return 0;
  }
  const { alpha, beta, c1, c2 } = deriveTwoCompExtravascularMacro({
    doseOverVc: 1,
    k10,
    k12,
    k21,
    ka,
  });
  return (
    c1 * evaluateSteadyStateBatemanFactor(ka, alpha, time, tau, tLag) +
    c2 * evaluateSteadyStateBatemanFactor(ka, beta, time, tau, tLag)
  );
}

/** Exact time derivative d/dt of evaluateSteadyStateTwoCompExtravascularUnit. */
export function evaluateSteadyStateTwoCompExtravascularTimeDerivative(
  k10: number,
  k12: number,
  k21: number,
  ka: number,
  time: number,
  tau: number,
  tLag = 0,
): number {
  if (!(tau > 0) || time < 0) {
    return 0;
  }
  const { alpha, beta, c1, c2 } = deriveTwoCompExtravascularMacro({
    doseOverVc: 1,
    k10,
    k12,
    k21,
    ka,
  });
  return (
    c1 * evaluateSteadyStateBatemanTimeDerivative(ka, alpha, time, tau, tLag) +
    c2 * evaluateSteadyStateBatemanTimeDerivative(ka, beta, time, tau, tLag)
  );
}

/** Analytical peak concentration hint for steady-state 1-Comp Extravascular over [0, tau]. */
export function estimateSteadyStateOneCompEvPeak(
  doseOverVd: number,
  ka: number,
  ke: number,
  tau: number,
): number | null {
  if (!(doseOverVd > 0) || !(ka > 0) || !(ke > 0) || !(tau > 0)) {
    return null;
  }
  const delta = ka - ke;
  let tPeak: number;
  if (Math.abs(delta) > 1e-6 * Math.max(ka, ke)) {
    const ratio = (ka * -Math.expm1(-ke * tau)) / (ke * -Math.expm1(-ka * tau));
    tPeak = ratio > 0 ? Math.log(ratio) / delta : 0.5 * tau;
  } else {
    const lam = 0.5 * (ka + ke);
    const r = steadyStateAccumulationFactor(lam, tau);
    tPeak = 1 / lam - tau * Math.exp(-lam * tau) * r;
  }
  tPeak = Math.max(0, Math.min(tau, tPeak));
  const peak = doseOverVd * evaluateSteadyStateBatemanFactor(ka, ke, tPeak, tau, 0);
  return Number.isFinite(peak) && peak > 0 ? peak : null;
}

/** Deterministic peak concentration hint for steady-state 2-Comp Extravascular over [0, tau]. */
export function estimateSteadyStateTwoCompEvPeak(
  params: TwoCompExtravascularMicroParams,
  tau: number,
): number | null {
  if (!(params.doseOverVc > 0) || !(tau > 0)) {
    return null;
  }
  const evalAt = (t: number) =>
    params.doseOverVc *
    evaluateSteadyStateTwoCompExtravascularUnit(
      params.k10,
      params.k12,
      params.k21,
      params.ka,
      t,
      tau,
      0,
    );

  const gridSteps = 64;
  let bestT = 0;
  let bestC = evalAt(0);
  for (let i = 1; i <= gridSteps; i += 1) {
    const t = (i / gridSteps) * tau;
    const c = evalAt(t);
    if (c > bestC) {
      bestC = c;
      bestT = t;
    }
  }

  let lo = Math.max(0, bestT - tau / gridSteps);
  let hi = Math.min(tau, bestT + tau / gridSteps);
  const phi = 0.5 * (Math.sqrt(5) - 1);
  let x1 = hi - phi * (hi - lo);
  let x2 = lo + phi * (hi - lo);
  let f1 = evalAt(x1);
  let f2 = evalAt(x2);

  for (let iter = 0; iter < 32; iter += 1) {
    if (f1 < f2) {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + phi * (hi - lo);
      f2 = evalAt(x2);
    } else {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - phi * (hi - lo);
      f1 = evalAt(x1);
    }
  }

  const peak = Math.max(bestC, f1, f2);
  return Number.isFinite(peak) && peak > 0 ? peak : null;
}

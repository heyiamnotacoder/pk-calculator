import { areTimesEqual } from '../profile/dosingHistory';
import { evaluateInfusionBasis, evaluateInfusionBasisDerivative } from './linearBasis';

/**
 * Closed-form steady-state accumulation factor R(rate, tau) = 1 / (1 - exp(-rate * tau)).
 * Uses -expm1(-x) for full precision when rate * tau is small.
 */
export function steadyStateAccumulationFactor(rate: number, tau: number): number {
  if (!(rate > 0) || !(tau > 0) || !Number.isFinite(rate) || !Number.isFinite(tau)) {
    return 1;
  }
  const x = rate * tau;
  const denom = -Math.expm1(-x);
  return denom > 0 ? 1 / denom : 1 / x;
}

/** Exact partial derivative dR/d(rate) = -tau * exp(-rate * tau) / (1 - exp(-rate * tau))^2. */
export function steadyStateAccumulationFactorDerivative(rate: number, tau: number): number {
  if (!(rate > 0) || !(tau > 0) || !Number.isFinite(rate) || !Number.isFinite(tau)) {
    return 0;
  }
  const r = steadyStateAccumulationFactor(rate, tau);
  return -tau * Math.exp(-rate * tau) * r * r;
}

/**
 * Back-scale a steady-state exponential intercept A_ss (from Stage 1 Feathering on [0, tau])
 * to the exact single-dose intercept: A = A_ss * (1 - exp(-rate * tau)).
 */
export function backScaleSteadyStateIntercept(
  ssIntercept: number,
  rate: number,
  tau: number,
): number {
  if (!(rate > 0) || !(tau > 0) || !Number.isFinite(rate) || !Number.isFinite(tau)) {
    return ssIntercept;
  }
  return ssIntercept * -Math.expm1(-rate * tau);
}

/**
 * Exact periodic exponential basis f(rate, t, tau) = exp(-rate * t_eff) / (1 - exp(-rate * tau)).
 * When treatZeroAsTrough is true (IV Bolus steady-state Observation or curve at t = 0),
 * t = 0 evaluates strictly as the pre-dose trough C_ss(0^-) = C_ss(tau) by setting t_eff = tau.
 */
export function steadyStateExpBasis(
  rate: number,
  time: number,
  tau: number,
  treatZeroAsTrough = false,
): number {
  if (!(rate > 0) || !(tau > 0) || time < 0) {
    return 0;
  }
  const tEff = treatZeroAsTrough && areTimesEqual(time, 0) ? tau : time;
  return Math.exp(-rate * tEff) * steadyStateAccumulationFactor(rate, tau);
}

/** Exact partial derivative d/d(rate) of steadyStateExpBasis(rate, time, tau, treatZeroAsTrough). */
export function steadyStateExpBasisDerivative(
  rate: number,
  time: number,
  tau: number,
  treatZeroAsTrough = false,
): number {
  if (!(rate > 0) || !(tau > 0) || time < 0) {
    return 0;
  }
  const tEff = treatZeroAsTrough && areTimesEqual(time, 0) ? tau : time;
  const r = steadyStateAccumulationFactor(rate, tau);
  const f = Math.exp(-rate * tEff) * r;
  return -f * (tEff + tau * Math.exp(-rate * tau) * r);
}

/**
 * Exact closed-form steady-state zero-order IV Infusion basis per bolus-equivalent intercept A = D/V.
 * Continuous across [0, tau] with exact periodicity g_ss(0) = g_ss(tau), supporting both
 * standard intermittent infusions (T_inf <= tau) and overlapping infusions (T_inf > tau).
 */
export function evaluateSteadyStateInfusionBasis(
  rate: number,
  time: number,
  tInf: number,
  tau: number,
): number {
  if (!(rate > 0) || !(tInf > 0) || !(tau > 0) || time < 0) {
    return 0;
  }

  if (tInf <= tau + 1e-12) {
    const tInfClamped = Math.min(tInf, tau);
    if (time >= tInfClamped - 1e-12) {
      return (
        evaluateInfusionBasis(rate, time, tInfClamped) * steadyStateAccumulationFactor(rate, tau)
      );
    }
    const current = evaluateInfusionBasis(rate, time, tInfClamped);
    const finishedAtEnd = evaluateInfusionBasis(rate, tInfClamped, tInfClamped);
    const carryover =
      finishedAtEnd * steadyStateExpBasis(rate, time + tau - tInfClamped, tau, false);
    return current + carryover;
  }

  // Exact O(1) closed form for overlapping infusions (T_inf > tau)
  const kDone = Math.max(0, Math.ceil((tInf - time - 1e-12) / tau));
  let activeSum = 0;
  if (kDone > 0) {
    const xTau = rate * tau;
    if (xTau > 1e-7) {
      const geom = -Math.expm1(-rate * kDone * tau) / -Math.expm1(-xTau);
      activeSum = (kDone - Math.exp(-rate * time) * geom) / (rate * tInf);
    } else {
      for (let k = 0; k < kDone; k += 1) {
        activeSum += evaluateInfusionBasis(rate, time + k * tau, tInf);
      }
    }
  }
  const finishedTail =
    evaluateInfusionBasis(rate, tInf, tInf) *
    steadyStateExpBasis(rate, time + kDone * tau - tInf, tau, false);
  return activeSum + finishedTail;
}

/** Exact partial derivative d/d(rate) of evaluateSteadyStateInfusionBasis. */
export function evaluateSteadyStateInfusionBasisDerivative(
  rate: number,
  time: number,
  tInf: number,
  tau: number,
): number {
  if (!(rate > 0) || !(tInf > 0) || !(tau > 0) || time < 0) {
    return 0;
  }

  if (tInf <= tau + 1e-12) {
    const tInfClamped = Math.min(tInf, tau);
    if (time >= tInfClamped - 1e-12) {
      const g = evaluateInfusionBasis(rate, time, tInfClamped);
      const dg = evaluateInfusionBasisDerivative(rate, time, tInfClamped);
      const r = steadyStateAccumulationFactor(rate, tau);
      const dr = steadyStateAccumulationFactorDerivative(rate, tau);
      return dg * r + g * dr;
    }
    const dgCurrent = evaluateInfusionBasisDerivative(rate, time, tInfClamped);
    const gEnd = evaluateInfusionBasis(rate, tInfClamped, tInfClamped);
    const dgEnd = evaluateInfusionBasisDerivative(rate, tInfClamped, tInfClamped);
    const dtCarry = time + tau - tInfClamped;
    const carryExp = steadyStateExpBasis(rate, dtCarry, tau, false);
    const dCarryExp = steadyStateExpBasisDerivative(rate, dtCarry, tau, false);
    return dgCurrent + dgEnd * carryExp + gEnd * dCarryExp;
  }

  const h = 1e-6 * Math.max(rate, 1e-4);
  return (
    (evaluateSteadyStateInfusionBasis(rate + h, time, tInf, tau) -
      evaluateSteadyStateInfusionBasis(rate - h, time, tInf, tau)) /
    (2 * h)
  );
}

/** Dispatch zero-order IV Infusion basis between single-dose (tau = null) and Steady-State Interval. */
export function evaluateInfusionBasisForInterval(
  rate: number,
  time: number,
  tInf: number,
  tau: number | null,
): number {
  return tau !== null
    ? evaluateSteadyStateInfusionBasis(rate, time, tInf, tau)
    : evaluateInfusionBasis(rate, time, tInf);
}

/** Dispatch d/d(rate) of the zero-order IV Infusion basis between single-dose and Steady-State Interval. */
export function evaluateInfusionBasisDerivativeForInterval(
  rate: number,
  time: number,
  tInf: number,
  tau: number | null,
): number {
  return tau !== null
    ? evaluateSteadyStateInfusionBasisDerivative(rate, time, tInf, tau)
    : evaluateInfusionBasisDerivative(rate, time, tInf);
}

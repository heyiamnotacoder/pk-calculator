import {
  deriveTwoCompExtravascularMacro,
  evaluateTwoCompExtravascularUnit,
} from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
import { estimateWeightedLinearScale } from '../fitting/levenbergMarquardt';
import { summarizeTrajectoryPeak } from '../modelIdentification/routeInference';
import {
  backScaleSteadyStateIntercept,
  evaluateSteadyStateTwoCompExtravascularUnit,
} from '../kinetics/steadyStateMath';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import { resolveValidSteadyStateInterval } from '../core/types';

export type TwoCompExtravascularMicroSeed = readonly [number, number, number, number, number];

export function buildExtravascularTwoCompSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
  readonly steadyStateIntervalHours?: number | null;
}): readonly TwoCompExtravascularMicroSeed[] {
  const { activePoints, feathering, sqrtWeights, flipFlop, steadyStateIntervalHours = null } = args;
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);
  const seeds: TwoCompExtravascularMicroSeed[] = [];

  const pushMicroSeed = (k10: number, k12: number, k21: number, ka: number) => {
    const cK10 = Math.max(k10, 1e-4);
    const cK12 = Math.max(k12, 1e-4);
    const cK21 = Math.max(k21, 1e-4);
    const cKa = Math.max(ka, 1e-4);
    if (
      !Number.isFinite(cK10) ||
      !Number.isFinite(cK12) ||
      !Number.isFinite(cK21) ||
      !Number.isFinite(cKa)
    ) {
      return;
    }
    const s0 = estimateWeightedLinearScale(
      activePoints,
      (t) =>
        tau !== null
          ? evaluateSteadyStateTwoCompExtravascularUnit(cK10, cK12, cK21, cKa, t, tau)
          : evaluateTwoCompExtravascularUnit(cK10, cK12, cK21, cKa, t),
      sqrtWeights,
    );
    if (Number.isFinite(s0) && s0 > 0) {
      seeds.push([s0, cK10, cK12, cK21, cKa]);
    }
  };

  const pushFromHybrid = (alphaRaw: number, betaRaw: number, c1Raw: number, kaRaw: number) => {
    const beta = Math.max(betaRaw, 1e-4);
    const alpha = Math.max(alphaRaw, beta * 1.2);
    const c1 = Math.min(0.92, Math.max(0.08, c1Raw));
    const k21 = beta + (1 - c1) * (alpha - beta);
    const k10 = (alpha * beta) / k21;
    const k12 = alpha + beta - k21 - k10;
    if (k10 > 0 && k12 > 0 && k21 > 0) {
      pushMicroSeed(k10, k12, k21, kaRaw);
    }
  };

  // Seed 1: Stage 1 double Feathering algebraic micro-parameter inversion (back-scaled at steady state)
  if (
    feathering.status === 'valid-2comp-absorption' &&
    feathering.terminalLineBase &&
    feathering.distributionLineBase &&
    feathering.absorptionLineBase
  ) {
    const alpha = feathering.distributionLineBase.rate;
    const beta = feathering.terminalLineBase.rate;
    const ka = feathering.absorptionLineBase.rate;
    const A =
      tau !== null
        ? backScaleSteadyStateIntercept(feathering.distributionLineBase.intercept, alpha, tau)
        : feathering.distributionLineBase.intercept;
    const B =
      tau !== null
        ? backScaleSteadyStateIntercept(feathering.terminalLineBase.intercept, beta, tau)
        : feathering.terminalLineBase.intercept;
    const denom = A * (ka - alpha) + B * (ka - beta);
    const numer = A * beta * (ka - alpha) + B * alpha * (ka - beta);
    if (denom > 0 && numer > 0) {
      const k21 = numer / denom;
      if (k21 > beta * 1.02 && k21 < alpha * 0.98) {
        const k10 = (alpha * beta) / k21;
        const k12 = alpha + beta - k21 - k10;
        if (k10 > 0 && k12 > 0) {
          pushMicroSeed(k10, k12, k21, ka);
        }
      }
    }
    const c1Est =
      A > 0 && B > 0 && ka > alpha
        ? (A * (ka - alpha)) / (A * (ka - alpha) + B * (ka - beta))
        : 0.65;
    pushFromHybrid(alpha, beta, c1Est, ka);
  }

  // Deterministic micro-parameter multi-seed fallback grid (zero randomness)
  const baseBeta = feathering.terminalLineBase?.rate ?? feathering.oneCompInitialBase?.alpha ?? 0.08;
  const { tMaxBase } = summarizeTrajectoryPeak(activePoints);
  const approxKa = tMaxBase > 0 ? Math.max(baseBeta * 6, 2.0 / tMaxBase) : baseBeta * 12;

  pushFromHybrid(baseBeta * 6, baseBeta, 0.65, Math.max(approxKa, baseBeta * 15));
  pushFromHybrid(baseBeta * 14, baseBeta * 0.9, 0.75, Math.max(approxKa * 1.5, baseBeta * 35));
  pushFromHybrid(baseBeta * 3.5, baseBeta * 0.95, 0.55, Math.max(approxKa * 0.85, baseBeta * 8));
  pushFromHybrid(
    tMaxBase > 0 ? Math.max(baseBeta * 3, 1.0 / tMaxBase) : baseBeta * 5,
    baseBeta,
    0.7,
    tMaxBase > 0 ? Math.max(baseBeta * 6, 2.2 / tMaxBase) : baseBeta * 12,
  );
  pushFromHybrid(
    tMaxBase > 0 ? Math.max(baseBeta * 5, 1.4 / tMaxBase) : baseBeta * 10,
    baseBeta * 0.75,
    0.8,
    tMaxBase > 0 ? Math.max(baseBeta * 10, 3.5 / tMaxBase) : baseBeta * 24,
  );

  if (flipFlop) {
    pushFromHybrid(baseBeta * 12, baseBeta * 3, 0.65, baseBeta);
    pushFromHybrid(baseBeta * 8, baseBeta * 2.2, 0.5, baseBeta * 0.9);
  }

  return seeds;
}

function rebuildMicroParamsFromRates(
  laplaceScale: number,
  k21: number,
  newAlpha: number,
  newBeta: number,
  newKa: number,
): TwoCompExtravascularMicroSeed | null {
  const newK10 = (newAlpha * newBeta) / k21;
  const newK12 = newAlpha + newBeta - k21 - newK10;
  const newS0 = laplaceScale / newKa;
  return newS0 > 0 && newK10 > 0 && newK12 > 0 && newKa > 0
    ? [newS0, newK10, newK12, k21, newKa]
    : null;
}

/**
 * Exact algebraic branch canonicalization preserving C(t) identically:
 * In standard mode, maps alias branches (α > ka > β) onto the canonical standard branch (ka > α > β)
 * whenever the Laplace numerator zero k21 lies strictly between the two disposition poles (r2 > k21 > r3).
 * In flip-flop mode, maps onto (ka < β < α) whenever r1 > k21 > r2.
 */
export function canonicalizeTwoCompExtravascularBranch(
  params: TwoCompExtravascularMicroSeed,
  flipFlop: boolean,
): { readonly params: TwoCompExtravascularMicroSeed; readonly swapped: boolean } {
  const [s0, k10, k12, k21, ka] = params;
  const { alpha, beta } = deriveTwoCompExtravascularMacro({ doseOverVc: s0, k10, k12, k21, ka });
  const rates = [alpha, beta, ka].sort((a, b) => b - a);
  const r1 = rates[0]!;
  const r2 = rates[1]!;
  const r3 = rates[2]!;
  const laplaceScale = s0 * ka;

  if (!flipFlop && ka < alpha - 1e-9 && r2 > k21 && k21 > r3) {
    const rebuilt = rebuildMicroParamsFromRates(laplaceScale, k21, r2, r3, r1);
    if (rebuilt) {
      return { params: rebuilt, swapped: true };
    }
  }

  if (flipFlop && ka > beta + 1e-9 && r1 > k21 && k21 > r2) {
    const rebuilt = rebuildMicroParamsFromRates(laplaceScale, k21, r1, r2, r3);
    if (rebuilt) {
      return { params: rebuilt, swapped: true };
    }
  }

  return { params, swapped: false };
}

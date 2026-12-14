import { buildCompleteParameterList, createEstimateBuilder } from '../compartmental/compartmentalParams';
import {
  COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD,
  COLLAPSED_RATE_RATIO_THRESHOLD,
} from '../compartmental/compartmentalTypes';
import { type CovarianceAnalysis, type ParameterEstimate } from '../fitting/parameterUncertainty';
import { type DerivedDisplayUnits } from '../core/types';

export type ThreeCompMacroTuple = readonly [number, number, number, number, number, number];

export interface ThreeCompMicroRates {
  readonly k10: number;
  readonly k12: number;
  readonly k21: number;
  readonly k13: number;
  readonly k31: number;
  readonly a1: number;
  readonly a0: number;
}

export interface ThreeCompMacroResult {
  readonly A: number;
  readonly alpha: number;
  readonly B: number;
  readonly beta: number;
  readonly C: number;
  readonly gamma: number;
}

/**
 * Exact algebraic macro-to-micro inversion for a 3-compartment mammillary linear model
 * with canonical ordering α > β > γ > 0 and k21 > k31 > 0.
 */
export function deriveThreeCompMicroFromMacro(
  A: number,
  alpha: number,
  B: number,
  beta: number,
  C: number,
  gamma: number,
): ThreeCompMicroRates | null {
  if (
    !(A > 0) ||
    !(B > 0) ||
    !(C > 0) ||
    !(alpha > beta) ||
    !(beta > gamma) ||
    !(gamma > 0) ||
    !Number.isFinite(A) ||
    !Number.isFinite(B) ||
    !Number.isFinite(C) ||
    !Number.isFinite(alpha) ||
    !Number.isFinite(beta) ||
    !Number.isFinite(gamma)
  ) {
    return null;
  }

  const c0 = A + B + C;
  const a1 = (A * (beta + gamma) + B * (alpha + gamma) + C * (alpha + beta)) / c0;
  const a0 = (A * beta * gamma + B * alpha * gamma + C * alpha * beta) / c0;
  const disc = a1 * a1 - 4 * a0;
  if (!(disc > 0) || !(a0 > 0) || !Number.isFinite(disc)) {
    return null;
  }

  const sqrtDisc = Math.sqrt(disc);
  const k21 = 0.5 * (a1 + sqrtDisc);
  const k31 = a0 / k21;
  const span = k21 - k31;
  if (!(k21 > 0) || !(k31 > 0) || !(span > 0)) {
    return null;
  }

  const k10 = (alpha * beta * gamma) / a0;
  // Cancellation-free factored form from det(sI - M) evaluated at s = -k21 and s = -k31
  const k12 = ((alpha - k21) * (k21 - beta) * (k21 - gamma)) / (k21 * span);
  const k13 = ((alpha - k31) * (beta - k31) * (k31 - gamma)) / (k31 * span);

  if (
    !(k10 > 0) ||
    !(k12 > 0) ||
    !(k13 > 0) ||
    !Number.isFinite(k10) ||
    !Number.isFinite(k12) ||
    !Number.isFinite(k13)
  ) {
    return null;
  }

  return { k10, k12, k21, k13, k31, a1, a0 };
}

/**
 * Solve the characteristic cubic λ³ − S₁λ² + S₂λ − S₃ = 0 of a 3-compartment mammillary
 * rate matrix via Vieta's trigonometric formula, returning sorted real positive eigenvalues α > β > γ > 0.
 */
export function solveMammillaryEigenvalues(
  micro: Pick<ThreeCompMicroRates, 'k10' | 'k12' | 'k21' | 'k13' | 'k31'>,
): readonly [number, number, number] | null {
  const { k10, k12, k21, k13, k31 } = micro;
  if (
    !(k10 > 0) ||
    !(k12 > 0) ||
    !(k21 > 0) ||
    !(k13 > 0) ||
    !(k31 > 0) ||
    !Number.isFinite(k10) ||
    !Number.isFinite(k12) ||
    !Number.isFinite(k21) ||
    !Number.isFinite(k13) ||
    !Number.isFinite(k31)
  ) {
    return null;
  }

  const s1 = k10 + k12 + k13 + k21 + k31;
  const s2 = k10 * (k21 + k31) + k21 * k31 + k12 * k31 + k13 * k21;
  const s3 = k10 * k21 * k31;

  const p = s2 - (s1 * s1) / 3;
  const q = -(2 * s1 * s1 * s1) / 27 + (s1 * s2) / 3 - s3;
  if (!(p < 0) || !Number.isFinite(p) || !Number.isFinite(q)) {
    return null;
  }

  const r = Math.sqrt(-p / 3);
  const rCubed = r * r * r;
  if (!(rCubed > 0) || !Number.isFinite(rCubed)) {
    return null;
  }

  const rawCos = -q / (2 * rCubed);
  if (!Number.isFinite(rawCos) || Math.abs(rawCos) > 1 + 1e-9) {
    return null;
  }
  const phi = Math.acos(Math.max(-1, Math.min(1, rawCos))) / 3;
  const shift = s1 / 3;
  const twoPiOver3 = (2 * Math.PI) / 3;

  const roots = [
    shift + 2 * r * Math.cos(phi),
    shift + 2 * r * Math.cos(phi - twoPiOver3),
    shift + 2 * r * Math.cos(phi - 2 * twoPiOver3),
  ].sort((a, b) => b - a);

  const [alpha, beta, gamma] = [roots[0]!, roots[1]!, roots[2]!];
  if (
    !Number.isFinite(alpha) ||
    !Number.isFinite(beta) ||
    !Number.isFinite(gamma) ||
    !(alpha > beta) ||
    !(beta > gamma) ||
    !(gamma > 0)
  ) {
    return null;
  }
  return [alpha, beta, gamma];
}

/**
 * Exact micro-to-macro forward conversion for a 3-compartment mammillary IV bolus model.
 * Used for deterministic micro-parameter fallback seeding and round-trip verification.
 */
export function deriveThreeCompMacroFromMicro(args: {
  readonly doseOverVc: number;
  readonly k10: number;
  readonly k12: number;
  readonly k21: number;
  readonly k13: number;
  readonly k31: number;
}): ThreeCompMacroResult | null {
  const { doseOverVc, k10, k12, k21, k13, k31 } = args;
  if (!(doseOverVc > 0) || !Number.isFinite(doseOverVc)) {
    return null;
  }
  const eigenvalues = solveMammillaryEigenvalues({ k10, k12, k21, k13, k31 });
  if (!eigenvalues) {
    return null;
  }
  const [alpha, beta, gamma] = eigenvalues;
  const A = (doseOverVc * (k21 - alpha) * (k31 - alpha)) / ((beta - alpha) * (gamma - alpha));
  const B = (doseOverVc * (k21 - beta) * (k31 - beta)) / ((alpha - beta) * (gamma - beta));
  const C = (doseOverVc * (k21 - gamma) * (k31 - gamma)) / ((alpha - gamma) * (beta - gamma));

  if (
    !(A > 0) ||
    !(B > 0) ||
    !(C > 0) ||
    !Number.isFinite(A) ||
    !Number.isFinite(B) ||
    !Number.isFinite(C)
  ) {
    return null;
  }
  return { A, alpha, B, beta, C, gamma };
}

/** Sort 3 exponential phases strictly into canonical descending rate order α ≥ β ≥ γ. */
export function sortThreeCompMacro(
  params: ThreeCompMacroTuple,
): ThreeCompMacroResult {
  const pairs = [
    { amp: params[0], rate: params[1] },
    { amp: params[2], rate: params[3] },
    { amp: params[4], rate: params[5] },
  ].sort((x, y) => y.rate - x.rate);
  return {
    A: pairs[0]!.amp,
    alpha: pairs[0]!.rate,
    B: pairs[1]!.amp,
    beta: pairs[1]!.rate,
    C: pairs[2]!.amp,
    gamma: pairs[2]!.rate,
  };
}

/**
 * Build complete delta-method ParameterEstimate list for 3-Compartment Linear IV models
 * (Bolus and Infusion share identical bolus-equivalent macro -> micro -> physiological maps).
 */
export function buildThreeCompIvParameterList(args: {
  readonly A: number;
  readonly alpha: number;
  readonly B: number;
  readonly beta: number;
  readonly C: number;
  readonly gamma: number;
  readonly effectiveDoseMg: number;
  readonly aName: string;
  readonly bName: string;
  readonly cName: string;
  readonly displayUnits: DerivedDisplayUnits;
  readonly covAnalysis: CovarianceAnalysis;
}): readonly ParameterEstimate[] {
  const {
    A,
    alpha,
    B,
    beta,
    C,
    gamma,
    effectiveDoseMg,
    aName,
    bName,
    cName,
    displayUnits: du,
    covAnalysis,
  } = args;

  const est = createEstimateBuilder([A, alpha, B, beta, C, gamma], covAnalysis);
  const microOf = (p: readonly number[]) =>
    deriveThreeCompMicroFromMacro(p[0]!, p[1]!, p[2]!, p[3]!, p[4]!, p[5]!);

  const calcK10 = (p: readonly number[]) => microOf(p)?.k10 ?? Number.NaN;
  const calcK12 = (p: readonly number[]) => microOf(p)?.k12 ?? Number.NaN;
  const calcK21 = (p: readonly number[]) => microOf(p)?.k21 ?? Number.NaN;
  const calcK13 = (p: readonly number[]) => microOf(p)?.k13 ?? Number.NaN;
  const calcK31 = (p: readonly number[]) => microOf(p)?.k31 ?? Number.NaN;

  const calcVc = (p: readonly number[]) => effectiveDoseMg / (p[0]! + p[2]! + p[4]!);
  const calcCl = (p: readonly number[]) =>
    effectiveDoseMg / (p[0]! / p[1]! + p[2]! / p[3]! + p[4]! / p[5]!);
  const calcQ2 = (p: readonly number[]) => calcVc(p) * calcK12(p);
  const calcQ3 = (p: readonly number[]) => calcVc(p) * calcK13(p);
  const calcV2 = (p: readonly number[]) => calcVc(p) * (calcK12(p) / calcK21(p));
  const calcV3 = (p: readonly number[]) => calcVc(p) * (calcK13(p) / calcK31(p));
  const calcVdGamma = (p: readonly number[]) => calcCl(p) / p[5]!;
  const calcVss = (p: readonly number[]) => calcVc(p) + calcV2(p) + calcV3(p);

  const cU = du.concentration.label;
  const rU = du.rateConstant.label;
  const clU = du.clearance.label;
  const vU = du.volume.label;
  const hlU = du.halfLife.label;

  return buildCompleteParameterList(du, [
    est('A', 'A', aName, cU, du.concentration.fromBase, (p) => p[0]!),
    est('B', 'B', bName, cU, du.concentration.fromBase, (p) => p[2]!),
    est('C', 'C', cName, cU, du.concentration.fromBase, (p) => p[4]!),
    est('alpha', 'α', 'Rapid distribution rate constant', rU, du.rateConstant.fromBase, (p) => p[1]!),
    est('beta', 'β', 'Intermediate distribution rate constant', rU, du.rateConstant.fromBase, (p) => p[3]!),
    est('gamma', 'γ', 'Terminal rate constant', rU, du.rateConstant.fromBase, (p) => p[5]!),
    est('k10', 'k₁₀', 'Elimination rate constant', rU, du.rateConstant.fromBase, calcK10),
    est('k12', 'k₁₂', 'Central-to-shallow peripheral rate', rU, du.rateConstant.fromBase, calcK12),
    est('k21', 'k₂₁', 'Shallow peripheral-to-central rate', rU, du.rateConstant.fromBase, calcK21),
    est('k13', 'k₁₃', 'Central-to-deep peripheral rate', rU, du.rateConstant.fromBase, calcK13),
    est('k31', 'k₃₁', 'Deep peripheral-to-central rate', rU, du.rateConstant.fromBase, calcK31),
    est('cl', 'CL', 'Systemic clearance', clU, du.clearance.fromBase, calcCl),
    est('q2', 'Q₂', 'Shallow intercompartmental clearance', clU, du.clearance.fromBase, calcQ2),
    est('q3', 'Q₃', 'Deep intercompartmental clearance', clU, du.clearance.fromBase, calcQ3),
    est('vc', 'Vc', 'Central volume', vU, du.volume.fromBase, calcVc),
    est('v2', 'V₂', 'Shallow peripheral volume', vU, du.volume.fromBase, calcV2),
    est('v3', 'V₃', 'Deep peripheral volume', vU, du.volume.fromBase, calcV3),
    est('vd', 'Vd,γ', 'Terminal volume (Vd,γ)', vU, du.volume.fromBase, calcVdGamma),
    est('vss', 'Vss', 'Steady-state volume', vU, du.volume.fromBase, calcVss),
    est('tHalfAlpha', 't½,α', 'Rapid distribution half-life', hlU, du.halfLife.fromBase, (p) => Math.LN2 / p[1]!),
    est('tHalfBeta', 't½,β', 'Intermediate distribution half-life', hlU, du.halfLife.fromBase, (p) => Math.LN2 / p[3]!),
    est('tHalfGamma', 't½,γ', 'Terminal half-life', hlU, du.halfLife.fromBase, (p) => Math.LN2 / p[5]!),
  ]);
}

/**
 * ADR-0007 identifiability guardrails for 3-Compartment Linear IV models:
 * Enforces phase rate separation (α/β and β/γ ≥ 1.25), non-degenerate phase amplitudes (≥ 1%),
 * strictly positive micro-constants (k10, k12, k21, k13, k31 > 0), strictly positive physiological
 * parameters (CL, Vc, Q2, V2, Q3, V3 > 0), and real positive eigenvalues of the mammillary rate matrix.
 */
export function detectThreeCompIvCollapsedPhase(args: {
  readonly A: number;
  readonly alpha: number;
  readonly B: number;
  readonly beta: number;
  readonly C: number;
  readonly gamma: number;
  readonly effectiveDoseMg: number;
}): string | null {
  const { A, alpha, B, beta, C, gamma, effectiveDoseMg } = args;
  const c0 = A + B + C;
  if (!(A > 0) || !(B > 0) || !(C > 0) || !(alpha > 0) || !(beta > 0) || !(gamma > 0) || !(c0 > 0)) {
    return 'Non-positive tri-exponential macro constants detected; 3-Compartment parameters are not identifiable.';
  }

  const alphaBetaRatio = alpha / beta;
  if (alphaBetaRatio < COLLAPSED_RATE_RATIO_THRESHOLD) {
    return `Collapsed rapid/intermediate phases detected (α/β = ${alphaBetaRatio.toFixed(2)} < ${COLLAPSED_RATE_RATIO_THRESHOLD}); rapid and intermediate distribution phases are not separable.`;
  }

  const betaGammaRatio = beta / gamma;
  if (betaGammaRatio < COLLAPSED_RATE_RATIO_THRESHOLD) {
    return `Collapsed intermediate/terminal phases detected (β/γ = ${betaGammaRatio.toFixed(2)} < ${COLLAPSED_RATE_RATIO_THRESHOLD}); intermediate and terminal phases are not separable.`;
  }

  const minAmplitudeFraction = Math.min(A, B, C) / c0;
  if (minAmplitudeFraction < COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD) {
    return `Degenerate minor exponential amplitude (${(minAmplitudeFraction * 100).toFixed(2)}% of C₀ < 1%); curve collapses toward lower-order compartmental kinetics.`;
  }

  const micro = deriveThreeCompMicroFromMacro(A, alpha, B, beta, C, gamma);
  if (!micro) {
    return 'Non-positive mammillary micro-constants detected; 3-Compartment physiological realization is invalid.';
  }

  const vc = effectiveDoseMg / c0;
  const cl = effectiveDoseMg / (A / alpha + B / beta + C / gamma);
  const q2 = vc * micro.k12;
  const v2 = vc * (micro.k12 / micro.k21);
  const q3 = vc * micro.k13;
  const v3 = vc * (micro.k13 / micro.k31);
  if (
    !(cl > 0) ||
    !(vc > 0) ||
    !(q2 > 0) ||
    !(v2 > 0) ||
    !(q3 > 0) ||
    !(v3 > 0) ||
    !Number.isFinite(cl) ||
    !Number.isFinite(vc) ||
    !Number.isFinite(q2) ||
    !Number.isFinite(v2) ||
    !Number.isFinite(q3) ||
    !Number.isFinite(v3)
  ) {
    return 'Non-positive physiological parameters (CL, Vc, Q₂, V₂, Q₃, V₃) detected; 3-Compartment model is not identifiable.';
  }

  const eigenvalues = solveMammillaryEigenvalues(micro);
  if (!eigenvalues) {
    return 'Mammillary rate matrix failed real positive eigenvalue verification; 3-Compartment model is not identifiable.';
  }

  return null;
}

import { createEstimateBuilder, nullParam } from './compartmentalParams';
import {
  COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD,
  COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD,
  COLLAPSED_RATE_RATIO_THRESHOLD,
  deriveTwoCompExtravascularMacro,
  type TwoCompExtravascularMicroParams,
} from './compartmentalTypes';
import { type CovarianceAnalysis, type ParameterEstimate } from './parameterUncertainty';
import { type DerivedDisplayUnits } from './types';

function macroFromNaturalParams(params: readonly number[]) {
  return deriveTwoCompExtravascularMacro({
    doseOverVc: params[0]!,
    k10: params[1]!,
    k12: params[2]!,
    k21: params[3]!,
    ka: params[4]!,
  });
}

export function buildExtravascularTwoCompParameterList(args: {
  readonly doseOverVc: number;
  readonly k10: number;
  readonly k12: number;
  readonly k21: number;
  readonly ka: number;
  readonly tLag?: number;
  readonly effectiveDoseMg: number;
  readonly apparentParameters: boolean;
  readonly displayUnits: DerivedDisplayUnits;
  readonly covAnalysis: CovarianceAnalysis;
}): readonly ParameterEstimate[] {
  const {
    doseOverVc,
    k10,
    k12,
    k21,
    ka,
    tLag,
    effectiveDoseMg,
    apparentParameters,
    displayUnits: du,
    covAnalysis,
  } = args;

  const naturalParams =
    tLag !== undefined
      ? [doseOverVc, k10, k12, k21, ka, tLag]
      : [doseOverVc, k10, k12, k21, ka];
  const est = createEstimateBuilder(naturalParams, covAnalysis);
  const macro = macroFromNaturalParams(naturalParams);

  const calcVc = ([pS0]: readonly number[]) => effectiveDoseMg / pS0!;
  const calcCl = ([pS0, pK10]: readonly number[]) => (effectiveDoseMg * pK10!) / pS0!;
  const calcQ = ([pS0, , pK12]: readonly number[]) => (effectiveDoseMg * pK12!) / pS0!;
  const calcV2 = ([pS0, , pK12, pK21]: readonly number[]) =>
    (effectiveDoseMg * pK12!) / (pS0! * pK21!);
  const calcVss = (p: readonly number[]) => calcVc(p) + calcV2(p);
  const calcAlpha = (p: readonly number[]) => macroFromNaturalParams(p).alpha;
  const calcBeta = (p: readonly number[]) => macroFromNaturalParams(p).beta;
  const calcVdBeta = (p: readonly number[]) => calcCl(p) / calcBeta(p);

  const cU = du.concentration.label;
  const rU = du.rateConstant.label;
  const tU = du.time.label;
  const clU = du.clearance.label;
  const vU = du.volume.label;
  const vmU = du.vmax.label;
  const hlU = du.halfLife.label;

  return [
    macro.A !== null
      ? est('A', 'A', 'Distribution intercept', cU, du.concentration.fromBase, (p) => {
          const val = macroFromNaturalParams(p).A;
          return val ?? Number.NaN;
        })
      : nullParam('A', 'A', 'Distribution intercept', cU, du.concentration.fromBase),
    macro.B !== null
      ? est('B', 'B', 'Terminal intercept', cU, du.concentration.fromBase, (p) => {
          const val = macroFromNaturalParams(p).B;
          return val ?? Number.NaN;
        })
      : nullParam('B', 'B', 'Terminal intercept', cU, du.concentration.fromBase),
    est('alpha', 'α', 'Distribution rate constant', rU, du.rateConstant.fromBase, calcAlpha),
    est('beta', 'β', 'Terminal rate constant', rU, du.rateConstant.fromBase, calcBeta),
    est('ka', 'ka', 'Absorption rate constant', rU, du.rateConstant.fromBase, (p) => p[4]!),
    tLag !== undefined
      ? est('tLag', 't_lag', 'Absorption lag time', tU, du.time.fromBase, (p) => p[5]!)
      : nullParam('tLag', 't_lag', 'Absorption lag time', tU, du.time.fromBase),
    est('k10', 'k₁₀', 'Elimination rate constant', rU, du.rateConstant.fromBase, (p) => p[1]!),
    est('k12', 'k₁₂', 'Central-to-peripheral rate', rU, du.rateConstant.fromBase, (p) => p[2]!),
    est('k21', 'k₂₁', 'Peripheral-to-central rate', rU, du.rateConstant.fromBase, (p) => p[3]!),
    nullParam('vmax', 'Vmax', 'Maximum elimination rate', vmU, du.vmax.fromBase),
    nullParam('km', 'Km', 'Michaelis constant', cU, du.concentration.fromBase),
    est(
      'cl',
      apparentParameters ? 'CL/F' : 'CL',
      apparentParameters ? 'Apparent clearance' : 'Systemic clearance',
      clU,
      du.clearance.fromBase,
      calcCl,
    ),
    est(
      'q',
      apparentParameters ? 'Q/F' : 'Q',
      apparentParameters
        ? 'Apparent intercompartmental clearance'
        : 'Intercompartmental clearance',
      clU,
      du.clearance.fromBase,
      calcQ,
    ),
    est(
      'vc',
      apparentParameters ? 'Vc/F' : 'Vc',
      apparentParameters ? 'Apparent central volume' : 'Central volume',
      vU,
      du.volume.fromBase,
      calcVc,
    ),
    est(
      'v2',
      apparentParameters ? 'V₂/F' : 'V₂',
      apparentParameters ? 'Apparent peripheral volume' : 'Peripheral volume',
      vU,
      du.volume.fromBase,
      calcV2,
    ),
    est(
      'vd',
      apparentParameters ? 'Vd,β/F' : 'Vd,β',
      apparentParameters ? 'Apparent terminal volume (Vd,β/F)' : 'Terminal volume (Vd,β)',
      vU,
      du.volume.fromBase,
      calcVdBeta,
    ),
    est(
      'vss',
      apparentParameters ? 'Vss/F' : 'Vss',
      apparentParameters ? 'Apparent steady-state volume' : 'Steady-state volume',
      vU,
      du.volume.fromBase,
      calcVss,
    ),
    est('tHalfKa', 't½,a', 'Absorption half-life', hlU, du.halfLife.fromBase, (p) => Math.LN2 / p[4]!),
    est(
      'tHalfAlpha',
      't½,α',
      'Distribution half-life',
      hlU,
      du.halfLife.fromBase,
      (p) => Math.LN2 / calcAlpha(p),
    ),
    est(
      'tHalfBeta',
      't½,β',
      'Terminal half-life',
      hlU,
      du.halfLife.fromBase,
      (p) => Math.LN2 / calcBeta(p),
    ),
  ];
}

export function detectTwoCompExtravascularCollapsedPhase(
  args: TwoCompExtravascularMicroParams,
): string | null {
  const { doseOverVc, k10, k12, k21, ka } = args;
  if (
    !(doseOverVc > 0) ||
    !(k10 > 0) ||
    !(k12 > 0) ||
    !(k21 > 0) ||
    !(ka > 0) ||
    !Number.isFinite(doseOverVc) ||
    !Number.isFinite(k10) ||
    !Number.isFinite(k12) ||
    !Number.isFinite(k21) ||
    !Number.isFinite(ka)
  ) {
    return 'Non-positive physiological micro-constants detected; 2-Compartment Extravascular parameters are not identifiable.';
  }

  const { alpha, beta, c1, c2 } = deriveTwoCompExtravascularMacro(args);
  const alphaBetaRatio = beta > 0 ? alpha / beta : Number.POSITIVE_INFINITY;
  if (alphaBetaRatio < COLLAPSED_RATE_RATIO_THRESHOLD) {
    return `Collapsed disposition phases detected (α/β = ${alphaBetaRatio.toFixed(2)} < ${COLLAPSED_RATE_RATIO_THRESHOLD}); distribution and elimination phases are not separable.`;
  }

  const minImpulseFraction = Math.min(c1, c2);
  if (minImpulseFraction < COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD) {
    return `Degenerate peripheral disposition contribution (${(minImpulseFraction * 100).toFixed(2)}% < 1%); curve collapses toward 1-Compartment Extravascular kinetics.`;
  }

  const kaAlphaRatio = Math.max(ka, alpha) / Math.min(ka, alpha);
  if (kaAlphaRatio < COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD) {
    return `Absorption and distribution rate constants are nearly identical (ratio = ${kaAlphaRatio.toFixed(2)} < ${COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD}); ka and α are weakly separable.`;
  }

  const kaBetaRatio = Math.max(ka, beta) / Math.min(ka, beta);
  if (kaBetaRatio < COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD) {
    return `Absorption and terminal rate constants are nearly identical (ratio = ${kaBetaRatio.toFixed(2)} < ${COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD}); ka and β are weakly separable.`;
  }

  return null;
}

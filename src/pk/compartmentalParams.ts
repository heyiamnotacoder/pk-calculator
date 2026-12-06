import {
  COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD,
  COLLAPSED_RATE_RATIO_THRESHOLD,
} from './compartmentalTypes';
import {
  buildParameterEstimate,
  type CovarianceAnalysis,
  type ParameterEstimate,
} from './parameterUncertainty';
import { type DerivedDisplayUnits } from './types';

function nullParam(
  key: ParameterEstimate['key'],
  symbol: string,
  name: string,
  unit: string,
  fromBase: (v: number) => number,
): ParameterEstimate {
  return buildParameterEstimate({ key, symbol, name, unit, baseValue: null, fromBase });
}

function createEstimateBuilder(
  naturalParams: readonly number[],
  covAnalysis: CovarianceAnalysis,
) {
  return (
    key: ParameterEstimate['key'],
    symbol: string,
    name: string,
    unit: string,
    fromBase: (v: number) => number,
    evaluateBaseFromParams: (params: readonly number[]) => number,
  ): ParameterEstimate =>
    buildParameterEstimate({
      key,
      symbol,
      name,
      unit,
      baseValue: evaluateBaseFromParams(naturalParams),
      fromBase,
      naturalParams,
      evaluateBaseFromParams,
      covarianceAnalysis: covAnalysis,
    });
}

export function buildOneCompIvParameterList(args: {
  readonly A: number;
  readonly k: number;
  readonly effectiveDoseMg: number;
  readonly interceptName: string;
  readonly displayUnits: DerivedDisplayUnits;
  readonly covAnalysis: CovarianceAnalysis;
}): readonly ParameterEstimate[] {
  const { A, k, effectiveDoseMg, interceptName, displayUnits: du, covAnalysis } = args;
  const est = createEstimateBuilder([A, k], covAnalysis);
  const cU = du.concentration.label;
  const rU = du.rateConstant.label;
  const clU = du.clearance.label;
  const vU = du.volume.label;
  const hlU = du.halfLife.label;

  return [
    est('A', 'A', interceptName, cU, du.concentration.fromBase, ([pA]) => pA!),
    nullParam('B', 'B', 'Terminal intercept', cU, du.concentration.fromBase),
    nullParam('alpha', 'α', 'Distribution rate constant', rU, du.rateConstant.fromBase),
    nullParam('beta', 'β', 'Terminal rate constant', rU, du.rateConstant.fromBase),
    nullParam('ka', 'ka', 'Absorption rate constant', rU, du.rateConstant.fromBase),
    est('k10', 'k₁₀', 'Elimination rate constant', rU, du.rateConstant.fromBase, ([, pK]) => pK!),
    nullParam('k12', 'k₁₂', 'Central-to-peripheral rate', rU, du.rateConstant.fromBase),
    nullParam('k21', 'k₂₁', 'Peripheral-to-central rate', rU, du.rateConstant.fromBase),
    est('cl', 'CL', 'Systemic clearance', clU, du.clearance.fromBase, ([pA, pK]) => (effectiveDoseMg * pK!) / pA!),
    est('vc', 'Vc', 'Central volume', vU, du.volume.fromBase, ([pA]) => effectiveDoseMg / pA!),
    est('vd', 'Vd', 'Volume of distribution', vU, du.volume.fromBase, ([pA]) => effectiveDoseMg / pA!),
    est('vss', 'Vss', 'Steady-state volume', vU, du.volume.fromBase, ([pA]) => effectiveDoseMg / pA!),
    nullParam('tHalfKa', 't½,a', 'Absorption half-life', hlU, du.halfLife.fromBase),
    nullParam('tHalfAlpha', 't½,α', 'Distribution half-life', hlU, du.halfLife.fromBase),
    est('tHalfBeta', 't½', 'Elimination half-life', hlU, du.halfLife.fromBase, ([, pK]) => Math.LN2 / pK!),
  ];
}

export function buildTwoCompIvParameterList(args: {
  readonly A: number;
  readonly alpha: number;
  readonly B: number;
  readonly beta: number;
  readonly effectiveDoseMg: number;
  readonly aName: string;
  readonly bName: string;
  readonly displayUnits: DerivedDisplayUnits;
  readonly covAnalysis: CovarianceAnalysis;
}): readonly ParameterEstimate[] {
  const { A, alpha, B, beta, effectiveDoseMg, aName, bName, displayUnits: du, covAnalysis } = args;
  const est = createEstimateBuilder([A, alpha, B, beta], covAnalysis);

  const calcK21 = ([pA, pAlpha, pB, pBeta]: readonly number[]) =>
    (pA! * pBeta! + pB! * pAlpha!) / (pA! + pB!);
  const calcK10 = (p: readonly number[]) => (p[1]! * p[3]!) / calcK21(p);
  const calcK12 = (p: readonly number[]) => p[1]! + p[3]! - calcK21(p) - calcK10(p);
  const calcCl = ([pA, pAlpha, pB, pBeta]: readonly number[]) =>
    effectiveDoseMg / (pA! / pAlpha! + pB! / pBeta!);
  const calcVc = ([pA, , pB]: readonly number[]) => effectiveDoseMg / (pA! + pB!);
  const calcVd = (p: readonly number[]) => calcCl(p) / p[3]!;
  const calcVss = (p: readonly number[]) => calcVc(p) * (1 + calcK12(p) / calcK21(p));

  const cU = du.concentration.label;
  const rU = du.rateConstant.label;
  const clU = du.clearance.label;
  const vU = du.volume.label;
  const hlU = du.halfLife.label;

  return [
    est('A', 'A', aName, cU, du.concentration.fromBase, ([pA]) => pA!),
    est('B', 'B', bName, cU, du.concentration.fromBase, ([, , pB]) => pB!),
    est('alpha', 'α', 'Distribution rate constant', rU, du.rateConstant.fromBase, ([, pAlpha]) => pAlpha!),
    est('beta', 'β', 'Terminal rate constant', rU, du.rateConstant.fromBase, ([, , , pBeta]) => pBeta!),
    nullParam('ka', 'ka', 'Absorption rate constant', rU, du.rateConstant.fromBase),
    est('k10', 'k₁₀', 'Elimination rate constant', rU, du.rateConstant.fromBase, calcK10),
    est('k12', 'k₁₂', 'Central-to-peripheral rate', rU, du.rateConstant.fromBase, calcK12),
    est('k21', 'k₂₁', 'Peripheral-to-central rate', rU, du.rateConstant.fromBase, calcK21),
    est('cl', 'CL', 'Systemic clearance', clU, du.clearance.fromBase, calcCl),
    est('vc', 'Vc', 'Central volume', vU, du.volume.fromBase, calcVc),
    est('vd', 'Vd', 'Terminal volume (Vd,β)', vU, du.volume.fromBase, calcVd),
    est('vss', 'Vss', 'Steady-state volume', vU, du.volume.fromBase, calcVss),
    nullParam('tHalfKa', 't½,a', 'Absorption half-life', hlU, du.halfLife.fromBase),
    est('tHalfAlpha', 't½,α', 'Distribution half-life', hlU, du.halfLife.fromBase, ([, pAlpha]) => Math.LN2 / pAlpha!),
    est('tHalfBeta', 't½,β', 'Terminal half-life', hlU, du.halfLife.fromBase, ([, , , pBeta]) => Math.LN2 / pBeta!),
  ];
}

export function buildExtravascularOneCompParameterList(args: {
  readonly doseOverVd: number;
  readonly ka: number;
  readonly ke: number;
  readonly effectiveDoseMg: number;
  readonly apparentParameters: boolean;
  readonly displayUnits: DerivedDisplayUnits;
  readonly covAnalysis: CovarianceAnalysis;
}): readonly ParameterEstimate[] {
  const {
    doseOverVd,
    ka,
    ke,
    effectiveDoseMg,
    apparentParameters,
    displayUnits: du,
    covAnalysis,
  } = args;
  const est = createEstimateBuilder([doseOverVd, ka, ke], covAnalysis);
  const calcVd = ([pScale]: readonly number[]) => effectiveDoseMg / pScale!;
  const calcCl = ([pScale, , pKe]: readonly number[]) => (effectiveDoseMg * pKe!) / pScale!;

  const cU = du.concentration.label;
  const rU = du.rateConstant.label;
  const clU = du.clearance.label;
  const vU = du.volume.label;
  const hlU = du.halfLife.label;

  return [
    nullParam('A', 'A', 'Intercept', cU, du.concentration.fromBase),
    nullParam('B', 'B', 'Terminal intercept', cU, du.concentration.fromBase),
    nullParam('alpha', 'α', 'Distribution rate constant', rU, du.rateConstant.fromBase),
    nullParam('beta', 'β', 'Terminal rate constant', rU, du.rateConstant.fromBase),
    est('ka', 'ka', 'Absorption rate constant', rU, du.rateConstant.fromBase, ([, pKa]) => pKa!),
    est('k10', 'ke', 'Elimination rate constant', rU, du.rateConstant.fromBase, ([, , pKe]) => pKe!),
    nullParam('k12', 'k₁₂', 'Central-to-peripheral rate', rU, du.rateConstant.fromBase),
    nullParam('k21', 'k₂₁', 'Peripheral-to-central rate', rU, du.rateConstant.fromBase),
    est(
      'cl',
      apparentParameters ? 'CL/F' : 'CL',
      apparentParameters ? 'Apparent clearance' : 'Systemic clearance',
      clU,
      du.clearance.fromBase,
      calcCl,
    ),
    nullParam('vc', 'Vc', 'Central volume', vU, du.volume.fromBase),
    est(
      'vd',
      apparentParameters ? 'Vd/F' : 'Vd',
      apparentParameters ? 'Apparent volume of distribution' : 'Volume of distribution',
      vU,
      du.volume.fromBase,
      calcVd,
    ),
    nullParam('vss', 'Vss', 'Steady-state volume', vU, du.volume.fromBase),
    est('tHalfKa', 't½,a', 'Absorption half-life', hlU, du.halfLife.fromBase, ([, pKa]) => Math.LN2 / pKa!),
    nullParam('tHalfAlpha', 't½,α', 'Distribution half-life', hlU, du.halfLife.fromBase),
    est('tHalfBeta', 't½', 'Elimination half-life', hlU, du.halfLife.fromBase, ([, , pKe]) => Math.LN2 / pKe!),
  ];
}

export function detectTwoCompCollapsedPhase(
  A: number,
  alpha: number,
  B: number,
  beta: number,
): string | null {
  const rateRatio = beta > 0 ? alpha / beta : Infinity;
  const minAmplitudeFraction = Math.min(A, B) / (A + B);
  if (rateRatio < COLLAPSED_RATE_RATIO_THRESHOLD) {
    return `Collapsed exponential phases detected (α/β = ${rateRatio.toFixed(2)} < ${COLLAPSED_RATE_RATIO_THRESHOLD}); distribution and elimination phases are not separable.`;
  }
  if (minAmplitudeFraction < COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD) {
    return `Degenerate minor phase amplitude (${(minAmplitudeFraction * 100).toFixed(2)}% of C₀ < 1%); curve collapses toward 1-Compartment kinetics.`;
  }
  return null;
}

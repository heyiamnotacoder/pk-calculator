import {
  COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD,
  COLLAPSED_RATE_RATIO_THRESHOLD,
  UNSATURATED_MM_KM_RATIO_THRESHOLD,
} from './compartmentalTypes';
import {
  buildParameterEstimate,
  type CovarianceAnalysis,
  type ParameterEstimate,
} from './parameterUncertainty';
import { type DerivedDisplayUnits } from './types';

export function nullParam(
  key: ParameterEstimate['key'],
  symbol: string,
  name: string,
  unit: string,
  fromBase: (v: number) => number,
): ParameterEstimate {
  return buildParameterEstimate({ key, symbol, name, unit, baseValue: null, fromBase });
}

export function createEstimateBuilder(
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
  const tU = du.time.label;
  const clU = du.clearance.label;
  const vU = du.volume.label;
  const vmU = du.vmax.label;
  const hlU = du.halfLife.label;

  return [
    est('A', 'A', interceptName, cU, du.concentration.fromBase, ([pA]) => pA!),
    nullParam('B', 'B', 'Terminal intercept', cU, du.concentration.fromBase),
    nullParam('alpha', 'α', 'Distribution rate constant', rU, du.rateConstant.fromBase),
    nullParam('beta', 'β', 'Terminal rate constant', rU, du.rateConstant.fromBase),
    nullParam('ka', 'ka', 'Absorption rate constant', rU, du.rateConstant.fromBase),
    nullParam('tLag', 't_lag', 'Absorption lag time', tU, du.time.fromBase),
    est('k10', 'k₁₀', 'Elimination rate constant', rU, du.rateConstant.fromBase, ([, pK]) => pK!),
    nullParam('k12', 'k₁₂', 'Central-to-peripheral rate', rU, du.rateConstant.fromBase),
    nullParam('k21', 'k₂₁', 'Peripheral-to-central rate', rU, du.rateConstant.fromBase),
    nullParam('vmax', 'Vmax', 'Maximum elimination rate', vmU, du.vmax.fromBase),
    nullParam('km', 'Km', 'Michaelis constant', cU, du.concentration.fromBase),
    est('cl', 'CL', 'Systemic clearance', clU, du.clearance.fromBase, ([pA, pK]) => (effectiveDoseMg * pK!) / pA!),
    nullParam('q', 'Q', 'Intercompartmental clearance', clU, du.clearance.fromBase),
    est('vc', 'Vc', 'Central volume', vU, du.volume.fromBase, ([pA]) => effectiveDoseMg / pA!),
    nullParam('v2', 'V₂', 'Peripheral volume', vU, du.volume.fromBase),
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
  const calcQ = (p: readonly number[]) => calcVc(p) * calcK12(p);
  const calcV2 = (p: readonly number[]) => calcVc(p) * (calcK12(p) / calcK21(p));
  const calcVd = (p: readonly number[]) => calcCl(p) / p[3]!;
  const calcVss = (p: readonly number[]) => calcVc(p) * (1 + calcK12(p) / calcK21(p));

  const cU = du.concentration.label;
  const rU = du.rateConstant.label;
  const tU = du.time.label;
  const clU = du.clearance.label;
  const vU = du.volume.label;
  const vmU = du.vmax.label;
  const hlU = du.halfLife.label;

  return [
    est('A', 'A', aName, cU, du.concentration.fromBase, ([pA]) => pA!),
    est('B', 'B', bName, cU, du.concentration.fromBase, ([, , pB]) => pB!),
    est('alpha', 'α', 'Distribution rate constant', rU, du.rateConstant.fromBase, ([, pAlpha]) => pAlpha!),
    est('beta', 'β', 'Terminal rate constant', rU, du.rateConstant.fromBase, ([, , , pBeta]) => pBeta!),
    nullParam('ka', 'ka', 'Absorption rate constant', rU, du.rateConstant.fromBase),
    nullParam('tLag', 't_lag', 'Absorption lag time', tU, du.time.fromBase),
    est('k10', 'k₁₀', 'Elimination rate constant', rU, du.rateConstant.fromBase, calcK10),
    est('k12', 'k₁₂', 'Central-to-peripheral rate', rU, du.rateConstant.fromBase, calcK12),
    est('k21', 'k₂₁', 'Peripheral-to-central rate', rU, du.rateConstant.fromBase, calcK21),
    nullParam('vmax', 'Vmax', 'Maximum elimination rate', vmU, du.vmax.fromBase),
    nullParam('km', 'Km', 'Michaelis constant', cU, du.concentration.fromBase),
    est('cl', 'CL', 'Systemic clearance', clU, du.clearance.fromBase, calcCl),
    est('q', 'Q', 'Intercompartmental clearance', clU, du.clearance.fromBase, calcQ),
    est('vc', 'Vc', 'Central volume', vU, du.volume.fromBase, calcVc),
    est('v2', 'V₂', 'Peripheral volume', vU, du.volume.fromBase, calcV2),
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
  readonly tLag?: number;
  readonly effectiveDoseMg: number;
  readonly apparentParameters: boolean;
  readonly displayUnits: DerivedDisplayUnits;
  readonly covAnalysis: CovarianceAnalysis;
}): readonly ParameterEstimate[] {
  const {
    doseOverVd,
    ka,
    ke,
    tLag,
    effectiveDoseMg,
    apparentParameters,
    displayUnits: du,
    covAnalysis,
  } = args;
  const naturalParams = tLag !== undefined ? [doseOverVd, ka, ke, tLag] : [doseOverVd, ka, ke];
  const est = createEstimateBuilder(naturalParams, covAnalysis);
  const calcVd = ([pScale]: readonly number[]) => effectiveDoseMg / pScale!;
  const calcCl = ([pScale, , pKe]: readonly number[]) => (effectiveDoseMg * pKe!) / pScale!;

  const cU = du.concentration.label;
  const rU = du.rateConstant.label;
  const tU = du.time.label;
  const clU = du.clearance.label;
  const vU = du.volume.label;
  const vmU = du.vmax.label;
  const hlU = du.halfLife.label;

  return [
    nullParam('A', 'A', 'Intercept', cU, du.concentration.fromBase),
    nullParam('B', 'B', 'Terminal intercept', cU, du.concentration.fromBase),
    nullParam('alpha', 'α', 'Distribution rate constant', rU, du.rateConstant.fromBase),
    nullParam('beta', 'β', 'Terminal rate constant', rU, du.rateConstant.fromBase),
    est('ka', 'ka', 'Absorption rate constant', rU, du.rateConstant.fromBase, ([, pKa]) => pKa!),
    tLag !== undefined
      ? est('tLag', 't_lag', 'Absorption lag time', tU, du.time.fromBase, (p) => p[3]!)
      : nullParam('tLag', 't_lag', 'Absorption lag time', tU, du.time.fromBase),
    est('k10', 'ke', 'Elimination rate constant', rU, du.rateConstant.fromBase, ([, , pKe]) => pKe!),
    nullParam('k12', 'k₁₂', 'Central-to-peripheral rate', rU, du.rateConstant.fromBase),
    nullParam('k21', 'k₂₁', 'Peripheral-to-central rate', rU, du.rateConstant.fromBase),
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
    nullParam('q', 'Q', 'Intercompartmental clearance', clU, du.clearance.fromBase),
    nullParam('vc', 'Vc', 'Central volume', vU, du.volume.fromBase),
    nullParam('v2', 'V₂', 'Peripheral volume', vU, du.volume.fromBase),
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

export function buildMichaelisMentenParameterList(args: {
  readonly scale: number; // c0 or doseOverVd in base concentration units
  readonly vm: number; // Vmax / Vd in baseConc / h
  readonly km: number; // Km in base concentration units
  readonly ka?: number; // Absorption rate constant (h^-1) for Extravascular MM
  readonly tLag?: number; // Absorption lag time (h) for Extravascular MM + t_lag
  readonly effectiveDoseMg: number;
  readonly apparentParameters: boolean;
  readonly displayUnits: DerivedDisplayUnits;
  readonly covAnalysis: CovarianceAnalysis;
}): readonly ParameterEstimate[] {
  const {
    scale,
    vm,
    km,
    ka,
    tLag,
    effectiveDoseMg,
    apparentParameters,
    displayUnits: du,
    covAnalysis,
  } = args;

  const naturalParams =
    ka !== undefined
      ? tLag !== undefined
        ? [scale, vm, km, ka, tLag]
        : [scale, vm, km, ka]
      : [scale, vm, km];
  const est = createEstimateBuilder(naturalParams, covAnalysis);

  const calcVd = ([pScale]: readonly number[]) => effectiveDoseMg / pScale!;
  const calcVmax = ([pScale, pVm]: readonly number[]) => (pVm! * effectiveDoseMg) / pScale!;
  const calcKm = ([, , pKm]: readonly number[]) => pKm!;

  const cU = du.concentration.label;
  const rU = du.rateConstant.label;
  const tU = du.time.label;
  const clU = du.clearance.label;
  const vU = du.volume.label;
  const vmU = du.vmax.label;
  const hlU = du.halfLife.label;

  return [
    nullParam('A', 'A', 'Intercept', cU, du.concentration.fromBase),
    nullParam('B', 'B', 'Terminal intercept', cU, du.concentration.fromBase),
    nullParam('alpha', 'α', 'Distribution rate constant', rU, du.rateConstant.fromBase),
    nullParam('beta', 'β', 'Terminal rate constant', rU, du.rateConstant.fromBase),
    ka !== undefined
      ? est('ka', 'ka', 'Absorption rate constant', rU, du.rateConstant.fromBase, ([, , , pKa]) => pKa!)
      : nullParam('ka', 'ka', 'Absorption rate constant', rU, du.rateConstant.fromBase),
    ka !== undefined && tLag !== undefined
      ? est('tLag', 't_lag', 'Absorption lag time', tU, du.time.fromBase, (p) => p[4]!)
      : nullParam('tLag', 't_lag', 'Absorption lag time', tU, du.time.fromBase),
    nullParam('k10', 'k₁₀', 'Elimination rate constant', rU, du.rateConstant.fromBase),
    nullParam('k12', 'k₁₂', 'Central-to-peripheral rate', rU, du.rateConstant.fromBase),
    nullParam('k21', 'k₂₁', 'Peripheral-to-central rate', rU, du.rateConstant.fromBase),
    est(
      'vmax',
      apparentParameters ? 'Vmax/F' : 'Vmax',
      apparentParameters ? 'Apparent maximum elimination rate' : 'Maximum elimination rate',
      vmU,
      du.vmax.fromBase,
      calcVmax,
    ),
    est('km', 'Km', 'Michaelis constant', cU, du.concentration.fromBase, calcKm),
    // Linear clearance & half-life are concentration-dependent under Non-Linear Elimination
    nullParam('cl', 'CL', 'Systemic clearance', clU, du.clearance.fromBase),
    nullParam('q', 'Q', 'Intercompartmental clearance', clU, du.clearance.fromBase),
    nullParam('vc', 'Vc', 'Central volume', vU, du.volume.fromBase),
    nullParam('v2', 'V₂', 'Peripheral volume', vU, du.volume.fromBase),
    est(
      'vd',
      apparentParameters ? 'Vd/F' : 'Vd',
      apparentParameters ? 'Apparent volume of distribution' : 'Volume of distribution',
      vU,
      du.volume.fromBase,
      calcVd,
    ),
    nullParam('vss', 'Vss', 'Steady-state volume', vU, du.volume.fromBase),
    ka !== undefined
      ? est(
          'tHalfKa',
          't½,a',
          'Absorption half-life',
          hlU,
          du.halfLife.fromBase,
          ([, , , pKa]) => Math.LN2 / pKa!,
        )
      : nullParam('tHalfKa', 't½,a', 'Absorption half-life', hlU, du.halfLife.fromBase),
    nullParam('tHalfAlpha', 't½,α', 'Distribution half-life', hlU, du.halfLife.fromBase),
    nullParam('tHalfBeta', 't½', 'Elimination half-life', hlU, du.halfLife.fromBase),
  ];
}

export function detectUnsaturatedMmCollapse(
  kmBase: number,
  cMaxBase: number,
  displayUnits: DerivedDisplayUnits,
): string | null {
  if (!(cMaxBase > 0)) {
    return null;
  }
  const ratio = kmBase / cMaxBase;
  if (ratio > UNSATURATED_MM_KM_RATIO_THRESHOLD) {
    const kmDisp = displayUnits.concentration.fromBase(kmBase);
    const cMaxDisp = displayUnits.concentration.fromBase(cMaxBase);
    const cU = displayUnits.concentration.label;
    return `Estimated Km (${kmDisp.toPrecision(3)} ${cU}) exceeds ${UNSATURATED_MM_KM_RATIO_THRESHOLD}× observed Cmax (${cMaxDisp.toPrecision(3)} ${cU}); saturation is negligible (< 9%) and Vmax/Km collapse to linear clearance.`;
  }
  return null;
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

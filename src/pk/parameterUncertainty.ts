import { invertMatrix, studentTCritical95 } from './linearAlgebra';

export const HIGH_PARAMETER_CV_THRESHOLD_PCT = 100;

export type CompartmentalParameterKey =
  | 'A'
  | 'B'
  | 'alpha'
  | 'beta'
  | 'k10'
  | 'k12'
  | 'k21'
  | 'cl'
  | 'vc'
  | 'vd'
  | 'vss'
  | 'tHalfAlpha'
  | 'tHalfBeta';

export interface ParameterEstimate {
  readonly key: CompartmentalParameterKey;
  readonly symbol: string;
  readonly name: string;
  readonly unit: string;
  readonly base: number | null;
  readonly display: number | null;
  readonly seBase: number | null;
  readonly seDisplay: number | null;
  readonly cvPercent: number | null;
  readonly ci95Base: readonly [number, number] | null;
  readonly ci95Display: readonly [number, number] | null;
  readonly highUncertainty: boolean;
}

export interface CovarianceAnalysis {
  readonly covariance: readonly (readonly number[])[] | null;
  readonly tCritical95: number | null;
  readonly singularJacobian: boolean;
}

/**
 * Compute parameter covariance matrix Cov(theta) = (WRSS / (n - p)) * (J_w^T J_w)^-1
 * from the weighted Jacobian evaluated at natural parameters.
 */
export function computeParameterCovariance(
  weightedJacobian: readonly (readonly number[])[],
  weightedSse: number,
  degreesOfFreedom: number,
): CovarianceAnalysis {
  const n = weightedJacobian.length;
  const p = weightedJacobian[0]?.length ?? 0;
  if (n === 0 || p === 0 || degreesOfFreedom < 1) {
    return { covariance: null, tCritical95: null, singularJacobian: true };
  }

  const jtj: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let i = 0; i < n; i += 1) {
    const row = weightedJacobian[i]!;
    for (let j = 0; j < p; j += 1) {
      for (let k = j; k < p; k += 1) {
        jtj[j]![k] = jtj[j]![k]! + row[j]! * row[k]!;
      }
    }
  }
  for (let j = 0; j < p; j += 1) {
    for (let k = 0; k < j; k += 1) {
      jtj[j]![k] = jtj[k]![j]!;
    }
  }

  const inverted = invertMatrix(jtj, 1e-12);
  if (!inverted) {
    return { covariance: null, tCritical95: null, singularJacobian: true };
  }

  const residualVariance = weightedSse / degreesOfFreedom;
  const covariance = inverted.inverse.map((row) => row.map((val) => val * residualVariance));
  const tCritical95 = studentTCritical95(degreesOfFreedom);

  return { covariance, tCritical95, singularJacobian: false };
}

/**
 * Propagate covariance to a scalar derived parameter g(theta) via the delta method
 * using central finite differences of g with respect to natural parameters theta.
 */
export function buildParameterEstimate(args: {
  readonly key: CompartmentalParameterKey;
  readonly symbol: string;
  readonly name: string;
  readonly unit: string;
  readonly baseValue: number | null;
  readonly fromBase: (baseVal: number) => number;
  readonly naturalParams?: readonly number[];
  readonly evaluateBaseFromParams?: (params: readonly number[]) => number;
  readonly covarianceAnalysis?: CovarianceAnalysis;
}): ParameterEstimate {
  const {
    key,
    symbol,
    name,
    unit,
    baseValue,
    fromBase,
    naturalParams,
    evaluateBaseFromParams,
    covarianceAnalysis,
  } = args;

  if (baseValue === null || !Number.isFinite(baseValue)) {
    return {
      key,
      symbol,
      name,
      unit,
      base: null,
      display: null,
      seBase: null,
      seDisplay: null,
      cvPercent: null,
      ci95Base: null,
      ci95Display: null,
      highUncertainty: false,
    };
  }

  const display = fromBase(baseValue);

  if (
    !naturalParams ||
    !evaluateBaseFromParams ||
    !covarianceAnalysis?.covariance ||
    covarianceAnalysis.tCritical95 === null
  ) {
    return {
      key,
      symbol,
      name,
      unit,
      base: baseValue,
      display,
      seBase: null,
      seDisplay: null,
      cvPercent: null,
      ci95Base: null,
      ci95Display: null,
      highUncertainty: false,
    };
  }

  const p = naturalParams.length;
  const grad = new Array<number>(p).fill(0);
  for (let j = 0; j < p; j += 1) {
    const thetaJ = naturalParams[j]!;
    const h = 1e-6 * Math.max(Math.abs(thetaJ), 1e-4);
    const plus = [...naturalParams];
    const minus = [...naturalParams];
    plus[j] = thetaJ + h;
    minus[j] = thetaJ - h;
    grad[j] = (evaluateBaseFromParams(plus) - evaluateBaseFromParams(minus)) / (2 * h);
  }

  const cov = covarianceAnalysis.covariance;
  let variance = 0;
  for (let j = 0; j < p; j += 1) {
    for (let k = 0; k < p; k += 1) {
      variance += grad[j]! * cov[j]![k]! * grad[k]!;
    }
  }

  const seBase = Number.isFinite(variance) ? Math.sqrt(Math.max(0, variance)) : null;
  const seDisplay = seBase !== null ? Math.abs(fromBase(seBase)) : null;
  const cvPercent =
    seBase !== null && Math.abs(baseValue) > 1e-30
      ? (seBase / Math.abs(baseValue)) * 100
      : null;

  const halfWidthBase = seBase !== null ? covarianceAnalysis.tCritical95 * seBase : null;
  const ci95Base: readonly [number, number] | null =
    halfWidthBase !== null ? [baseValue - halfWidthBase, baseValue + halfWidthBase] : null;
  const ci95Display: readonly [number, number] | null =
    ci95Base !== null ? [fromBase(ci95Base[0]), fromBase(ci95Base[1])] : null;

  return {
    key,
    symbol,
    name,
    unit,
    base: baseValue,
    display,
    seBase,
    seDisplay,
    cvPercent,
    ci95Base,
    ci95Display,
    highUncertainty: cvPercent !== null && cvPercent > HIGH_PARAMETER_CV_THRESHOLD_PCT,
  };
}

export function toParameterMap(
  list: readonly ParameterEstimate[],
): Readonly<Record<CompartmentalParameterKey, ParameterEstimate>> {
  const record = {} as Record<CompartmentalParameterKey, ParameterEstimate>;
  for (const item of list) {
    record[item.key] = item;
  }
  return record;
}

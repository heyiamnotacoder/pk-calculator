import { exactRunsLowerTailPValue } from './statistics';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
  WEIGHTING_SCHEMES,
  type DerivedDisplayUnits,
  type WeightingScheme,
} from '../core/types';

export function isWeightingScheme(value: unknown): value is WeightingScheme {
  return typeof value === 'string' && (WEIGHTING_SCHEMES as readonly string[]).includes(value);
}

export function computeObservationWeight(
  concentrationValue: number,
  scheme: WeightingScheme,
): number {
  switch (scheme) {
    case '1/c2':
      return 1 / (concentrationValue * concentrationValue);
    case '1/c':
      return 1 / concentrationValue;
    case '1':
      return 1;
  }
}

export function getWeightedResidualUnitLabel(
  scheme: WeightingScheme,
  concUnit: string,
): string {
  switch (scheme) {
    case '1/c2':
      return 'rel.';
    case '1/c':
      return `(${concUnit})^½`;
    case '1':
      return concUnit;
  }
}

export interface ResidualPoint {
  readonly observationId: string;
  readonly timeBase: number;
  readonly timeDisplay: number;
  readonly observedBase: number;
  readonly observedDisplay: number;
  readonly predictedBase: number;
  readonly predictedDisplay: number;
  readonly residualBase: number;
  readonly residualDisplay: number;
  readonly weight: number;
  readonly weightedResidual: number;
  readonly weightedResidualDisplay: number;
}

export function percentPredictionError(
  point: Pick<ResidualPoint, 'observedBase' | 'predictedBase'>,
): number | null {
  if (
    !Number.isFinite(point.observedBase) ||
    !Number.isFinite(point.predictedBase) ||
    point.predictedBase <= 0
  ) {
    return null;
  }
  const errorPct = ((point.observedBase - point.predictedBase) / point.predictedBase) * 100;
  return Number.isFinite(errorPct) ? errorPct : null;
}

export interface RunsTestResult {
  readonly status: 'pass' | 'systematic-bias' | 'noiseless' | 'insufficient';
  readonly runs: number;
  readonly expectedRuns: number | null;
  readonly nPositive: number;
  readonly nNegative: number;
  readonly pValue: number | null;
  readonly message: string;
}

export interface ModelFitMetrics {
  readonly observationCount: number;
  readonly parameterCount: number;
  readonly degreesOfFreedom: number;
  readonly weightedSse: number;
  readonly weightedR2: number;
  readonly rmse: number | null;
  readonly aic: number;
  readonly aicc: number | null;
  readonly bic: number;
  readonly deltaAicc: number | null;
  readonly iterations: number;
  readonly converged: boolean;
}

export function buildResiduals(
  points: readonly QuantifiablePoint[],
  predictedBaseValues: readonly number[],
  scheme: WeightingScheme,
  displayUnits: DerivedDisplayUnits,
): readonly ResidualPoint[] {
  return points.map((pt, i) => {
    const predictedBase = predictedBaseValues[i]!;
    const residualBase = pt.concentrationBase - predictedBase;
    const observedDisplay = displayUnits.concentration.fromBase(pt.concentrationBase);
    const predictedDisplay = displayUnits.concentration.fromBase(predictedBase);
    const residualDisplay = observedDisplay - predictedDisplay;
    const weight = computeObservationWeight(pt.concentrationBase, scheme);
    const weightedResidual = Math.sqrt(weight) * residualBase;
    const displayWeight = computeObservationWeight(observedDisplay, scheme);
    const weightedResidualDisplay = Math.sqrt(displayWeight) * residualDisplay;
    return {
      observationId: pt.id,
      timeBase: pt.timeHours,
      timeDisplay: displayUnits.time.fromBase(pt.timeHours),
      observedBase: pt.concentrationBase,
      observedDisplay,
      predictedBase,
      predictedDisplay,
      residualBase,
      residualDisplay,
      weight,
      weightedResidual,
      weightedResidualDisplay,
    };
  });
}

export function computeRunsTest(residuals: readonly ResidualPoint[]): RunsTestResult {
  let maxAbsWeighted = 0;
  let sumWeightedObsSq = 0;
  for (const r of residuals) {
    const absW = Math.abs(r.weightedResidual);
    if (absW > maxAbsWeighted) {
      maxAbsWeighted = absW;
    }
    sumWeightedObsSq += r.weight * r.observedBase * r.observedBase;
  }

  const rmsWeightedObs = residuals.length > 0 ? Math.sqrt(sumWeightedObsSq / residuals.length) : 0;
  if (maxAbsWeighted <= Math.max(1e-10, 1e-8 * rmsWeightedObs)) {
    return {
      status: 'noiseless',
      runs: 0,
      expectedRuns: null,
      nPositive: 0,
      nNegative: 0,
      pValue: null,
      message: 'Near-zero residuals (exact analytical agreement).',
    };
  }

  const signs: Array<1 | -1> = [];
  for (const r of residuals) {
    if (r.weightedResidual > 0) {
      signs.push(1);
    } else if (r.weightedResidual < 0) {
      signs.push(-1);
    }
  }

  let nPositive = 0;
  let nNegative = 0;
  let runs = 0;
  let prevSign: 1 | -1 | null = null;
  for (const sign of signs) {
    if (sign === 1) {
      nPositive += 1;
    } else {
      nNegative += 1;
    }
    if (sign !== prevSign) {
      runs += 1;
      prevSign = sign;
    }
  }

  if (nPositive < 2 || nNegative < 2) {
    return {
      status: 'insufficient',
      runs,
      expectedRuns: null,
      nPositive,
      nNegative,
      pValue: null,
      message: `Insufficient opposing residual signs (+${nPositive} / -${nNegative}) for runs test.`,
    };
  }

  const expectedRuns = (2 * nPositive * nNegative) / (nPositive + nNegative) + 1;
  const pValue = exactRunsLowerTailPValue(nPositive, nNegative, runs);
  const systematicBias = runs < expectedRuns && pValue !== null && pValue < 0.05;

  return {
    status: systematicBias ? 'systematic-bias' : 'pass',
    runs,
    expectedRuns,
    nPositive,
    nNegative,
    pValue,
    message: systematicBias
      ? `Systematic residual clustering detected (${runs} runs vs ${expectedRuns.toFixed(1)} expected, p = ${pValue.toFixed(3)}).`
      : `Residual sign pattern consistent with random scatter (${runs} runs vs ${expectedRuns.toFixed(1)} expected).`,
  };
}

export function computeFitMetrics(
  residuals: readonly ResidualPoint[],
  parameterCount: number,
  iterations: number,
  converged: boolean,
  informationCriterionParamCount: number = parameterCount,
): ModelFitMetrics {
  const n = residuals.length;
  const degreesOfFreedom = n - parameterCount;

  let weightedSse = 0;
  let sumW = 0;
  let sumWY = 0;
  let sumWY2 = 0;

  for (const r of residuals) {
    weightedSse += r.weightedResidual * r.weightedResidual;
    sumW += r.weight;
    sumWY += r.weight * r.observedBase;
    sumWY2 += r.weight * r.observedBase * r.observedBase;
  }

  const weightedMean = sumW > 0 ? sumWY / sumW : 0;
  let weightedSst = 0;
  for (const r of residuals) {
    const diff = r.observedBase - weightedMean;
    weightedSst += r.weight * diff * diff;
  }

  const weightedR2 =
    weightedSst > 0 ? Math.max(0, Math.min(1, 1 - weightedSse / weightedSst)) : 1;
  const rmse = degreesOfFreedom > 0 ? Math.sqrt(weightedSse / degreesOfFreedom) : null;

  // Deterministic floor prevents ln(0) or IEEE-754 noise from beating parsimony on noiseless data
  const wrssFloor = Math.max(1e-24, 1e-16 * sumWY2);
  const effectiveWrss = Math.max(weightedSse, wrssFloor);
  const logLikelihoodTerm = n * Math.log(effectiveWrss / n);

  const icP = informationCriterionParamCount;
  const aic = logLikelihoodTerm + 2 * icP;
  const bic = logLikelihoodTerm + icP * Math.log(n);
  const aicc =
    n > icP + 1 ? aic + (2 * icP * (icP + 1)) / (n - icP - 1) : null;

  return {
    observationCount: n,
    parameterCount: icP,
    degreesOfFreedom,
    weightedSse,
    weightedR2,
    rmse,
    aic,
    aicc,
    bic,
    deltaAicc: null,
    iterations,
    converged,
  };
}

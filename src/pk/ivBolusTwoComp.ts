import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD,
  COLLAPSED_RATE_RATIO_THRESHOLD,
  evaluateIvBolusMacro,
  MIN_TWO_COMP_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelMacroParameters,
} from './compartmentalTypes';
import { type FeatheringResult } from './feathering';
import { solveLevenbergMarquardt, type LevenbergMarquardtResult } from './levenbergMarquardt';
import {
  buildResiduals,
  computeFitMetrics,
  computeObservationWeight,
  computeRunsTest,
} from './modelDiagnostics';
import {
  buildParameterEstimate,
  computeParameterCovariance,
  toParameterMap,
  type ParameterEstimate,
} from './parameterUncertainty';
import { type QuantifiablePoint } from './terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

function buildTwoCompInitialSeeds(
  feathering: FeatheringResult,
  oneCompBase: ModelMacroParameters | null,
): readonly (readonly [number, number, number, number])[] {
  if (
    feathering.status === 'valid-2comp' &&
    feathering.distributionLineBase &&
    feathering.terminalLineBase
  ) {
    return [
      [
        feathering.distributionLineBase.intercept,
        feathering.distributionLineBase.rate,
        feathering.terminalLineBase.intercept,
        feathering.terminalLineBase.rate,
      ],
    ];
  }

  const baseA = oneCompBase?.A ?? feathering.oneCompInitialBase?.A ?? 10;
  const baseK = oneCompBase?.alpha ?? feathering.oneCompInitialBase?.alpha ?? 0.1;

  // Deterministic fallback seeds when Feathering cannot peel a distribution phase
  return [
    [0.65 * baseA, 4.0 * baseK, 0.35 * baseA, 0.65 * baseK],
    [0.8 * baseA, 10.0 * baseK, 0.2 * baseA, 0.45 * baseK],
  ];
}

function runTwoCompLm(
  seed: readonly [number, number, number, number],
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
): LevenbergMarquardtResult {
  return solveLevenbergMarquardt({
    initialParams: seed.map((v) => Math.log(Math.max(v, 1e-10))),
    lowerBounds: [-30, -15, -30, -15],
    upperBounds: [30, 10, 30, 10],
    evaluateResiduals: ([lnA, lnAlpha, lnB, lnBeta]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      const B = Math.exp(lnB!);
      const beta = Math.exp(lnBeta!);
      return activePoints.map((pt, i) => {
        const pred = A * Math.exp(-alpha * pt.timeHours) + B * Math.exp(-beta * pt.timeHours);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnA, lnAlpha, lnB, lnBeta]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      const B = Math.exp(lnB!);
      const beta = Math.exp(lnBeta!);
      return activePoints.map((pt, i) => {
        const termA = A * Math.exp(-alpha * pt.timeHours);
        const termB = B * Math.exp(-beta * pt.timeHours);
        const sw = sqrtWeights[i]!;
        return [
          -sw * termA,
          sw * termA * alpha * pt.timeHours,
          -sw * termB,
          sw * termB * beta * pt.timeHours,
        ];
      });
    },
  });
}

export function fitIvBolusTwoCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly oneCompBase: ModelMacroParameters | null;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const { activePoints, effectiveDoseMg, weightingScheme, feathering, oneCompBase, displayUnits } =
    args;
  const label = '2-Compartment Linear (IV Bolus)';
  const shortLabel = '2-Comp IV Bolus';

  if (activePoints.length < MIN_TWO_COMP_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '2comp-iv-bolus',
      label,
      shortLabel,
      parameterCount: 4,
      skipReason: `2-Compartment Linear model skipped: requires at least ${MIN_TWO_COMP_OBSERVATIONS} positive Observations (n > p, p = 4); only ${activePoints.length} available.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildTwoCompInitialSeeds(feathering, oneCompBase);

  let bestLm = runTwoCompLm(seeds[0]!, activePoints, sqrtWeights);
  for (let s = 1; s < seeds.length; s += 1) {
    const candidateLm = runTwoCompLm(seeds[s]!, activePoints, sqrtWeights);
    if (Number.isFinite(candidateLm.sse) && candidateLm.sse < bestLm.sse) {
      bestLm = candidateLm;
    }
  }

  let A = Math.exp(bestLm.params[0]!);
  let alpha = Math.exp(bestLm.params[1]!);
  let B = Math.exp(bestLm.params[2]!);
  let beta = Math.exp(bestLm.params[3]!);

  if (alpha < beta) {
    [A, B] = [B, A];
    [alpha, beta] = [beta, alpha];
  }

  const macroBase: ModelMacroParameters = { A, alpha, B, beta };
  const macroDisplay: ModelMacroParameters = {
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: displayUnits.concentration.fromBase(B),
    beta: displayUnits.rateConstant.fromBase(beta),
  };

  const predictionsBase = activePoints.map((pt) => evaluateIvBolusMacro(macroBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 4, bestLm.iterations, bestLm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const expA = Math.exp(-alpha * pt.timeHours);
    const expB = Math.exp(-beta * pt.timeHours);
    const sw = sqrtWeights[i]!;
    return [
      sw * expA,
      -sw * A * pt.timeHours * expA,
      sw * expB,
      -sw * B * pt.timeHours * expB,
    ];
  });

  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const calcK21 = ([pA, pAlpha, pB, pBeta]: readonly number[]) =>
    (pA! * pBeta! + pB! * pAlpha!) / (pA! + pB!);
  const calcK10 = (p: readonly number[]) => (p[1]! * p[3]!) / calcK21(p);
  const calcK12 = (p: readonly number[]) => p[1]! + p[3]! - calcK21(p) - calcK10(p);
  const calcCl = ([pA, pAlpha, pB, pBeta]: readonly number[]) =>
    effectiveDoseMg / (pA! / pAlpha! + pB! / pBeta!);
  const calcVc = ([pA, , pB]: readonly number[]) => effectiveDoseMg / (pA! + pB!);
  const calcVd = (p: readonly number[]) => calcCl(p) / p[3]!;
  const calcVss = (p: readonly number[]) => calcVc(p) * (1 + calcK12(p) / calcK21(p));

  const naturalParams = [A, alpha, B, beta] as const;
  const concUnit = displayUnits.concentration.label;
  const rateUnit = displayUnits.rateConstant.label;
  const clUnit = displayUnits.clearance.label;
  const volUnit = displayUnits.volume.label;
  const halfLifeUnit = displayUnits.halfLife.label;

  const parameterList: ParameterEstimate[] = [
    buildParameterEstimate({
      key: 'A',
      symbol: 'A',
      name: 'Distribution intercept',
      unit: concUnit,
      baseValue: A,
      fromBase: displayUnits.concentration.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([pA]) => pA!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'B',
      symbol: 'B',
      name: 'Terminal intercept',
      unit: concUnit,
      baseValue: B,
      fromBase: displayUnits.concentration.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([, , pB]) => pB!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'alpha',
      symbol: 'α',
      name: 'Distribution rate constant',
      unit: rateUnit,
      baseValue: alpha,
      fromBase: displayUnits.rateConstant.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([, pAlpha]) => pAlpha!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'beta',
      symbol: 'β',
      name: 'Terminal rate constant',
      unit: rateUnit,
      baseValue: beta,
      fromBase: displayUnits.rateConstant.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([, , , pBeta]) => pBeta!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'k10',
      symbol: 'k₁₀',
      name: 'Elimination rate constant',
      unit: rateUnit,
      baseValue: calcK10(naturalParams),
      fromBase: displayUnits.rateConstant.fromBase,
      naturalParams,
      evaluateBaseFromParams: calcK10,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'k12',
      symbol: 'k₁₂',
      name: 'Central-to-peripheral rate',
      unit: rateUnit,
      baseValue: calcK12(naturalParams),
      fromBase: displayUnits.rateConstant.fromBase,
      naturalParams,
      evaluateBaseFromParams: calcK12,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'k21',
      symbol: 'k₂₁',
      name: 'Peripheral-to-central rate',
      unit: rateUnit,
      baseValue: calcK21(naturalParams),
      fromBase: displayUnits.rateConstant.fromBase,
      naturalParams,
      evaluateBaseFromParams: calcK21,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'cl',
      symbol: 'CL',
      name: 'Systemic clearance',
      unit: clUnit,
      baseValue: calcCl(naturalParams),
      fromBase: displayUnits.clearance.fromBase,
      naturalParams,
      evaluateBaseFromParams: calcCl,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'vc',
      symbol: 'Vc',
      name: 'Central volume',
      unit: volUnit,
      baseValue: calcVc(naturalParams),
      fromBase: displayUnits.volume.fromBase,
      naturalParams,
      evaluateBaseFromParams: calcVc,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'vd',
      symbol: 'Vd',
      name: 'Terminal volume (Vd,β)',
      unit: volUnit,
      baseValue: calcVd(naturalParams),
      fromBase: displayUnits.volume.fromBase,
      naturalParams,
      evaluateBaseFromParams: calcVd,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'vss',
      symbol: 'Vss',
      name: 'Steady-state volume',
      unit: volUnit,
      baseValue: calcVss(naturalParams),
      fromBase: displayUnits.volume.fromBase,
      naturalParams,
      evaluateBaseFromParams: calcVss,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'tHalfAlpha',
      symbol: 't½,α',
      name: 'Distribution half-life',
      unit: halfLifeUnit,
      baseValue: Math.LN2 / alpha,
      fromBase: displayUnits.halfLife.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([, pAlpha]) => Math.LN2 / pAlpha!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'tHalfBeta',
      symbol: 't½,β',
      name: 'Terminal half-life',
      unit: halfLifeUnit,
      baseValue: Math.LN2 / beta,
      fromBase: displayUnits.halfLife.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([, , , pBeta]) => Math.LN2 / pBeta!,
      covarianceAnalysis: covAnalysis,
    }),
  ];

  const rateRatio = beta > 0 ? alpha / beta : Infinity;
  const minAmplitudeFraction = Math.min(A, B) / (A + B);
  let collapsedPhaseReason: string | null = null;
  if (rateRatio < COLLAPSED_RATE_RATIO_THRESHOLD) {
    collapsedPhaseReason = `Collapsed exponential phases detected (α/β = ${rateRatio.toFixed(2)} < ${COLLAPSED_RATE_RATIO_THRESHOLD}); distribution and elimination phases are not separable.`;
  } else if (minAmplitudeFraction < COLLAPSED_AMPLITUDE_FRACTION_THRESHOLD) {
    collapsedPhaseReason = `Degenerate minor phase amplitude (${(minAmplitudeFraction * 100).toFixed(2)}% of C₀ < 1%); curve collapses toward 1-Compartment kinetics.`;
  }

  const { warnings, identifiable } = buildDiagnosticWarnings(
    parameterList,
    ['A', 'alpha', 'B', 'beta'],
    covAnalysis.singularJacobian,
    collapsedPhaseReason,
    metrics,
    runsTest,
  );

  return {
    modelId: '2comp-iv-bolus',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: 4,
    rank: null,
    recommended: false,
    identifiable,
    macroBase,
    macroDisplay,
    parameters: toParameterMap(parameterList),
    parameterList,
    metrics,
    residuals,
    runsTest,
    warnings,
  };
}

import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  evaluateIvBolusMacro,
  MIN_ONE_COMP_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelMacroParameters,
} from './compartmentalTypes';
import { type FeatheringResult } from './feathering';
import { solveLevenbergMarquardt } from './levenbergMarquardt';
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

export function fitIvBolusOneCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const { activePoints, effectiveDoseMg, weightingScheme, feathering, displayUnits } = args;
  const label = '1-Compartment Linear (IV Bolus)';
  const shortLabel = '1-Comp IV Bolus';

  if (activePoints.length < MIN_ONE_COMP_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-iv-bolus',
      label,
      shortLabel,
      parameterCount: 2,
      skipReason: `1-Compartment Linear model requires at least ${MIN_ONE_COMP_OBSERVATIONS} positive Observations (n > p, p = 2); only ${activePoints.length} available.`,
    });
  }

  const init = feathering.oneCompInitialBase ?? {
    A: activePoints[0]!.concentrationBase,
    alpha: 0.1,
  };
  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );

  const lm = solveLevenbergMarquardt({
    initialParams: [Math.log(Math.max(init.A, 1e-12)), Math.log(Math.max(init.alpha, 1e-8))],
    lowerBounds: [-30, -15],
    upperBounds: [30, 10],
    evaluateResiduals: ([lnA, lnAlpha]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      return activePoints.map((pt, i) => {
        const pred = A * Math.exp(-alpha * pt.timeHours);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnA, lnAlpha]) => {
      const A = Math.exp(lnA!);
      const alpha = Math.exp(lnAlpha!);
      return activePoints.map((pt, i) => {
        const pred = A * Math.exp(-alpha * pt.timeHours);
        const sw = sqrtWeights[i]!;
        return [-sw * pred, sw * pred * alpha * pt.timeHours];
      });
    },
  });

  const A = Math.exp(lm.params[0]!);
  const alpha = Math.exp(lm.params[1]!);
  const macroBase: ModelMacroParameters = { A, alpha, B: null, beta: null };
  const macroDisplay: ModelMacroParameters = {
    A: displayUnits.concentration.fromBase(A),
    alpha: displayUnits.rateConstant.fromBase(alpha),
    B: null,
    beta: null,
  };

  const predictionsBase = activePoints.map((pt) => evaluateIvBolusMacro(macroBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 2, lm.iterations, lm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const expTerm = Math.exp(-alpha * pt.timeHours);
    const sw = sqrtWeights[i]!;
    return [sw * expTerm, -sw * A * pt.timeHours * expTerm];
  });
  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const naturalParams = [A, alpha] as const;
  const concUnit = displayUnits.concentration.label;
  const rateUnit = displayUnits.rateConstant.label;
  const clUnit = displayUnits.clearance.label;
  const volUnit = displayUnits.volume.label;
  const halfLifeUnit = displayUnits.halfLife.label;

  const parameterList: ParameterEstimate[] = [
    buildParameterEstimate({
      key: 'A',
      symbol: 'A',
      name: 'Intercept (C₀)',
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
      baseValue: null,
      fromBase: displayUnits.concentration.fromBase,
    }),
    buildParameterEstimate({
      key: 'alpha',
      symbol: 'α',
      name: 'Rate constant (k₁₀)',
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
      baseValue: null,
      fromBase: displayUnits.rateConstant.fromBase,
    }),
    buildParameterEstimate({
      key: 'k10',
      symbol: 'k₁₀',
      name: 'Elimination rate constant',
      unit: rateUnit,
      baseValue: alpha,
      fromBase: displayUnits.rateConstant.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([, pAlpha]) => pAlpha!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'k12',
      symbol: 'k₁₂',
      name: 'Central-to-peripheral rate',
      unit: rateUnit,
      baseValue: null,
      fromBase: displayUnits.rateConstant.fromBase,
    }),
    buildParameterEstimate({
      key: 'k21',
      symbol: 'k₂₁',
      name: 'Peripheral-to-central rate',
      unit: rateUnit,
      baseValue: null,
      fromBase: displayUnits.rateConstant.fromBase,
    }),
    buildParameterEstimate({
      key: 'cl',
      symbol: 'CL',
      name: 'Systemic clearance',
      unit: clUnit,
      baseValue: (effectiveDoseMg * alpha) / A,
      fromBase: displayUnits.clearance.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([pA, pAlpha]) => (effectiveDoseMg * pAlpha!) / pA!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'vc',
      symbol: 'Vc',
      name: 'Central volume',
      unit: volUnit,
      baseValue: effectiveDoseMg / A,
      fromBase: displayUnits.volume.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([pA]) => effectiveDoseMg / pA!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'vd',
      symbol: 'Vd',
      name: 'Volume of distribution',
      unit: volUnit,
      baseValue: effectiveDoseMg / A,
      fromBase: displayUnits.volume.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([pA]) => effectiveDoseMg / pA!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'vss',
      symbol: 'Vss',
      name: 'Steady-state volume',
      unit: volUnit,
      baseValue: effectiveDoseMg / A,
      fromBase: displayUnits.volume.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([pA]) => effectiveDoseMg / pA!,
      covarianceAnalysis: covAnalysis,
    }),
    buildParameterEstimate({
      key: 'tHalfAlpha',
      symbol: 't½,α',
      name: 'Distribution half-life',
      unit: halfLifeUnit,
      baseValue: null,
      fromBase: displayUnits.halfLife.fromBase,
    }),
    buildParameterEstimate({
      key: 'tHalfBeta',
      symbol: 't½,β',
      name: 'Elimination half-life',
      unit: halfLifeUnit,
      baseValue: Math.LN2 / alpha,
      fromBase: displayUnits.halfLife.fromBase,
      naturalParams,
      evaluateBaseFromParams: ([, pAlpha]) => Math.LN2 / pAlpha!,
      covarianceAnalysis: covAnalysis,
    }),
  ];

  const { warnings, identifiable } = buildDiagnosticWarnings(
    parameterList,
    ['A', 'alpha'],
    covAnalysis.singularJacobian,
    null,
    metrics,
    runsTest,
  );

  return {
    modelId: '1comp-iv-bolus',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: 2,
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

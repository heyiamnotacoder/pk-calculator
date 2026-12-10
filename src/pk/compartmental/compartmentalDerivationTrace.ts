import {
  isTwoCompExtravascularModelId,
  type ModelCurveParameters,
} from './compartmentalTypes';
import {
  buildDoseDenominatorScale,
  formatLatexNumber,
  formatWeightingLatex,
  makeNumericIntermediate,
  makeTextIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
} from '../core/derivationTraceTypes';
import { buildExtravascularOneCompSteps } from '../extravascular/extravascularOneCompTrace';
import { buildExtravascularTwoCompSteps } from '../extravascular/extravascularTwoCompTrace';
import { buildIvBolusCompartmentalSteps } from '../iv/ivBolusCompartmentalTrace';
import { buildIvInfusionCompartmentalSteps } from '../iv/ivInfusionCompartmentalTrace';
import { buildIvThreeCompCompartmentalSteps } from '../iv/ivThreeCompTrace';
import { buildMmCompartmentalSteps } from '../michaelisMenten/mmCompartmentalTrace';
import { type ModelFitMetrics } from '../fitting/modelDiagnostics';
import { formatCvPercent, formatDisplayNumber } from '../core/numericFormat';
import {
  type CompartmentalParameterKey,
  type ParameterEstimate,
} from '../fitting/parameterUncertainty';
import {
  type DerivedDisplayUnits,
  type StructuralModelId,
  type WeightingScheme,
} from '../core/types';

export interface BuildCompartmentalTraceInput {
  readonly modelId: StructuralModelId;
  readonly label: string;
  readonly apparentParameters: boolean;
  readonly rawDoseMg: number;
  readonly effectiveDoseMg: number;
  readonly bioavailability?: number | null;
  readonly tInfAutoEstimated?: boolean;
  readonly lagTimeRationale?: string;
  readonly weightingScheme: WeightingScheme;
  readonly curveDisplay: ModelCurveParameters;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>>;
  readonly metrics: ModelFitMetrics;
  readonly displayUnits: DerivedDisplayUnits;
}

function buildPrecisionStep(
  weightingScheme: WeightingScheme,
  metrics: ModelFitMetrics,
  parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>>,
): DerivationStep {
  const df = metrics.degreesOfFreedom;
  const weightingInfo = formatWeightingLatex(weightingScheme);
  const fittedParams = Object.values(parameters).filter((p) => p.display !== null);
  const intermediates: DerivationIntermediateValue[] = fittedParams.slice(0, 8).map((p) =>
    makeNumericIntermediate(`${p.symbol} (CV ${formatCvPercent(p.cvPercent)})`, p.display!, {
      unit: p.unit,
    }),
  );

  const tLag = parameters.tLag;
  let substitutedPrecision = `n = ${metrics.observationCount}, \\quad df = ${df}, \\quad WRSS = ${formatLatexNumber(metrics.weightedSse)}, \\quad \\text{RMSE} = ${metrics.rmse !== null ? formatLatexNumber(metrics.rmse) : '\\text{N/A}'}`;
  const precisionNotes: string[] = [
    `Stage 2 weighted Levenberg–Marquardt (${weightingInfo.label}) ${metrics.converged ? 'converged' : 'reached iteration cap'} in ${metrics.iterations} iterations.`,
    'Derived physiological and micro-rate parameter SEs are propagated via the multivariate Delta Method.',
  ];

  if (tLag.display !== null) {
    const seText = tLag.seDisplay !== null ? `${formatDisplayNumber(tLag.seDisplay)} ${tLag.unit}` : 'N/A';
    const cvText = formatCvPercent(tLag.cvPercent);
    const ciText =
      tLag.ci95Display !== null
        ? `[${formatDisplayNumber(tLag.ci95Display[0])}, ${formatDisplayNumber(tLag.ci95Display[1])}] ${tLag.unit}`
        : 'N/A';
    intermediates.push(
      makeTextIntermediate(
        't_lag Precision (SE / %CV / 95% CI)',
        `SE = ${seText}, %CV = ${cvText}, 95% CI = ${ciText}`,
      ),
    );
    if (tLag.seDisplay !== null && tLag.ci95Display !== null) {
      substitutedPrecision += `, \\quad t_{\\text{lag}} = ${formatLatexNumber(tLag.display)} \\pm ${formatLatexNumber(tLag.seDisplay)}\\;\\text{${tLag.unit}}\\;(95\\%\\;\\text{CI}\\;[${formatLatexNumber(tLag.ci95Display[0])},\\,${formatLatexNumber(tLag.ci95Display[1])}])`;
    }
    precisionNotes.push(
      `Absorption Lag Time precision: t_lag = ${formatDisplayNumber(tLag.display)} ${tLag.unit}, SE = ${seText}, %CV = ${cvText}, 95% CI ${ciText}.`,
    );
  }

  return {
    id: 'comp-precision',
    title: 'Parameter Uncertainty (Jacobian Covariance, %CV & Student-t 95% CI)',
    symbolicLatex:
      '\\widehat{\\text{Cov}}(\\hat{\\theta}) = \\hat{\\sigma}^2 (J^T W J)^{-1}, \\quad \\hat{\\sigma}^2 = \\frac{WRSS}{n - p}, \\quad \\%CV = \\frac{\\text{SE}(\\hat{\\theta})}{|\\hat{\\theta}|}\\times 100\\%, \\quad \\text{CI}_{95\\%} = \\hat{\\theta} \\pm t_{0.975,\\,df}\\cdot \\text{SE}',
    substitutedLatex: substitutedPrecision,
    resultValue: metrics.rmse,
    resultFormatted: metrics.rmse !== null ? formatDisplayNumber(metrics.rmse) : null,
    intermediates,
    notes: precisionNotes,
  };
}

export function buildCompartmentalDerivationTrace(
  input: BuildCompartmentalTraceInput,
): DerivationTrace {
  const {
    modelId,
    label,
    apparentParameters,
    rawDoseMg,
    effectiveDoseMg,
    bioavailability,
    tInfAutoEstimated,
    lagTimeRationale,
    weightingScheme,
    curveDisplay,
    parameters: p,
    metrics,
    displayUnits,
  } = input;

  const isExtravascular =
    curveDisplay.kind === 'extravascular-1comp' ||
    curveDisplay.kind === 'extravascular-2comp' ||
    curveDisplay.kind === 'mm-extravascular';
  const { numeratorLatex, scaleTerm } = buildDoseDenominatorScale({
    displayUnits,
    rawDoseMg,
    effectiveDoseMg,
    bioavailability,
    applyBioavailabilityFactor: isExtravascular && !apparentParameters,
  });

  const steps: DerivationStep[] = [];
  const badges: string[] = [label, `Weighting: ${weightingScheme}`];

  if (
    (modelId === '1comp-iv-bolus' || modelId === '2comp-iv-bolus') &&
    curveDisplay.kind === 'iv-bolus'
  ) {
    const bolusTrace = buildIvBolusCompartmentalSteps({
      modelId,
      curveDisplay,
      parameters: p,
      numeratorLatex,
      scaleTerm,
      displayUnits,
    });
    badges.push(...bolusTrace.badges);
    steps.push(...bolusTrace.steps);
  } else if (
    (modelId === '3comp-iv-bolus' && curveDisplay.kind === 'iv-bolus') ||
    (modelId === '3comp-iv-infusion' && curveDisplay.kind === 'iv-infusion')
  ) {
    const threeCompTrace = buildIvThreeCompCompartmentalSteps({
      modelId,
      curveDisplay,
      parameters: p,
      tInfAutoEstimated,
      numeratorLatex,
      scaleTerm,
      displayUnits,
    });
    badges.push(...threeCompTrace.badges);
    steps.push(...threeCompTrace.steps);
  } else if (
    (modelId === '1comp-iv-infusion' || modelId === '2comp-iv-infusion') &&
    curveDisplay.kind === 'iv-infusion'
  ) {
    const infTrace = buildIvInfusionCompartmentalSteps({
      modelId,
      curveDisplay,
      parameters: p,
      tInfAutoEstimated,
      numeratorLatex,
      scaleTerm,
      displayUnits,
    });
    badges.push(...infTrace.badges);
    steps.push(...infTrace.steps);
  } else if (
    (modelId === '1comp-extravascular' || modelId === '1comp-extravascular-tlag') &&
    curveDisplay.kind === 'extravascular-1comp'
  ) {
    const ev1Trace = buildExtravascularOneCompSteps({
      curveDisplay,
      parameters: p,
      apparentParameters,
      bioavailability,
      lagTimeRationale,
      numeratorLatex,
      scaleTerm,
      displayUnits,
    });
    badges.push(...ev1Trace.badges);
    steps.push(...ev1Trace.steps);
  } else if (
    isTwoCompExtravascularModelId(modelId) &&
    curveDisplay.kind === 'extravascular-2comp'
  ) {
    const ev2Trace = buildExtravascularTwoCompSteps({
      curveDisplay,
      parameters: p,
      apparentParameters,
      bioavailability,
      lagTimeRationale,
      numeratorLatex,
      scaleTerm,
      displayUnits,
    });
    badges.push(...ev2Trace.badges);
    steps.push(...ev2Trace.steps);
  } else if (
    curveDisplay.kind === 'mm-iv-bolus' ||
    curveDisplay.kind === 'mm-iv-infusion' ||
    curveDisplay.kind === 'mm-extravascular'
  ) {
    const mmTrace = buildMmCompartmentalSteps({
      curveDisplay,
      parameters: p,
      apparentParameters,
      bioavailability,
      tInfAutoEstimated,
      lagTimeRationale,
      numeratorLatex,
      scaleTerm,
      displayUnits,
    });
    badges.push(...mmTrace.badges);
    steps.push(...mmTrace.steps);
  }

  steps.push(buildPrecisionStep(weightingScheme, metrics, p));

  return {
    sections: [
      {
        id: `compartmental-${modelId}`,
        stage: 'compartmental-parameters',
        title: `Structural Model Proof — ${label}`,
        subtitle: `Model equation, parameter conversions & Jacobian uncertainty (df = ${metrics.degreesOfFreedom})`,
        badges,
        steps,
      },
    ],
  };
}

import { type ModelCurveParameters } from './compartmentalTypes';
import { getCurveRegimen, isMmCurve } from './curveEvaluation';
import { buildRegimenSuperpositionStep } from './superpositionTrace';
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

/** The dose-over-volume LaTeX terms every Structural Model's parameter-conversion steps share. */
export interface CompartmentalDoseScale {
  readonly numeratorLatex: string;
  readonly scaleTerm: string;
}

/** The model-specific part of a Structural Model Proof: its equation and parameter-conversion steps. */
export interface CompartmentalModelSteps {
  readonly steps: readonly DerivationStep[];
  readonly badges: readonly string[];
}

export interface BuildCompartmentalTraceInput {
  readonly modelId: StructuralModelId;
  readonly label: string;
  readonly apparentParameters: boolean;
  readonly rawDoseMg: number;
  readonly effectiveDoseMg: number;
  readonly bioavailability?: number | null;
  readonly weightingScheme: WeightingScheme;
  readonly curveDisplay: ModelCurveParameters;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>>;
  readonly metrics: ModelFitMetrics;
  readonly displayUnits: DerivedDisplayUnits;
  /**
   * Builds the model-specific steps. Each Structural Model's fitter passes its own step builder,
   * so this shared layer never depends on the per-model folders (ADR-0009).
   */
  readonly buildModelSteps: (scale: CompartmentalDoseScale) => CompartmentalModelSteps;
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
    weightingScheme,
    curveDisplay,
    parameters: p,
    metrics,
    displayUnits,
    buildModelSteps,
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

  const modelSteps = buildModelSteps({ numeratorLatex, scaleTerm });
  // Michaelis–Menten curves never superpose (ADR-0006); their model steps describe piecewise RK4.
  const superpositionStep = isMmCurve(curveDisplay)
    ? null
    : buildRegimenSuperpositionStep(getCurveRegimen(curveDisplay), displayUnits);
  const badges: string[] = [
    label,
    `Weighting: ${weightingScheme}`,
    ...(superpositionStep ? ['Dosing History superposition'] : []),
    ...modelSteps.badges,
  ];
  const steps = [
    ...modelSteps.steps,
    ...(superpositionStep ? [superpositionStep] : []),
    buildPrecisionStep(weightingScheme, metrics, p),
  ];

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

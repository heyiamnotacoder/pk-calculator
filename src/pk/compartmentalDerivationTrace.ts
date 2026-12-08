import {
  isTwoCompExtravascularModelId,
  type ModelCurveParameters,
} from './compartmentalTypes';
import {
  buildDoseDenominatorScale,
  formatLatexNumber,
  formatLatexQuantity,
  formatWeightingLatex,
  makeNumericIntermediate,
  makeTextIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
} from './derivationTraceTypes';
import { buildExtravascularTwoCompSteps } from './extravascularTwoCompTrace';
import { buildIvInfusionCompartmentalSteps } from './ivInfusionCompartmentalTrace';
import { buildIvThreeCompCompartmentalSteps } from './ivThreeCompTrace';
import { buildMmCompartmentalSteps } from './mmCompartmentalTrace';
import { type ModelFitMetrics } from './modelDiagnostics';
import { formatCvPercent, formatDisplayNumber } from './numericFormat';
import {
  type CompartmentalParameterKey,
  type ParameterEstimate,
} from './parameterUncertainty';
import {
  type DerivedDisplayUnits,
  type StructuralModelId,
  type WeightingScheme,
} from './types';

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

  const cUnit = displayUnits.concentration.label;
  const rUnit = displayUnits.rateConstant.label;
  const clUnit = displayUnits.clearance.label;
  const vUnit = displayUnits.volume.label;
  const hlUnit = displayUnits.halfLife.label;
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

  if (modelId === '1comp-iv-bolus' && curveDisplay.kind === 'iv-bolus') {
    const A = p.A.display!;
    const k10 = p.k10.display!;
    const cl = p.cl.display!;
    const vd = p.vd.display!;
    const tHalf = p.tHalfBeta.display!;

    steps.push({
      id: 'comp-model-equation',
      title: '1-Compartment IV Bolus Concentration–Time Equation',
      symbolicLatex: 'C(t) = A\\,e^{-k_{10} t} = \\frac{D}{V_d}\\,e^{-k_{10} t}',
      substitutedLatex: `C(t) = ${formatLatexNumber(A)}\\,e^{-${formatLatexNumber(k10)}\\,t}`,
      resultValue: A,
      resultFormatted: formatDisplayNumber(A),
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('Initial Intercept (A = C₀)', A, { symbolLatex: 'A', unit: cUnit }),
        makeNumericIntermediate('Elimination Rate (k₁₀)', k10, { symbolLatex: 'k_{10}', unit: rUnit }),
      ],
      notes: ['Monoexponential single-compartment elimination following instantaneous IV bolus input.'],
    });

    steps.push({
      id: 'comp-physiological-params',
      title: 'Physiological Parameter Conversions (Vd, CL, t½)',
      symbolicLatex:
        'V_c = V_d = V_{ss} = \\frac{D}{A}, \\quad CL = V_d \\cdot k_{10}, \\quad t_{1/2} = \\frac{\\ln 2}{k_{10}}',
      substitutedLatex: `V_d = \\frac{${numeratorLatex}}{${formatLatexNumber(A)}${scaleTerm}} = ${formatLatexQuantity(vd, vUnit)}, \\quad CL = ${formatLatexNumber(vd)} \\times ${formatLatexNumber(k10)} = ${formatLatexQuantity(cl, clUnit)}, \\quad t_{1/2} = \\frac{0.69315}{${formatLatexNumber(k10)}} = ${formatLatexQuantity(tHalf, hlUnit)}`,
      resultValue: cl,
      resultFormatted: formatDisplayNumber(cl),
      resultUnit: clUnit,
      intermediates: [
        makeNumericIntermediate('Vd (= Vc = Vss)', vd, { symbolLatex: 'V_d', unit: vUnit }),
        makeNumericIntermediate('CL', cl, { symbolLatex: 'CL', unit: clUnit }),
        makeNumericIntermediate('t½', tHalf, { symbolLatex: 't_{1/2}', unit: hlUnit }),
      ],
      notes: ['In a 1-compartment model, Vc, Vd, and Vss are algebraically identical.'],
    });
  } else if (modelId === '2comp-iv-bolus' && curveDisplay.kind === 'iv-bolus') {
    const A = p.A.display!;
    const alpha = p.alpha.display!;
    const B = p.B.display!;
    const beta = p.beta.display!;
    const k21 = p.k21.display!;
    const k10 = p.k10.display!;
    const k12 = p.k12.display!;
    const vc = p.vc.display!;
    const v2 = p.v2.display!;
    const q = p.q.display!;
    const cl = p.cl.display!;
    const vd = p.vd.display!;
    const vss = p.vss.display!;
    const tHalfAlpha = p.tHalfAlpha.display!;
    const tHalfBeta = p.tHalfBeta.display!;

    steps.push({
      id: 'comp-model-equation',
      title: '2-Compartment IV Bolus Biexponential Equation',
      symbolicLatex: 'C(t) = A\\,e^{-\\alpha t} + B\\,e^{-\\beta t} \\quad (\\alpha > \\beta)',
      substitutedLatex: `C(t) = ${formatLatexNumber(A)}\\,e^{-${formatLatexNumber(alpha)}\\,t} + ${formatLatexNumber(B)}\\,e^{-${formatLatexNumber(beta)}\\,t}`,
      resultValue: A + B,
      resultFormatted: formatDisplayNumber(A + B),
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('Distribution Intercept (A)', A, { symbolLatex: 'A', unit: cUnit }),
        makeNumericIntermediate('Distribution Rate (α)', alpha, { symbolLatex: '\\alpha', unit: rUnit }),
        makeNumericIntermediate('Terminal Intercept (B)', B, { symbolLatex: 'B', unit: cUnit }),
        makeNumericIntermediate('Terminal Rate (β)', beta, { symbolLatex: '\\beta', unit: rUnit }),
      ],
      notes: ['Fitted by two-stage Feathering → weighted Levenberg–Marquardt with α > β ordering.'],
    });

    steps.push({
      id: 'comp-micro-rates',
      title: 'Macro-to-Micro Rate Constant Conversions (k₂₁, k₁₀, k₁₂)',
      symbolicLatex:
        'k_{21} = \\frac{A\\beta + B\\alpha}{A + B}, \\quad k_{10} = \\frac{\\alpha\\beta}{k_{21}}, \\quad k_{12} = \\alpha + \\beta - k_{21} - k_{10}',
      substitutedLatex: `k_{21} = \\frac{${formatLatexNumber(A)}\\cdot ${formatLatexNumber(beta)} + ${formatLatexNumber(B)}\\cdot ${formatLatexNumber(alpha)}}{${formatLatexNumber(A)} + ${formatLatexNumber(B)}} = ${formatLatexQuantity(k21, rUnit)}, \\quad k_{10} = \\frac{${formatLatexNumber(alpha)}\\cdot ${formatLatexNumber(beta)}}{${formatLatexNumber(k21)}} = ${formatLatexQuantity(k10, rUnit)}, \\quad k_{12} = ${formatLatexNumber(alpha)} + ${formatLatexNumber(beta)} - ${formatLatexNumber(k21)} - ${formatLatexNumber(k10)} = ${formatLatexQuantity(k12, rUnit)}`,
      resultValue: k10,
      resultFormatted: formatDisplayNumber(k10),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate('k₂₁', k21, { symbolLatex: 'k_{21}', unit: rUnit }),
        makeNumericIntermediate('k₁₀', k10, { symbolLatex: 'k_{10}', unit: rUnit }),
        makeNumericIntermediate('k₁₂', k12, { symbolLatex: 'k_{12}', unit: rUnit }),
      ],
      notes: ['Exact mammillary 2-compartment algebraic inversion from hybrid macro constants (A, α, B, β).'],
    });

    steps.push({
      id: 'comp-physiological-params',
      title: 'Physiological Volumes, Clearance & Phase Half-Lives',
      symbolicLatex:
        'V_c = \\frac{D}{A + B}, \\quad CL = \\frac{D}{A/\\alpha + B/\\beta}, \\quad Q = V_c k_{12}, \\quad V_2 = V_c\\frac{k_{12}}{k_{21}}, \\quad V_{d,\\beta} = \\frac{CL}{\\beta}, \\quad V_{ss} = V_c + V_2, \\quad t_{1/2,\\alpha} = \\frac{\\ln 2}{\\alpha}, \\quad t_{1/2,\\beta} = \\frac{\\ln 2}{\\beta}',
      substitutedLatex: `V_c = \\frac{${numeratorLatex}}{(${formatLatexNumber(A)} + ${formatLatexNumber(B)})${scaleTerm}} = ${formatLatexQuantity(vc, vUnit)}, \\quad CL = \\frac{${numeratorLatex}}{(${formatLatexNumber(A)}/${formatLatexNumber(alpha)} + ${formatLatexNumber(B)}/${formatLatexNumber(beta)})${scaleTerm}} = ${formatLatexQuantity(cl, clUnit)}, \\quad Q = ${formatLatexNumber(vc)} \\times ${formatLatexNumber(k12)} = ${formatLatexQuantity(q, clUnit)}, \\quad V_2 = ${formatLatexNumber(vc)} \\times \\frac{${formatLatexNumber(k12)}}{${formatLatexNumber(k21)}} = ${formatLatexQuantity(v2, vUnit)}, \\quad V_{d,\\beta} = \\frac{${formatLatexNumber(cl)}}{${formatLatexNumber(beta)}} = ${formatLatexQuantity(vd, vUnit)}, \\quad V_{ss} = ${formatLatexNumber(vc)} + ${formatLatexNumber(v2)} = ${formatLatexQuantity(vss, vUnit)}, \\quad t_{1/2,\\alpha} = \\frac{0.69315}{${formatLatexNumber(alpha)}} = ${formatLatexQuantity(tHalfAlpha, hlUnit)}, \\quad t_{1/2,\\beta} = \\frac{0.69315}{${formatLatexNumber(beta)}} = ${formatLatexQuantity(tHalfBeta, hlUnit)}`,
      resultValue: cl,
      resultFormatted: formatDisplayNumber(cl),
      resultUnit: clUnit,
      intermediates: [
        makeNumericIntermediate('Vc', vc, { symbolLatex: 'V_c', unit: vUnit }),
        makeNumericIntermediate('V₂', v2, { symbolLatex: 'V_2', unit: vUnit }),
        makeNumericIntermediate('CL', cl, { symbolLatex: 'CL', unit: clUnit }),
        makeNumericIntermediate('Q', q, { symbolLatex: 'Q', unit: clUnit }),
        makeNumericIntermediate('Vd,β', vd, { symbolLatex: 'V_{d,\\beta}', unit: vUnit }),
        makeNumericIntermediate('Vss', vss, { symbolLatex: 'V_{ss}', unit: vUnit }),
        makeNumericIntermediate('t½,α', tHalfAlpha, { symbolLatex: 't_{1/2,\\alpha}', unit: hlUnit }),
        makeNumericIntermediate('t½,β', tHalfBeta, { symbolLatex: 't_{1/2,\\beta}', unit: hlUnit }),
      ],
      notes: ['Total analytical area equals A/α + B/β, giving model-based systemic CL = D / (A/α + B/β).'],
    });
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
    const scale = curveDisplay.doseOverVd;
    const ka = p.ka.display!;
    const ke = p.k10.display!;
    const cl = p.cl.display!;
    const vd = p.vd.display!;
    const tHalfKa = p.tHalfKa.display!;
    const tHalfKe = p.tHalfBeta.display!;
    const tLag = curveDisplay.tLag;
    const tUnit = displayUnits.time.label;
    const flipFlop = ka < ke;
    badges.push(apparentParameters ? 'Apparent (F unknown)' : `F = ${formatDisplayNumber(bioavailability ?? 1)}`);
    if (tLag !== undefined) {
      badges.push(`t_lag = ${formatDisplayNumber(tLag)} ${tUnit}`);
    }

    const eqNotes: string[] = [
      flipFlop
        ? 'Flip-flop kinetics active (ka < ke): the slower terminal phase is governed by absorption rate ka rather than systemic elimination ke.'
        : 'Standard absorption-faster-than-elimination branch (ka > ke).',
    ];
    if (tLag !== undefined) {
      eqNotes.push(
        lagTimeRationale ??
          `Absorption Lag Time t_lag = ${formatDisplayNumber(tLag)} ${tUnit} enforces C(t) = 0 for t ≤ t_lag and time-shifted absorption (t − t_lag) for t > t_lag.`,
      );
    }

    steps.push({
      id: 'comp-model-equation',
      title:
        tLag !== undefined
          ? '1-Compartment Extravascular Time-Shifted Bateman Equation (+t_lag)'
          : '1-Compartment Extravascular Bateman Equation',
      symbolicLatex:
        tLag !== undefined
          ? 'C(t) = \\begin{cases} 0, & t \\le t_{\\text{lag}} \\\\ \\dfrac{F \\cdot D}{V_d}\\cdot \\dfrac{k_a}{k_a - k_e}\\left(e^{-k_e (t - t_{\\text{lag}})} - e^{-k_a (t - t_{\\text{lag}})}\\right), & t > t_{\\text{lag}} \\end{cases}'
          : 'C(t) = \\frac{F \\cdot D}{V_d}\\cdot \\frac{k_a}{k_a - k_e}\\left(e^{-k_e t} - e^{-k_a t}\\right)',
      substitutedLatex:
        tLag !== undefined
          ? `C(t) = ${formatLatexNumber(scale)} \\cdot \\frac{${formatLatexNumber(ka)}}{${formatLatexNumber(ka)} - ${formatLatexNumber(ke)}}\\left(e^{-${formatLatexNumber(ke)}(t - ${formatLatexNumber(tLag)})} - e^{-${formatLatexNumber(ka)}(t - ${formatLatexNumber(tLag)})}\\right) \\; (t > ${formatLatexQuantity(tLag, tUnit)}), \\quad C(t) = 0 \\; (t \\le ${formatLatexQuantity(tLag, tUnit)})`
          : `C(t) = ${formatLatexNumber(scale)} \\cdot \\frac{${formatLatexNumber(ka)}}{${formatLatexNumber(ka)} - ${formatLatexNumber(ke)}}\\left(e^{-${formatLatexNumber(ke)}\\,t} - e^{-${formatLatexNumber(ka)}\\,t}\\right)`,
      resultValue: tLag !== undefined ? tLag : scale,
      resultFormatted: formatDisplayNumber(tLag !== undefined ? tLag : scale),
      resultUnit: tLag !== undefined ? tUnit : cUnit,
      intermediates: [
        makeNumericIntermediate('Scale (F·D / Vd)', scale, { symbolLatex: 'S_0', unit: cUnit }),
        makeNumericIntermediate('Absorption Rate (ka)', ka, { symbolLatex: 'k_a', unit: rUnit }),
        makeNumericIntermediate('Elimination Rate (ke)', ke, { symbolLatex: 'k_e', unit: rUnit }),
        ...(tLag !== undefined
          ? [
              makeNumericIntermediate('Absorption Lag Time (t_lag)', tLag, {
                symbolLatex: 't_{\\text{lag}}',
                unit: tUnit,
              }),
            ]
          : []),
      ],
      notes: eqNotes,
    });

    const vdSym = apparentParameters ? 'V_d/F' : 'V_d';
    const clSym = apparentParameters ? 'CL/F' : 'CL';
    steps.push({
      id: 'comp-physiological-params',
      title: apparentParameters
        ? 'Apparent Extravascular Parameters (Vd/F, CL/F, Half-Lives)'
        : 'Bioavailability-Adjusted Parameters (Vd, CL, Half-Lives)',
      symbolicLatex: apparentParameters
        ? 'V_d/F = \\frac{D}{S_0}, \\quad CL/F = (V_d/F)\\cdot k_e, \\quad t_{1/2,a} = \\frac{\\ln 2}{k_a}, \\quad t_{1/2} = \\frac{\\ln 2}{k_e}'
        : 'V_d = \\frac{F \\cdot D}{S_0}, \\quad CL = V_d \\cdot k_e, \\quad t_{1/2,a} = \\frac{\\ln 2}{k_a}, \\quad t_{1/2} = \\frac{\\ln 2}{k_e}',
      substitutedLatex: `${vdSym} = \\frac{${numeratorLatex}}{${formatLatexNumber(scale)}${scaleTerm}} = ${formatLatexQuantity(vd, vUnit)}, \\quad ${clSym} = ${formatLatexNumber(vd)} \\times ${formatLatexNumber(ke)} = ${formatLatexQuantity(cl, clUnit)}, \\quad t_{1/2,a} = \\frac{0.69315}{${formatLatexNumber(ka)}} = ${formatLatexQuantity(tHalfKa, hlUnit)}, \\quad t_{1/2} = \\frac{0.69315}{${formatLatexNumber(ke)}} = ${formatLatexQuantity(tHalfKe, hlUnit)}`,
      resultValue: cl,
      resultFormatted: formatDisplayNumber(cl),
      resultUnit: clUnit,
      intermediates: [
        makeNumericIntermediate(apparentParameters ? 'Vd/F' : 'Vd', vd, { unit: vUnit }),
        makeNumericIntermediate(apparentParameters ? 'CL/F' : 'CL', cl, { unit: clUnit }),
        makeNumericIntermediate('t½,a', tHalfKa, { symbolLatex: 't_{1/2,a}', unit: hlUnit }),
        makeNumericIntermediate('t½', tHalfKe, { symbolLatex: 't_{1/2}', unit: hlUnit }),
      ],
      notes: [
        apparentParameters
          ? 'Bioavailability F was not entered; parameters are reported explicitly as Apparent Parameters (CL/F, Vd/F).'
          : `True systemic clearance and volume computed using user-supplied bioavailability F = ${formatDisplayNumber(bioavailability ?? 1)}.`,
      ],
    });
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

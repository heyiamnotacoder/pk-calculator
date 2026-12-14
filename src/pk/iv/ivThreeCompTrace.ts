import {
  type CompartmentalDoseScale,
  type CompartmentalModelSteps,
} from '../compartmental/compartmentalDerivationTrace';
import { type ModelCurveParameters,
  getCurveSteadyStateInterval,
} from '../compartmental/compartmentalTypes';
import {
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
} from '../core/derivationTraceTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import {
  type CompartmentalParameterKey,
  type ParameterEstimate,
} from '../fitting/parameterUncertainty';
import { steadyStateAccumulationFactor } from '../kinetics/steadyStateMath';
import { type DerivedDisplayUnits } from '../core/types';

function formatOptionalLatexQuantity(value: number | null, unit: string): string {
  return value !== null && Number.isFinite(value)
    ? formatLatexQuantity(value, unit)
    : '\\text{N/A}';
}

function pushIfFinite(
  list: DerivationIntermediateValue[],
  label: string,
  value: number | null,
  options: { readonly symbolLatex?: string; readonly unit?: string },
): void {
  if (value !== null && Number.isFinite(value)) {
    list.push(makeNumericIntermediate(label, value, options));
  }
}

export function buildIvThreeCompCompartmentalSteps(args: {
  readonly modelId: '3comp-iv-bolus' | '3comp-iv-infusion';
  readonly curveDisplay:
    | Extract<ModelCurveParameters, { readonly kind: 'iv-bolus' }>
    | Extract<ModelCurveParameters, { readonly kind: 'iv-infusion' }>;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>>;
  readonly tInfAutoEstimated?: boolean;
  readonly displayUnits: DerivedDisplayUnits;
} & CompartmentalDoseScale): CompartmentalModelSteps {
  const {
    modelId,
    curveDisplay,
    parameters: p,
    tInfAutoEstimated,
    numeratorLatex,
    scaleTerm,
    displayUnits,
  } = args;

  const isInfusion = modelId === '3comp-iv-infusion' && curveDisplay.kind === 'iv-infusion';
  const tUnit = displayUnits.time.label;
  const cUnit = displayUnits.concentration.label;
  const rUnit = displayUnits.rateConstant.label;
  const clUnit = displayUnits.clearance.label;
  const vUnit = displayUnits.volume.label;
  const hlUnit = displayUnits.halfLife.label;

  const A = p.A.display!;
  const alpha = p.alpha.display!;
  const B = p.B.display!;
  const beta = p.beta.display!;
  const C = p.C.display!;
  const gamma = p.gamma.display!;
  const k10 = p.k10.display;
  const k12 = p.k12.display;
  const k21 = p.k21.display;
  const k13 = p.k13.display;
  const k31 = p.k31.display;
  const vc = p.vc.display;
  const v2 = p.v2.display;
  const v3 = p.v3.display;
  const cl = p.cl.display;
  const q2 = p.q2.display;
  const q3 = p.q3.display;
  const vd = p.vd.display;
  const vss = p.vss.display;
  const tHalfAlpha = p.tHalfAlpha.display;
  const tHalfBeta = p.tHalfBeta.display;
  const tHalfGamma = p.tHalfGamma.display;

  const c0 = A + B + C;
  const a1 = (A * (beta + gamma) + B * (alpha + gamma) + C * (alpha + beta)) / c0;
  const a0 = (A * beta * gamma + B * alpha * gamma + C * alpha * beta) / c0;

  const tau = getCurveSteadyStateInterval(curveDisplay) ?? undefined;
  const isSteadyState = tau !== undefined && tau > 0;
  const badges: string[] = isSteadyState
    ? [`Steady-State (τ = ${formatDisplayNumber(tau)} ${tUnit})`]
    : [];
  const steps: DerivationStep[] = [];
  const ssIntermediates: DerivationIntermediateValue[] = isSteadyState
    ? [
        makeNumericIntermediate('Dosing Interval (τ)', tau, { symbolLatex: '\\tau', unit: tUnit }),
        makeNumericIntermediate('Accumulation Factor (R_α)', steadyStateAccumulationFactor(alpha, tau), {
          symbolLatex: 'R_\\alpha',
        }),
        makeNumericIntermediate('Accumulation Factor (R_β)', steadyStateAccumulationFactor(beta, tau), {
          symbolLatex: 'R_\\beta',
        }),
        makeNumericIntermediate('Accumulation Factor (R_γ)', steadyStateAccumulationFactor(gamma, tau), {
          symbolLatex: 'R_\\gamma',
        }),
      ]
    : [];

  if (isInfusion) {
    const tInf = curveDisplay.infusionDuration;
    badges.push(`T_inf = ${formatDisplayNumber(tInf)} ${tUnit}`);
    steps.push({
      id: 'comp-model-equation',
      title: isSteadyState
        ? '3-Compartment Steady-State Zero-Order IV Infusion Equation'
        : '3-Compartment Zero-Order IV Infusion Tri-Exponential Equation',
      symbolicLatex: isSteadyState
        ? 'C_{ss}(t) = A\\,g_{ss}(\\alpha, t, T_{\\text{inf}}, \\tau) + B\\,g_{ss}(\\beta, t, T_{\\text{inf}}, \\tau) + C\\,g_{ss}(\\gamma, t, T_{\\text{inf}}, \\tau), \\quad R(\\lambda_i, \\tau) = \\frac{1}{1 - e^{-\\lambda_i \\tau}}'
        : 'C(t) = A\\,g(\\alpha, t, T_{\\text{inf}}) + B\\,g(\\beta, t, T_{\\text{inf}}) + C\\,g(\\gamma, t, T_{\\text{inf}}), \\quad g(r, t, T_{\\text{inf}}) = \\frac{1 - e^{-r\\min(t, T_{\\text{inf}})}}{r T_{\\text{inf}}}e^{-r\\max(0, t - T_{\\text{inf}})}',
      substitutedLatex: isSteadyState
        ? `C_{ss}(t) = ${formatLatexNumber(A)}\\,g_{ss}(${formatLatexNumber(alpha)}, t, ${formatLatexNumber(tInf)}, ${formatLatexNumber(tau)}) + ${formatLatexNumber(B)}\\,g_{ss}(${formatLatexNumber(beta)}, t, ${formatLatexNumber(tInf)}, ${formatLatexNumber(tau)}) + ${formatLatexNumber(C)}\\,g_{ss}(${formatLatexNumber(gamma)}, t, ${formatLatexNumber(tInf)}, ${formatLatexNumber(tau)})`
        : `C(t) = ${formatLatexNumber(A)}\\,g(${formatLatexNumber(alpha)}, t, ${formatLatexNumber(tInf)}) + ${formatLatexNumber(B)}\\,g(${formatLatexNumber(beta)}, t, ${formatLatexNumber(tInf)}) + ${formatLatexNumber(C)}\\,g(${formatLatexNumber(gamma)}, t, ${formatLatexNumber(tInf)})`,
      resultValue: c0,
      resultFormatted: formatDisplayNumber(c0),
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('A (bolus-equiv.)', A, { symbolLatex: 'A', unit: cUnit }),
        makeNumericIntermediate('α', alpha, { symbolLatex: '\\alpha', unit: rUnit }),
        makeNumericIntermediate('B (bolus-equiv.)', B, { symbolLatex: 'B', unit: cUnit }),
        makeNumericIntermediate('β', beta, { symbolLatex: '\\beta', unit: rUnit }),
        makeNumericIntermediate('C (bolus-equiv.)', C, { symbolLatex: 'C', unit: cUnit }),
        makeNumericIntermediate('γ', gamma, { symbolLatex: '\\gamma', unit: rUnit }),
        makeNumericIntermediate('T_inf', tInf, { symbolLatex: 'T_{\\text{inf}}', unit: tUnit }),
        ...ssIntermediates,
      ],
      notes: [
        tInfAutoEstimated
          ? `Uses exact integrated zero-order infusion basis across all three exponential phases over auto-estimated T_inf = ${formatDisplayNumber(tInf)} ${tUnit} (+1 parameter in AICc/BIC).`
          : `Uses exact integrated zero-order infusion basis across all three exponential phases over user-supplied T_inf = ${formatDisplayNumber(tInf)} ${tUnit}.`,
      ],
    });
  } else {
    steps.push({
      id: 'comp-model-equation',
      title: isSteadyState
        ? '3-Compartment Steady-State IV Bolus Tri-Exponential Equation'
        : '3-Compartment IV Bolus Tri-Exponential Equation',
      symbolicLatex: isSteadyState
        ? 'C_{ss}(t) = \\frac{A}{1 - e^{-\\alpha\\tau}}\\,e^{-\\alpha t} + \\frac{B}{1 - e^{-\\beta\\tau}}\\,e^{-\\beta t} + \\frac{C}{1 - e^{-\\gamma\\tau}}\\,e^{-\\gamma t} \\quad (\\alpha > \\beta > \\gamma)'
        : 'C(t) = A\\,e^{-\\alpha t} + B\\,e^{-\\beta t} + C\\,e^{-\\gamma t} \\quad (\\alpha > \\beta > \\gamma)',
      substitutedLatex: isSteadyState
        ? `C_{ss}(t) = \\frac{${formatLatexNumber(A)}}{1 - e^{-${formatLatexNumber(alpha)}\\cdot ${formatLatexNumber(tau)}}}\\,e^{-${formatLatexNumber(alpha)}\\,t} + \\frac{${formatLatexNumber(B)}}{1 - e^{-${formatLatexNumber(beta)}\\cdot ${formatLatexNumber(tau)}}}\\,e^{-${formatLatexNumber(beta)}\\,t} + \\frac{${formatLatexNumber(C)}}{1 - e^{-${formatLatexNumber(gamma)}\\cdot ${formatLatexNumber(tau)}}}\\,e^{-${formatLatexNumber(gamma)}\\,t}`
        : `C(t) = ${formatLatexNumber(A)}\\,e^{-${formatLatexNumber(alpha)}\\,t} + ${formatLatexNumber(B)}\\,e^{-${formatLatexNumber(beta)}\\,t} + ${formatLatexNumber(C)}\\,e^{-${formatLatexNumber(gamma)}\\,t}`,
      resultValue: c0,
      resultFormatted: formatDisplayNumber(c0),
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('Rapid Intercept (A)', A, { symbolLatex: 'A', unit: cUnit }),
        makeNumericIntermediate('Rapid Rate (α)', alpha, { symbolLatex: '\\alpha', unit: rUnit }),
        makeNumericIntermediate('Intermediate Intercept (B)', B, { symbolLatex: 'B', unit: cUnit }),
        makeNumericIntermediate('Intermediate Rate (β)', beta, { symbolLatex: '\\beta', unit: rUnit }),
        makeNumericIntermediate('Terminal Intercept (C)', C, { symbolLatex: 'C', unit: cUnit }),
        makeNumericIntermediate('Terminal Rate (γ)', gamma, { symbolLatex: '\\gamma', unit: rUnit }),
        ...ssIntermediates,
      ],
      notes: [
        'Fitted by Stage 1 double Feathering (γ → β → α) + deterministic micro-parameter fallback seeds → Stage 2 weighted Levenberg–Marquardt with α > β > γ ordering.',
      ],
    });
  }

  const microIntermediates: DerivationIntermediateValue[] = [];
  pushIfFinite(microIntermediates, 'k₂₁ (shallow return)', k21, { symbolLatex: 'k_{21}', unit: rUnit });
  pushIfFinite(microIntermediates, 'k₃₁ (deep return)', k31, { symbolLatex: 'k_{31}', unit: rUnit });
  pushIfFinite(microIntermediates, 'k₁₀ (elimination)', k10, { symbolLatex: 'k_{10}', unit: rUnit });
  pushIfFinite(microIntermediates, 'k₁₂ (central → shallow)', k12, { symbolLatex: 'k_{12}', unit: rUnit });
  pushIfFinite(microIntermediates, 'k₁₃ (central → deep)', k13, { symbolLatex: 'k_{13}', unit: rUnit });

  steps.push({
    id: 'comp-micro-rates',
    title: 'Mammillary Macro-to-Micro Rate Constant Derivation (k₂₁, k₃₁, k₁₀, k₁₂, k₁₃)',
    symbolicLatex:
      'a_1 = \\frac{A(\\beta+\\gamma) + B(\\alpha+\\gamma) + C(\\alpha+\\beta)}{A+B+C}, \\quad a_0 = \\frac{A\\beta\\gamma + B\\alpha\\gamma + C\\alpha\\beta}{A+B+C}, \\quad k_{21}, k_{31} = \\frac{a_1 \\pm \\sqrt{a_1^2 - 4a_0}}{2}, \\quad k_{10} = \\frac{\\alpha\\beta\\gamma}{k_{21}k_{31}}, \\quad k_{12} = \\frac{(\\alpha - k_{21})(k_{21} - \\beta)(k_{21} - \\gamma)}{k_{21}(k_{21} - k_{31})}, \\quad k_{13} = \\frac{(\\alpha - k_{31})(\\beta - k_{31})(k_{31} - \\gamma)}{k_{31}(k_{21} - k_{31})}',
    substitutedLatex: `a_1 = ${formatOptionalLatexQuantity(a1, rUnit)}, \\quad a_0 = ${formatLatexNumber(a0)}, \\quad k_{21} = ${formatOptionalLatexQuantity(k21, rUnit)}, \\quad k_{31} = ${formatOptionalLatexQuantity(k31, rUnit)}, \\quad k_{10} = ${formatOptionalLatexQuantity(k10, rUnit)}, \\quad k_{12} = ${formatOptionalLatexQuantity(k12, rUnit)}, \\quad k_{13} = ${formatOptionalLatexQuantity(k13, rUnit)}`,
    resultValue: k10,
    resultFormatted: k10 !== null ? formatDisplayNumber(k10) : null,
    resultUnit: k10 !== null ? rUnit : undefined,
    intermediates: microIntermediates,
    notes: [
      k10 !== null
        ? 'Exact Laplace-domain algebraic inversion of the 3-compartment mammillary system with canonical peripheral ordering k₂₁ > k₃₁ (shallow vs. deep tissue).'
        : 'Mammillary micro-rate inversion is degenerate because fitted exponential phases collapsed.',
    ],
  });

  const physioIntermediates: DerivationIntermediateValue[] = [];
  pushIfFinite(physioIntermediates, 'Vc', vc, { symbolLatex: 'V_c', unit: vUnit });
  pushIfFinite(physioIntermediates, 'V₂', v2, { symbolLatex: 'V_2', unit: vUnit });
  pushIfFinite(physioIntermediates, 'V₃', v3, { symbolLatex: 'V_3', unit: vUnit });
  pushIfFinite(physioIntermediates, 'CL', cl, { symbolLatex: 'CL', unit: clUnit });
  pushIfFinite(physioIntermediates, 'Q₂', q2, { symbolLatex: 'Q_2', unit: clUnit });
  pushIfFinite(physioIntermediates, 'Q₃', q3, { symbolLatex: 'Q_3', unit: clUnit });
  pushIfFinite(physioIntermediates, 'Vd,γ', vd, { symbolLatex: 'V_{d,\\gamma}', unit: vUnit });
  pushIfFinite(physioIntermediates, 'Vss', vss, { symbolLatex: 'V_{ss}', unit: vUnit });
  pushIfFinite(physioIntermediates, 't½,α', tHalfAlpha, { symbolLatex: 't_{1/2,\\alpha}', unit: hlUnit });
  pushIfFinite(physioIntermediates, 't½,β', tHalfBeta, { symbolLatex: 't_{1/2,\\beta}', unit: hlUnit });
  pushIfFinite(physioIntermediates, 't½,γ', tHalfGamma, { symbolLatex: 't_{1/2,\\gamma}', unit: hlUnit });

  steps.push({
    id: 'comp-physiological-params',
    title: 'Physiological Clearances, Volumes & Tri-Exponential Half-Lives',
    symbolicLatex:
      'V_c = \\frac{D}{A + B + C}, \\quad CL = \\frac{D}{A/\\alpha + B/\\beta + C/\\gamma}, \\quad Q_2 = V_c k_{12}, \\quad V_2 = V_c\\frac{k_{12}}{k_{21}}, \\quad Q_3 = V_c k_{13}, \\quad V_3 = V_c\\frac{k_{13}}{k_{31}}, \\quad V_{d,\\gamma} = \\frac{CL}{\\gamma}, \\quad V_{ss} = V_c + V_2 + V_3, \\quad t_{1/2,i} = \\frac{\\ln 2}{\\lambda_i}',
    substitutedLatex: `V_c = \\frac{${numeratorLatex}}{${formatLatexNumber(c0)}${scaleTerm}} = ${formatOptionalLatexQuantity(vc, vUnit)}, \\quad CL = ${formatOptionalLatexQuantity(cl, clUnit)}, \\quad Q_2 = ${formatOptionalLatexQuantity(q2, clUnit)}, \\quad V_2 = ${formatOptionalLatexQuantity(v2, vUnit)}, \\quad Q_3 = ${formatOptionalLatexQuantity(q3, clUnit)}, \\quad V_3 = ${formatOptionalLatexQuantity(v3, vUnit)}, \\quad V_{d,\\gamma} = ${formatOptionalLatexQuantity(vd, vUnit)}, \\quad V_{ss} = ${formatOptionalLatexQuantity(vss, vUnit)}, \\quad t_{1/2,\\alpha} = ${formatOptionalLatexQuantity(tHalfAlpha, hlUnit)}, \\quad t_{1/2,\\beta} = ${formatOptionalLatexQuantity(tHalfBeta, hlUnit)}, \\quad t_{1/2,\\gamma} = ${formatOptionalLatexQuantity(tHalfGamma, hlUnit)}`,
    resultValue: cl,
    resultFormatted: cl !== null ? formatDisplayNumber(cl) : null,
    resultUnit: cl !== null ? clUnit : undefined,
    intermediates: physioIntermediates,
    notes: [
      'Total analytical area equals A/α + B/β + C/γ, giving model-based systemic clearance CL = D / (A/α + B/β + C/γ) and steady-state volume Vss = Vc + V₂ + V₃.',
    ],
  });

  return { steps, badges };
}

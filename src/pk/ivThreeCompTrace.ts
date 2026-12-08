import { type ModelCurveParameters } from './compartmentalTypes';
import {
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  type DerivationStep,
} from './derivationTraceTypes';
import { formatDisplayNumber } from './numericFormat';
import {
  type CompartmentalParameterKey,
  type ParameterEstimate,
} from './parameterUncertainty';
import { type DerivedDisplayUnits } from './types';

export function buildIvThreeCompCompartmentalSteps(args: {
  readonly modelId: '3comp-iv-bolus' | '3comp-iv-infusion';
  readonly curveDisplay:
    | Extract<ModelCurveParameters, { readonly kind: 'iv-bolus' }>
    | Extract<ModelCurveParameters, { readonly kind: 'iv-infusion' }>;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>>;
  readonly tInfAutoEstimated?: boolean;
  readonly numeratorLatex: string;
  readonly scaleTerm: string;
  readonly displayUnits: DerivedDisplayUnits;
}): { readonly steps: readonly DerivationStep[]; readonly badges: readonly string[] } {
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
  const k10 = p.k10.display!;
  const k12 = p.k12.display!;
  const k21 = p.k21.display!;
  const k13 = p.k13.display!;
  const k31 = p.k31.display!;
  const vc = p.vc.display!;
  const v2 = p.v2.display!;
  const v3 = p.v3.display!;
  const cl = p.cl.display!;
  const q2 = p.q2.display!;
  const q3 = p.q3.display!;
  const vd = p.vd.display!;
  const vss = p.vss.display!;
  const tHalfAlpha = p.tHalfAlpha.display!;
  const tHalfBeta = p.tHalfBeta.display!;
  const tHalfGamma = p.tHalfGamma.display!;

  const c0 = A + B + C;
  const a1 = (A * (beta + gamma) + B * (alpha + gamma) + C * (alpha + beta)) / c0;
  const a0 = (A * beta * gamma + B * alpha * gamma + C * alpha * beta) / c0;

  const badges: string[] = [];
  const steps: DerivationStep[] = [];

  if (isInfusion) {
    const tInf = curveDisplay.infusionDuration;
    badges.push(`T_inf = ${formatDisplayNumber(tInf)} ${tUnit}`);
    steps.push({
      id: 'comp-model-equation',
      title: '3-Compartment Zero-Order IV Infusion Tri-Exponential Equation',
      symbolicLatex:
        'C(t) = A\\,g(\\alpha, t, T_{\\text{inf}}) + B\\,g(\\beta, t, T_{\\text{inf}}) + C\\,g(\\gamma, t, T_{\\text{inf}}), \\quad g(r, t, T_{\\text{inf}}) = \\frac{1 - e^{-r\\min(t, T_{\\text{inf}})}}{r T_{\\text{inf}}}e^{-r\\max(0, t - T_{\\text{inf}})}',
      substitutedLatex: `C(t) = ${formatLatexNumber(A)}\\,g(${formatLatexNumber(alpha)}, t, ${formatLatexNumber(tInf)}) + ${formatLatexNumber(B)}\\,g(${formatLatexNumber(beta)}, t, ${formatLatexNumber(tInf)}) + ${formatLatexNumber(C)}\\,g(${formatLatexNumber(gamma)}, t, ${formatLatexNumber(tInf)})`,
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
      title: '3-Compartment IV Bolus Tri-Exponential Equation',
      symbolicLatex:
        'C(t) = A\\,e^{-\\alpha t} + B\\,e^{-\\beta t} + C\\,e^{-\\gamma t} \\quad (\\alpha > \\beta > \\gamma)',
      substitutedLatex: `C(t) = ${formatLatexNumber(A)}\\,e^{-${formatLatexNumber(alpha)}\\,t} + ${formatLatexNumber(B)}\\,e^{-${formatLatexNumber(beta)}\\,t} + ${formatLatexNumber(C)}\\,e^{-${formatLatexNumber(gamma)}\\,t}`,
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
      ],
      notes: [
        'Fitted by Stage 1 double Feathering (γ → β → α) + deterministic micro-parameter fallback seeds → Stage 2 weighted Levenberg–Marquardt with α > β > γ ordering.',
      ],
    });
  }

  steps.push({
    id: 'comp-micro-rates',
    title: 'Mammillary Macro-to-Micro Rate Constant Derivation (k₂₁, k₃₁, k₁₀, k₁₂, k₁₃)',
    symbolicLatex:
      'a_1 = \\frac{A(\\beta+\\gamma) + B(\\alpha+\\gamma) + C(\\alpha+\\beta)}{A+B+C}, \\quad a_0 = \\frac{A\\beta\\gamma + B\\alpha\\gamma + C\\alpha\\beta}{A+B+C}, \\quad k_{21}, k_{31} = \\frac{a_1 \\pm \\sqrt{a_1^2 - 4a_0}}{2}, \\quad k_{10} = \\frac{\\alpha\\beta\\gamma}{k_{21}k_{31}}, \\quad k_{12} = \\frac{(\\alpha - k_{21})(k_{21} - \\beta)(k_{21} - \\gamma)}{k_{21}(k_{21} - k_{31})}, \\quad k_{13} = \\frac{(\\alpha - k_{31})(\\beta - k_{31})(k_{31} - \\gamma)}{k_{31}(k_{21} - k_{31})}',
    substitutedLatex: `a_1 = ${formatLatexQuantity(a1, rUnit)}, \\quad a_0 = ${formatLatexNumber(a0)}, \\quad k_{21} = ${formatLatexQuantity(k21, rUnit)}, \\quad k_{31} = ${formatLatexQuantity(k31, rUnit)}, \\quad k_{10} = ${formatLatexQuantity(k10, rUnit)}, \\quad k_{12} = ${formatLatexQuantity(k12, rUnit)}, \\quad k_{13} = ${formatLatexQuantity(k13, rUnit)}`,
    resultValue: k10,
    resultFormatted: formatDisplayNumber(k10),
    resultUnit: rUnit,
    intermediates: [
      makeNumericIntermediate('k₂₁ (shallow return)', k21, { symbolLatex: 'k_{21}', unit: rUnit }),
      makeNumericIntermediate('k₃₁ (deep return)', k31, { symbolLatex: 'k_{31}', unit: rUnit }),
      makeNumericIntermediate('k₁₀ (elimination)', k10, { symbolLatex: 'k_{10}', unit: rUnit }),
      makeNumericIntermediate('k₁₂ (central → shallow)', k12, { symbolLatex: 'k_{12}', unit: rUnit }),
      makeNumericIntermediate('k₁₃ (central → deep)', k13, { symbolLatex: 'k_{13}', unit: rUnit }),
    ],
    notes: [
      'Exact Laplace-domain algebraic inversion of the 3-compartment mammillary system with canonical peripheral ordering k₂₁ > k₃₁ (shallow vs. deep tissue).',
    ],
  });

  steps.push({
    id: 'comp-physiological-params',
    title: 'Physiological Clearances, Volumes & Tri-Exponential Half-Lives',
    symbolicLatex:
      'V_c = \\frac{D}{A + B + C}, \\quad CL = \\frac{D}{A/\\alpha + B/\\beta + C/\\gamma}, \\quad Q_2 = V_c k_{12}, \\quad V_2 = V_c\\frac{k_{12}}{k_{21}}, \\quad Q_3 = V_c k_{13}, \\quad V_3 = V_c\\frac{k_{13}}{k_{31}}, \\quad V_{d,\\gamma} = \\frac{CL}{\\gamma}, \\quad V_{ss} = V_c + V_2 + V_3, \\quad t_{1/2,i} = \\frac{\\ln 2}{\\lambda_i}',
    substitutedLatex: `V_c = \\frac{${numeratorLatex}}{${formatLatexNumber(c0)}${scaleTerm}} = ${formatLatexQuantity(vc, vUnit)}, \\quad CL = ${formatLatexQuantity(cl, clUnit)}, \\quad Q_2 = ${formatLatexQuantity(q2, clUnit)}, \\quad V_2 = ${formatLatexQuantity(v2, vUnit)}, \\quad Q_3 = ${formatLatexQuantity(q3, clUnit)}, \\quad V_3 = ${formatLatexQuantity(v3, vUnit)}, \\quad V_{d,\\gamma} = ${formatLatexQuantity(vd, vUnit)}, \\quad V_{ss} = ${formatLatexQuantity(vss, vUnit)}, \\quad t_{1/2,\\alpha} = ${formatLatexQuantity(tHalfAlpha, hlUnit)}, \\quad t_{1/2,\\beta} = ${formatLatexQuantity(tHalfBeta, hlUnit)}, \\quad t_{1/2,\\gamma} = ${formatLatexQuantity(tHalfGamma, hlUnit)}`,
    resultValue: cl,
    resultFormatted: formatDisplayNumber(cl),
    resultUnit: clUnit,
    intermediates: [
      makeNumericIntermediate('Vc', vc, { symbolLatex: 'V_c', unit: vUnit }),
      makeNumericIntermediate('V₂', v2, { symbolLatex: 'V_2', unit: vUnit }),
      makeNumericIntermediate('V₃', v3, { symbolLatex: 'V_3', unit: vUnit }),
      makeNumericIntermediate('CL', cl, { symbolLatex: 'CL', unit: clUnit }),
      makeNumericIntermediate('Q₂', q2, { symbolLatex: 'Q_2', unit: clUnit }),
      makeNumericIntermediate('Q₃', q3, { symbolLatex: 'Q_3', unit: clUnit }),
      makeNumericIntermediate('Vd,γ', vd, { symbolLatex: 'V_{d,\\gamma}', unit: vUnit }),
      makeNumericIntermediate('Vss', vss, { symbolLatex: 'V_{ss}', unit: vUnit }),
      makeNumericIntermediate('t½,α', tHalfAlpha, { symbolLatex: 't_{1/2,\\alpha}', unit: hlUnit }),
      makeNumericIntermediate('t½,β', tHalfBeta, { symbolLatex: 't_{1/2,\\beta}', unit: hlUnit }),
      makeNumericIntermediate('t½,γ', tHalfGamma, { symbolLatex: 't_{1/2,\\gamma}', unit: hlUnit }),
    ],
    notes: [
      'Total analytical area equals A/α + B/β + C/γ, giving model-based systemic clearance CL = D / (A/α + B/β + C/γ) and steady-state volume Vss = Vc + V₂ + V₃.',
    ],
  });

  return { steps, badges };
}

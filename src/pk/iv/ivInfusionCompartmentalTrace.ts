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
} from '../core/derivationTraceTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import {
  type CompartmentalParameterKey,
  type ParameterEstimate,
} from '../fitting/parameterUncertainty';
import { steadyStateAccumulationFactor } from '../kinetics/steadyStateMath';
import { type DerivedDisplayUnits } from '../core/types';

export function buildIvInfusionCompartmentalSteps(args: {
  readonly modelId: '1comp-iv-infusion' | '2comp-iv-infusion';
  readonly curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'iv-infusion' }>;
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

  const tUnit = displayUnits.time.label;
  const cUnit = displayUnits.concentration.label;
  const rUnit = displayUnits.rateConstant.label;
  const clUnit = displayUnits.clearance.label;
  const vUnit = displayUnits.volume.label;
  const hlUnit = displayUnits.halfLife.label;
  const tInf = curveDisplay.infusionDuration;
  const tau = getCurveSteadyStateInterval(curveDisplay) ?? undefined;
  const isSteadyState = tau !== undefined && tau > 0;
  const badges = [
    `T_inf = ${formatDisplayNumber(tInf)} ${tUnit}`,
    ...(isSteadyState ? [`Steady-State (τ = ${formatDisplayNumber(tau)} ${tUnit})`] : []),
  ];

  if (modelId === '1comp-iv-infusion') {
    const A = p.A.display!;
    const k10 = p.k10.display!;
    const cl = p.cl.display!;
    const vd = p.vd.display!;
    const tHalf = p.tHalfBeta.display!;
    const rK = isSteadyState ? steadyStateAccumulationFactor(k10, tau) : null;

    return {
      badges,
      steps: [
        {
          id: 'comp-model-equation',
          title: isSteadyState
            ? '1-Compartment Steady-State Zero-Order IV Infusion Equation'
            : '1-Compartment Zero-Order IV Infusion Equation',
          symbolicLatex: isSteadyState
            ? 'C_{ss}(t) = A\\,g_{ss}(k_{10}, t, T_{\\text{inf}}, \\tau), \\quad g_{ss}(r, t, T_{\\text{inf}}, \\tau) = \\frac{g(r, t, T_{\\text{inf}})}{1 - e^{-r\\tau}}\\; (t \\ge T_{\\text{inf}}) + \\text{prior-dose carryover on } [0, T_{\\text{inf}})'
            : 'C(t) = A \\cdot \\frac{1 - e^{-k_{10}\\min(t, T_{\\text{inf}})}}{k_{10} T_{\\text{inf}}} \\, e^{-k_{10}\\max(0,\\, t - T_{\\text{inf}})}, \\quad A = \\frac{D}{V_d}',
          substitutedLatex: isSteadyState
            ? `C_{ss}(t) = ${formatLatexNumber(A)}\\,g_{ss}(${formatLatexNumber(k10)}, t, ${formatLatexNumber(tInf)}, ${formatLatexNumber(tau)}), \\quad \\frac{1}{1 - e^{-${formatLatexNumber(k10)}\\cdot ${formatLatexNumber(tau)}}} = ${formatLatexNumber(rK!)}`
            : `C(t) = ${formatLatexNumber(A)} \\cdot \\frac{1 - e^{-${formatLatexNumber(k10)}\\min(t, ${formatLatexNumber(tInf)})}}{${formatLatexNumber(k10)}\\cdot ${formatLatexNumber(tInf)}} \\, e^{-${formatLatexNumber(k10)}\\max(0,\\, t - ${formatLatexNumber(tInf)})}`,
          resultValue: A,
          resultFormatted: formatDisplayNumber(A),
          resultUnit: cUnit,
          intermediates: [
            makeNumericIntermediate('Bolus-Equiv. Intercept (A = D/Vd)', A, {
              symbolLatex: 'A',
              unit: cUnit,
            }),
            makeNumericIntermediate('Elimination Rate (k₁₀)', k10, {
              symbolLatex: 'k_{10}',
              unit: rUnit,
            }),
            makeNumericIntermediate('Infusion Duration (T_inf)', tInf, {
              symbolLatex: 'T_{\\text{inf}}',
              unit: tUnit,
            }),
            ...(isSteadyState && rK !== null
              ? [
                  makeNumericIntermediate('Dosing Interval (τ)', tau, {
                    symbolLatex: '\\tau',
                    unit: tUnit,
                  }),
                  makeNumericIntermediate('Accumulation Factor (R)', rK, {
                    symbolLatex: 'R_{k_{10}}',
                  }),
                ]
              : []),
          ],
          notes: [
            tInfAutoEstimated
              ? `Infusion duration T_inf = ${formatDisplayNumber(tInf)} ${tUnit} was auto-estimated from the profile peak/cusp (counted as +1 parameter in AICc/BIC).`
              : `Infusion duration T_inf = ${formatDisplayNumber(tInf)} ${tUnit} was supplied by the user.`,
          ],
        },
        {
          id: 'comp-physiological-params',
          title: 'Physiological Parameter Conversions (Vd, CL, t½)',
          symbolicLatex:
            'V_d = \\frac{D}{A}, \\quad CL = V_d \\cdot k_{10}, \\quad t_{1/2} = \\frac{\\ln 2}{k_{10}}',
          substitutedLatex: `V_d = \\frac{${numeratorLatex}}{${formatLatexNumber(A)}${scaleTerm}} = ${formatLatexQuantity(vd, vUnit)}, \\quad CL = ${formatLatexNumber(vd)} \\times ${formatLatexNumber(k10)} = ${formatLatexQuantity(cl, clUnit)}, \\quad t_{1/2} = \\frac{0.69315}{${formatLatexNumber(k10)}} = ${formatLatexQuantity(tHalf, hlUnit)}`,
          resultValue: cl,
          resultFormatted: formatDisplayNumber(cl),
          resultUnit: clUnit,
          intermediates: [
            makeNumericIntermediate('Vd', vd, { symbolLatex: 'V_d', unit: vUnit }),
            makeNumericIntermediate('CL', cl, { symbolLatex: 'CL', unit: clUnit }),
            makeNumericIntermediate('t½', tHalf, { symbolLatex: 't_{1/2}', unit: hlUnit }),
          ],
          notes: [
            'Constant-rate input k₀ = D / T_inf is integrated exactly across the infusion window [0, T_inf].',
          ],
        },
      ],
    };
  }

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
  const rAlpha = isSteadyState ? steadyStateAccumulationFactor(alpha, tau) : null;
  const rBeta = isSteadyState ? steadyStateAccumulationFactor(beta, tau) : null;

  return {
    badges,
    steps: [
      {
        id: 'comp-model-equation',
        title: isSteadyState
          ? '2-Compartment Steady-State Zero-Order IV Infusion Equation'
          : '2-Compartment Zero-Order IV Infusion Equation',
        symbolicLatex: isSteadyState
          ? 'C_{ss}(t) = A\\,g_{ss}(\\alpha, t, T_{\\text{inf}}, \\tau) + B\\,g_{ss}(\\beta, t, T_{\\text{inf}}, \\tau), \\quad R(\\lambda_i, \\tau) = \\frac{1}{1 - e^{-\\lambda_i \\tau}}'
          : 'C(t) = A\\,g(\\alpha, t, T_{\\text{inf}}) + B\\,g(\\beta, t, T_{\\text{inf}}), \\quad g(r, t, T_{\\text{inf}}) = \\frac{1 - e^{-r\\min(t, T_{\\text{inf}})}}{r T_{\\text{inf}}}e^{-r\\max(0, t - T_{\\text{inf}})}',
        substitutedLatex: isSteadyState
          ? `C_{ss}(t) = ${formatLatexNumber(A)}\\,g_{ss}(${formatLatexNumber(alpha)}, t, ${formatLatexNumber(tInf)}, ${formatLatexNumber(tau)}) + ${formatLatexNumber(B)}\\,g_{ss}(${formatLatexNumber(beta)}, t, ${formatLatexNumber(tInf)}, ${formatLatexNumber(tau)})`
          : `C(t) = ${formatLatexNumber(A)}\\,g(${formatLatexNumber(alpha)}, t, ${formatLatexNumber(tInf)}) + ${formatLatexNumber(B)}\\,g(${formatLatexNumber(beta)}, t, ${formatLatexNumber(tInf)})`,
        resultValue: A + B,
        resultFormatted: formatDisplayNumber(A + B),
        resultUnit: cUnit,
        intermediates: [
          makeNumericIntermediate('A (bolus-equiv.)', A, { symbolLatex: 'A', unit: cUnit }),
          makeNumericIntermediate('α', alpha, { symbolLatex: '\\alpha', unit: rUnit }),
          makeNumericIntermediate('B (bolus-equiv.)', B, { symbolLatex: 'B', unit: cUnit }),
          makeNumericIntermediate('β', beta, { symbolLatex: '\\beta', unit: rUnit }),
          makeNumericIntermediate('T_inf', tInf, { symbolLatex: 'T_{\\text{inf}}', unit: tUnit }),
          ...(isSteadyState && rAlpha !== null && rBeta !== null
            ? [
                makeNumericIntermediate('Dosing Interval (τ)', tau, {
                  symbolLatex: '\\tau',
                  unit: tUnit,
                }),
                makeNumericIntermediate('Accumulation Factor (R_α)', rAlpha, {
                  symbolLatex: 'R_\\alpha',
                }),
                makeNumericIntermediate('Accumulation Factor (R_β)', rBeta, {
                  symbolLatex: 'R_\\beta',
                }),
              ]
            : []),
        ],
        notes: [
          tInfAutoEstimated
            ? `Uses bolus-equivalent macro intercepts convolved over auto-estimated T_inf = ${formatDisplayNumber(tInf)} ${tUnit} (+1 parameter in AICc/BIC).`
            : `Uses bolus-equivalent macro intercepts convolved over user-supplied T_inf = ${formatDisplayNumber(tInf)} ${tUnit}.`,
        ],
      },
      {
        id: 'comp-micro-rates',
        title: 'Macro-to-Micro Rate Conversions (k₂₁, k₁₀, k₁₂)',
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
        notes: ['Bolus-equivalent macro constants map identically to 2-compartment micro-rate constants.'],
      },
      {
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
        notes: [
          'Area-under-the-curve invariance ensures bolus-equivalent macro constants yield exact systemic CL and Vss.',
        ],
      },
    ],
  };
}

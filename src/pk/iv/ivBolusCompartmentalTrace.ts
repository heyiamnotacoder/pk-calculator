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

export function buildIvBolusCompartmentalSteps(args: {
  readonly modelId: '1comp-iv-bolus' | '2comp-iv-bolus';
  readonly curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'iv-bolus' }>;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>>;
  readonly displayUnits: DerivedDisplayUnits;
} & CompartmentalDoseScale): CompartmentalModelSteps {
  const { modelId, curveDisplay, parameters: p, numeratorLatex, scaleTerm, displayUnits } = args;
  const cUnit = displayUnits.concentration.label;
  const rUnit = displayUnits.rateConstant.label;
  const clUnit = displayUnits.clearance.label;
  const vUnit = displayUnits.volume.label;
  const hlUnit = displayUnits.halfLife.label;
  const tUnit = displayUnits.time.label;
  const tau = getCurveSteadyStateInterval(curveDisplay) ?? undefined;
  const isSteadyState = tau !== undefined && tau > 0;
  const badges = isSteadyState ? [`Steady-State (τ = ${formatDisplayNumber(tau)} ${tUnit})`] : [];

  if (modelId === '1comp-iv-bolus') {
    const A = p.A.display!;
    const k10 = p.k10.display!;
    const cl = p.cl.display!;
    const vd = p.vd.display!;
    const tHalf = p.tHalfBeta.display!;
    const accFactor = isSteadyState ? steadyStateAccumulationFactor(k10, tau) : null;

    return {
      badges,
      steps: [
        {
          id: 'comp-model-equation',
          title: isSteadyState
            ? '1-Compartment IV Bolus Steady-State Concentration–Time Equation'
            : '1-Compartment IV Bolus Concentration–Time Equation',
          symbolicLatex: isSteadyState
            ? 'C_{ss}(t) = \\frac{A}{1 - e^{-k_{10}\\tau}}\\,e^{-k_{10} t} \\; (0 < t \\le \\tau), \\quad C_{ss}(0^-) = C_{ss}(\\tau), \\quad A = \\frac{D}{V_d}'
            : 'C(t) = A\\,e^{-k_{10} t} = \\frac{D}{V_d}\\,e^{-k_{10} t}',
          substitutedLatex: isSteadyState
            ? `C_{ss}(t) = \\frac{${formatLatexNumber(A)}}{1 - e^{-${formatLatexNumber(k10)}\\cdot ${formatLatexNumber(tau)}}}\\,e^{-${formatLatexNumber(k10)}\\,t} = ${formatLatexNumber(A * accFactor!)}\\,e^{-${formatLatexNumber(k10)}\\,t}`
            : `C(t) = ${formatLatexNumber(A)}\\,e^{-${formatLatexNumber(k10)}\\,t}`,
          resultValue: A,
          resultFormatted: formatDisplayNumber(A),
          resultUnit: cUnit,
          intermediates: [
            makeNumericIntermediate('Single-Dose Intercept (A = D/Vd)', A, {
              symbolLatex: 'A',
              unit: cUnit,
            }),
            makeNumericIntermediate('Elimination Rate (k₁₀)', k10, {
              symbolLatex: 'k_{10}',
              unit: rUnit,
            }),
            ...(isSteadyState && accFactor !== null
              ? [
                  makeNumericIntermediate('Dosing Interval (τ)', tau, {
                    symbolLatex: '\\tau',
                    unit: tUnit,
                  }),
                  makeNumericIntermediate('Accumulation Factor (1 / (1 − e^{-k₁₀τ}))', accFactor, {
                    symbolLatex: 'R_{k_{10}}',
                  }),
                ]
              : []),
          ],
          notes: [
            isSteadyState
              ? `Exact periodic steady-state scaling over [0, ${formatDisplayNumber(tau)} ${tUnit}] recovers single-dose intercept A = D/Vd directly.`
              : 'Monoexponential single-compartment elimination following instantaneous IV bolus input.',
          ],
        },
        {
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
          ? '2-Compartment IV Bolus Steady-State Biexponential Equation'
          : '2-Compartment IV Bolus Biexponential Equation',
        symbolicLatex: isSteadyState
          ? 'C_{ss}(t) = \\frac{A}{1 - e^{-\\alpha\\tau}}\\,e^{-\\alpha t} + \\frac{B}{1 - e^{-\\beta\\tau}}\\,e^{-\\beta t} \\quad (\\alpha > \\beta, \\; 0 < t \\le \\tau)'
          : 'C(t) = A\\,e^{-\\alpha t} + B\\,e^{-\\beta t} \\quad (\\alpha > \\beta)',
        substitutedLatex: isSteadyState
          ? `C_{ss}(t) = \\frac{${formatLatexNumber(A)}}{1 - e^{-${formatLatexNumber(alpha)}\\cdot ${formatLatexNumber(tau)}}}\\,e^{-${formatLatexNumber(alpha)}\\,t} + \\frac{${formatLatexNumber(B)}}{1 - e^{-${formatLatexNumber(beta)}\\cdot ${formatLatexNumber(tau)}}}\\,e^{-${formatLatexNumber(beta)}\\,t}`
          : `C(t) = ${formatLatexNumber(A)}\\,e^{-${formatLatexNumber(alpha)}\\,t} + ${formatLatexNumber(B)}\\,e^{-${formatLatexNumber(beta)}\\,t}`,
        resultValue: A + B,
        resultFormatted: formatDisplayNumber(A + B),
        resultUnit: cUnit,
        intermediates: [
          makeNumericIntermediate('Distribution Intercept (A)', A, { symbolLatex: 'A', unit: cUnit }),
          makeNumericIntermediate('Distribution Rate (α)', alpha, { symbolLatex: '\\alpha', unit: rUnit }),
          makeNumericIntermediate('Terminal Intercept (B)', B, { symbolLatex: 'B', unit: cUnit }),
          makeNumericIntermediate('Terminal Rate (β)', beta, { symbolLatex: '\\beta', unit: rUnit }),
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
          isSteadyState
            ? `Fitted over [0, ${formatDisplayNumber(tau)} ${tUnit}] via steady-state Feathering back-scaling → weighted LM; single-dose macro constants (A, α, B, β) convert directly to physiological micro/volume parameters.`
            : 'Fitted by two-stage Feathering → weighted Levenberg–Marquardt with α > β ordering.',
        ],
      },
      {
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
        notes: ['Total analytical area equals A/α + B/β, giving model-based systemic CL = D / (A/α + B/β).'],
      },
    ],
  };
}

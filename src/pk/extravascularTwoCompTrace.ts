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

export function buildExtravascularTwoCompSteps(args: {
  readonly curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'extravascular-2comp' }>;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>>;
  readonly apparentParameters: boolean;
  readonly bioavailability?: number | null;
  readonly lagTimeRationale?: string;
  readonly numeratorLatex: string;
  readonly scaleTerm: string;
  readonly displayUnits: DerivedDisplayUnits;
}): { readonly steps: readonly DerivationStep[]; readonly badges: readonly string[] } {
  const {
    curveDisplay,
    parameters: p,
    apparentParameters,
    bioavailability,
    lagTimeRationale,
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

  const A = p.A.display;
  const B = p.B.display;
  const alpha = p.alpha.display!;
  const beta = p.beta.display!;
  const ka = p.ka.display!;
  const k10 = p.k10.display!;
  const k12 = p.k12.display!;
  const k21 = p.k21.display!;
  const cl = p.cl.display!;
  const q = p.q.display!;
  const vc = p.vc.display!;
  const v2 = p.v2.display!;
  const vd = p.vd.display!;
  const vss = p.vss.display!;
  const tHalfKa = p.tHalfKa.display!;
  const tHalfAlpha = p.tHalfAlpha.display!;
  const tHalfBeta = p.tHalfBeta.display!;
  const s0 = curveDisplay.doseOverVc;
  const tLag = curveDisplay.tLag;
  const flipFlop = ka < beta;

  const badges = [
    apparentParameters ? 'Apparent (F unknown)' : `F = ${formatDisplayNumber(bioavailability ?? 1)}`,
    ...(tLag !== undefined ? [`t_lag = ${formatDisplayNumber(tLag)} ${tUnit}`] : []),
  ];

  const sumAB = A !== null && B !== null ? A + B : null;
  const tauSub = tLag !== undefined ? `(t - ${formatLatexNumber(tLag)})` : '\\,t';
  const eqSubBase =
    A !== null && B !== null && sumAB !== null
      ? `C(t) = ${formatLatexNumber(A)}\\,e^{-${formatLatexNumber(alpha)}${tauSub}} + ${formatLatexNumber(B)}\\,e^{-${formatLatexNumber(beta)}${tauSub}} - (${formatLatexNumber(sumAB)})\\,e^{-${formatLatexNumber(ka)}${tauSub}}`
      : `C(t) = ${formatLatexNumber(s0)}\\left[c_1\\,\\text{Bateman}(${formatLatexNumber(ka)}, ${formatLatexNumber(alpha)}, ${tLag !== undefined ? `t - ${formatLatexNumber(tLag)}` : 't'}) + c_2\\,\\text{Bateman}(${formatLatexNumber(ka)}, ${formatLatexNumber(beta)}, ${tLag !== undefined ? `t - ${formatLatexNumber(tLag)}` : 't'})\\right]`;
  const eqSubLatex =
    tLag !== undefined
      ? `${eqSubBase} \\; (t > ${formatLatexQuantity(tLag, tUnit)}), \\quad C(t) = 0 \\; (t \\le ${formatLatexQuantity(tLag, tUnit)})`
      : eqSubBase;

  const suffix = apparentParameters ? '/F' : '';
  const clSym = `CL${suffix}`;
  const qSym = `Q${suffix}`;
  const vcSym = `V_c${suffix}`;
  const v2Sym = `V_2${suffix}`;
  const vdSym = `V_{d,\\beta}${suffix}`;
  const vssSym = `V_{ss}${suffix}`;

  const s0SymLatex = apparentParameters ? 'S_0 = \\frac{D}{V_c/F}' : 'S_0 = \\frac{F\\cdot D}{V_c}';
  const s0Label = apparentParameters ? 'Scale S₀ = D / (Vc/F)' : 'Scale S₀ = F·D / Vc';

  const eqNotes: string[] = [
    flipFlop
      ? 'Flip-flop kinetics active (ka < β): slow first-order absorption governs the terminal phase.'
      : 'Fitted via Stage 1 double Feathering + deterministic micro-parameter multi-seed weighted Levenberg–Marquardt regression enforcing C(t) = 0 during pre-absorption and positive physiological micro-constants.',
  ];
  if (tLag !== undefined) {
    eqNotes.push(
      lagTimeRationale ??
        `Absorption Lag Time t_lag = ${formatDisplayNumber(tLag)} ${tUnit} enforces C(t) = 0 for t ≤ t_lag and time-shifted triexponential absorption (t − t_lag) for t > t_lag.`,
    );
  }

  const steps: DerivationStep[] = [
    {
      id: 'comp-model-equation',
      title:
        tLag !== undefined
          ? '2-Compartment Extravascular Time-Shifted Triexponential Equation (+t_lag)'
          : '2-Compartment Extravascular Triexponential Equation',
      symbolicLatex:
        tLag !== undefined
          ? `C(t) = \\begin{cases} 0, & t \\le t_{\\text{lag}} \\\\ A\\,e^{-\\alpha(t - t_{\\text{lag}})} + B\\,e^{-\\beta(t - t_{\\text{lag}})} - (A + B)\\,e^{-k_a(t - t_{\\text{lag}})}, & t > t_{\\text{lag}} \\end{cases}, \\quad ${s0SymLatex}`
          : `C(t) = A\\,e^{-\\alpha t} + B\\,e^{-\\beta t} - (A + B)\\,e^{-k_a t}, \\quad ${s0SymLatex}`,
      substitutedLatex: eqSubLatex,
      resultValue: tLag !== undefined ? tLag : s0,
      resultFormatted: formatDisplayNumber(tLag !== undefined ? tLag : s0),
      resultUnit: tLag !== undefined ? tUnit : cUnit,
      intermediates: [
        makeNumericIntermediate(s0Label, s0, { symbolLatex: 'S_0', unit: cUnit }),
        ...(A !== null
          ? [makeNumericIntermediate('Distribution Intercept (A)', A, { symbolLatex: 'A', unit: cUnit })]
          : []),
        makeNumericIntermediate('Distribution Rate (α)', alpha, { symbolLatex: '\\alpha', unit: rUnit }),
        ...(B !== null
          ? [makeNumericIntermediate('Terminal Intercept (B)', B, { symbolLatex: 'B', unit: cUnit })]
          : []),
        makeNumericIntermediate('Terminal Rate (β)', beta, { symbolLatex: '\\beta', unit: rUnit }),
        makeNumericIntermediate('Absorption Rate (ka)', ka, { symbolLatex: 'k_a', unit: rUnit }),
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
    },
    {
      id: 'comp-micro-rates',
      title: 'Micro-to-Macro Rate Constant Relations (k₁₀, k₁₂, k₂₁ ↔ α, β)',
      symbolicLatex:
        '\\alpha + \\beta = k_{10} + k_{12} + k_{21}, \\quad \\alpha\\beta = k_{10} k_{21}, \\quad A = S_0\\frac{k_a (\\alpha - k_{21})}{(k_a - \\alpha)(\\alpha - \\beta)}, \\quad B = S_0\\frac{k_a (k_{21} - \\beta)}{(k_a - \\beta)(\\alpha - \\beta)}',
      substitutedLatex: `k_{10} = ${formatLatexQuantity(k10, rUnit)}, \\quad k_{12} = ${formatLatexQuantity(k12, rUnit)}, \\quad k_{21} = ${formatLatexQuantity(k21, rUnit)} \\;\\Longrightarrow\\; \\alpha = ${formatLatexQuantity(alpha, rUnit)}, \\quad \\beta = ${formatLatexQuantity(beta, rUnit)}`,
      resultValue: k10,
      resultFormatted: formatDisplayNumber(k10),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate('k₁₀', k10, { symbolLatex: 'k_{10}', unit: rUnit }),
        makeNumericIntermediate('k₁₂', k12, { symbolLatex: 'k_{12}', unit: rUnit }),
        makeNumericIntermediate('k₂₁', k21, { symbolLatex: 'k_{21}', unit: rUnit }),
        makeNumericIntermediate('α', alpha, { symbolLatex: '\\alpha', unit: rUnit }),
        makeNumericIntermediate('β', beta, { symbolLatex: '\\beta', unit: rUnit }),
      ],
      notes: [
        'Positive micro-rate parameterization guarantees α > k₂₁ > β > 0 and non-negative plasma concentrations for all t ≥ 0.',
      ],
    },
    {
      id: 'comp-physiological-params',
      title: apparentParameters
        ? 'Apparent Physiological Volumes, Clearances & Phase Half-Lives'
        : 'Bioavailability-Adjusted Volumes, Clearances & Phase Half-Lives',
      symbolicLatex: `${vcSym} = \\frac{${apparentParameters ? 'D' : 'F\\cdot D'}}{S_0}, \\quad ${clSym} = ${vcSym}\\,k_{10}, \\quad ${qSym} = ${vcSym}\\,k_{12}, \\quad ${v2Sym} = ${vcSym}\\frac{k_{12}}{k_{21}}, \\quad ${vdSym} = \\frac{${clSym}}{\\beta}, \\quad ${vssSym} = ${vcSym} + ${v2Sym}, \\quad t_{1/2,a} = \\frac{\\ln 2}{k_a}, \\quad t_{1/2,\\alpha} = \\frac{\\ln 2}{\\alpha}, \\quad t_{1/2,\\beta} = \\frac{\\ln 2}{\\beta}`,
      substitutedLatex: `${vcSym} = \\frac{${numeratorLatex}}{${formatLatexNumber(s0)}${scaleTerm}} = ${formatLatexQuantity(vc, vUnit)}, \\quad ${clSym} = ${formatLatexNumber(vc)} \\times ${formatLatexNumber(k10)} = ${formatLatexQuantity(cl, clUnit)}, \\quad ${qSym} = ${formatLatexNumber(vc)} \\times ${formatLatexNumber(k12)} = ${formatLatexQuantity(q, clUnit)}, \\quad ${v2Sym} = ${formatLatexNumber(vc)} \\times \\frac{${formatLatexNumber(k12)}}{${formatLatexNumber(k21)}} = ${formatLatexQuantity(v2, vUnit)}, \\quad ${vdSym} = \\frac{${formatLatexNumber(cl)}}{${formatLatexNumber(beta)}} = ${formatLatexQuantity(vd, vUnit)}, \\quad ${vssSym} = ${formatLatexNumber(vc)} + ${formatLatexNumber(v2)} = ${formatLatexQuantity(vss, vUnit)}, \\quad t_{1/2,a} = \\frac{0.69315}{${formatLatexNumber(ka)}} = ${formatLatexQuantity(tHalfKa, hlUnit)}, \\quad t_{1/2,\\alpha} = \\frac{0.69315}{${formatLatexNumber(alpha)}} = ${formatLatexQuantity(tHalfAlpha, hlUnit)}, \\quad t_{1/2,\\beta} = \\frac{0.69315}{${formatLatexNumber(beta)}} = ${formatLatexQuantity(tHalfBeta, hlUnit)}`,
      resultValue: cl,
      resultFormatted: formatDisplayNumber(cl),
      resultUnit: clUnit,
      intermediates: [
        makeNumericIntermediate(p.cl.symbol, cl, { unit: clUnit }),
        makeNumericIntermediate(p.q.symbol, q, { unit: clUnit }),
        makeNumericIntermediate(p.vc.symbol, vc, { unit: vUnit }),
        makeNumericIntermediate(p.v2.symbol, v2, { unit: vUnit }),
        makeNumericIntermediate(p.vd.symbol, vd, { unit: vUnit }),
        makeNumericIntermediate(p.vss.symbol, vss, { unit: vUnit }),
        makeNumericIntermediate('t½,a', tHalfKa, { symbolLatex: 't_{1/2,a}', unit: hlUnit }),
        makeNumericIntermediate('t½,α', tHalfAlpha, { symbolLatex: 't_{1/2,\\alpha}', unit: hlUnit }),
        makeNumericIntermediate('t½,β', tHalfBeta, { symbolLatex: 't_{1/2,\\beta}', unit: hlUnit }),
      ],
      notes: [
        apparentParameters
          ? 'Bioavailability F was not entered; clearance and volume parameters are reported explicitly as Apparent Parameters (CL/F, Q/F, Vc/F, V₂/F, Vd,β/F, Vss/F).'
          : `True clearances and compartment volumes computed using user-supplied bioavailability F = ${formatDisplayNumber(bioavailability ?? 1)}.`,
      ],
    },
  ];

  return { steps, badges };
}

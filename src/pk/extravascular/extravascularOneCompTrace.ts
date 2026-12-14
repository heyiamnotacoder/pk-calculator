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
  type DerivationStep,
} from '../core/derivationTraceTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import {
  type CompartmentalParameterKey,
  type ParameterEstimate,
} from '../fitting/parameterUncertainty';
import { steadyStateAccumulationFactor } from '../kinetics/steadyStateMath';
import { type DerivedDisplayUnits } from '../core/types';

export function buildExtravascularOneCompSteps(args: {
  readonly curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'extravascular-1comp' }>;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>>;
  readonly apparentParameters: boolean;
  readonly bioavailability?: number | null;
  readonly lagTimeRationale?: string;
  readonly displayUnits: DerivedDisplayUnits;
} & CompartmentalDoseScale): CompartmentalModelSteps {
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

  const scale = curveDisplay.doseOverVd;
  const ka = p.ka.display!;
  const ke = p.k10.display!;
  const cl = p.cl.display!;
  const vd = p.vd.display!;
  const tHalfKa = p.tHalfKa.display!;
  const tHalfKe = p.tHalfBeta.display!;
  const tLag = curveDisplay.tLag;
  const tau = getCurveSteadyStateInterval(curveDisplay) ?? undefined;
  const isSteadyState = tau !== undefined && tau > 0;
  const tUnit = displayUnits.time.label;
  const cUnit = displayUnits.concentration.label;
  const rUnit = displayUnits.rateConstant.label;
  const clUnit = displayUnits.clearance.label;
  const vUnit = displayUnits.volume.label;
  const hlUnit = displayUnits.halfLife.label;
  const flipFlop = ka < ke;

  const badges = [
    apparentParameters ? 'Apparent (F unknown)' : `F = ${formatDisplayNumber(bioavailability ?? 1)}`,
    ...(tLag !== undefined ? [`t_lag = ${formatDisplayNumber(tLag)} ${tUnit}`] : []),
    ...(isSteadyState ? [`Steady-State (τ = ${formatDisplayNumber(tau)} ${tUnit})`] : []),
  ];

  const eqNotes: string[] = [
    flipFlop
      ? 'Flip-flop kinetics active (ka < ke): the slower terminal phase is governed by absorption rate ka rather than systemic elimination ke.'
      : 'Standard absorption-faster-than-elimination branch (ka > ke).',
  ];
  if (isSteadyState) {
    eqNotes.push(
      `Steady-State Interval [0, ${formatDisplayNumber(tau)} ${tUnit}] applies closed-form accumulation factors 1 / (1 − e^{-ke τ}) and 1 / (1 − e^{-ka τ})${
        tLag !== undefined ? ' with modulo-τ wrapped lag carryover s = (t − t_lag) mod τ' : ''
      }, recovering exact single-dose parameters directly.`,
    );
  }
  if (tLag !== undefined) {
    eqNotes.push(
      lagTimeRationale ??
        (isSteadyState
          ? `Absorption Lag Time t_lag = ${formatDisplayNumber(tLag)} ${tUnit} wraps prior-dose carryover across [0, t_lag] and starts current-dose absorption at t = t_lag.`
          : `Absorption Lag Time t_lag = ${formatDisplayNumber(tLag)} ${tUnit} enforces C(t) = 0 for t ≤ t_lag and time-shifted absorption (t − t_lag) for t > t_lag.`),
    );
  }

  const rKe = isSteadyState ? steadyStateAccumulationFactor(ke, tau) : null;
  const rKa = isSteadyState ? steadyStateAccumulationFactor(ka, tau) : null;

  const symbolicLatex = isSteadyState
    ? tLag !== undefined
      ? 'C_{ss}(t) = \\frac{F \\cdot D}{V_d}\\cdot \\frac{k_a}{k_a - k_e}\\left(\\frac{e^{-k_e s}}{1 - e^{-k_e \\tau}} - \\frac{e^{-k_a s}}{1 - e^{-k_a \\tau}}\\right), \\quad s = (t - t_{\\text{lag}}) \\bmod \\tau'
      : 'C_{ss}(t) = \\frac{F \\cdot D}{V_d}\\cdot \\frac{k_a}{k_a - k_e}\\left(\\frac{e^{-k_e t}}{1 - e^{-k_e \\tau}} - \\frac{e^{-k_a t}}{1 - e^{-k_a \\tau}}\\right)'
    : tLag !== undefined
      ? 'C(t) = \\begin{cases} 0, & t \\le t_{\\text{lag}} \\\\ \\dfrac{F \\cdot D}{V_d}\\cdot \\dfrac{k_a}{k_a - k_e}\\left(e^{-k_e (t - t_{\\text{lag}})} - e^{-k_a (t - t_{\\text{lag}})}\\right), & t > t_{\\text{lag}} \\end{cases}'
      : 'C(t) = \\frac{F \\cdot D}{V_d}\\cdot \\frac{k_a}{k_a - k_e}\\left(e^{-k_e t} - e^{-k_a t}\\right)';

  const substitutedLatex = isSteadyState
    ? tLag !== undefined
      ? `C_{ss}(t) = ${formatLatexNumber(scale)} \\cdot \\frac{${formatLatexNumber(ka)}}{${formatLatexNumber(ka)} - ${formatLatexNumber(ke)}}\\left(\\frac{e^{-${formatLatexNumber(ke)} s}}{1 - e^{-${formatLatexNumber(ke)}\\cdot ${formatLatexNumber(tau)}}} - \\frac{e^{-${formatLatexNumber(ka)} s}}{1 - e^{-${formatLatexNumber(ka)}\\cdot ${formatLatexNumber(tau)}}}\\right), \\quad s = (t - ${formatLatexNumber(tLag)}) \\bmod ${formatLatexNumber(tau)}`
      : `C_{ss}(t) = ${formatLatexNumber(scale)} \\cdot \\frac{${formatLatexNumber(ka)}}{${formatLatexNumber(ka)} - ${formatLatexNumber(ke)}}\\left(\\frac{e^{-${formatLatexNumber(ke)}\\,t}}{1 - e^{-${formatLatexNumber(ke)}\\cdot ${formatLatexNumber(tau)}}} - \\frac{e^{-${formatLatexNumber(ka)}\\,t}}{1 - e^{-${formatLatexNumber(ka)}\\cdot ${formatLatexNumber(tau)}}}\\right)`
    : tLag !== undefined
      ? `C(t) = ${formatLatexNumber(scale)} \\cdot \\frac{${formatLatexNumber(ka)}}{${formatLatexNumber(ka)} - ${formatLatexNumber(ke)}}\\left(e^{-${formatLatexNumber(ke)}(t - ${formatLatexNumber(tLag)})} - e^{-${formatLatexNumber(ka)}(t - ${formatLatexNumber(tLag)})}\\right) \\; (t > ${formatLatexQuantity(tLag, tUnit)}), \\quad C(t) = 0 \\; (t \\le ${formatLatexQuantity(tLag, tUnit)})`
      : `C(t) = ${formatLatexNumber(scale)} \\cdot \\frac{${formatLatexNumber(ka)}}{${formatLatexNumber(ka)} - ${formatLatexNumber(ke)}}\\left(e^{-${formatLatexNumber(ke)}\\,t} - e^{-${formatLatexNumber(ka)}\\,t}\\right)`;

  const vdSym = apparentParameters ? 'V_d/F' : 'V_d';
  const clSym = apparentParameters ? 'CL/F' : 'CL';

  const steps: DerivationStep[] = [
    {
      id: 'comp-model-equation',
      title: isSteadyState
        ? tLag !== undefined
          ? '1-Compartment Steady-State Extravascular Wrapped Bateman Equation (+t_lag)'
          : '1-Compartment Steady-State Extravascular Bateman Equation'
        : tLag !== undefined
          ? '1-Compartment Extravascular Time-Shifted Bateman Equation (+t_lag)'
          : '1-Compartment Extravascular Bateman Equation',
      symbolicLatex,
      substitutedLatex,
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
        ...(isSteadyState && rKe !== null && rKa !== null
          ? [
              makeNumericIntermediate('Dosing Interval (τ)', tau, {
                symbolLatex: '\\tau',
                unit: tUnit,
              }),
              makeNumericIntermediate('Elimination Accumulation Factor (R_ke)', rKe, {
                symbolLatex: 'R_{k_e}',
              }),
              makeNumericIntermediate('Absorption Accumulation Factor (R_ka)', rKa, {
                symbolLatex: 'R_{k_a}',
              }),
            ]
          : []),
      ],
      notes: eqNotes,
    },
    {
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
    },
  ];

  return { steps, badges };
}

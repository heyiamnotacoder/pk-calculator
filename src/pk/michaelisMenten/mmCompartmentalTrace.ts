import {
  type CompartmentalDoseScale,
  type CompartmentalModelSteps,
} from '../compartmental/compartmentalDerivationTrace';
import { type ModelCurveParameters } from '../compartmental/compartmentalTypes';
import {
  formatLatexNumber,
  formatLatexQuantity,
  getVmaxProductScaleLatex,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
} from '../core/derivationTraceTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import {
  type CompartmentalParameterKey,
  type ParameterEstimate,
} from '../fitting/parameterUncertainty';
import { type DerivedDisplayUnits } from '../core/types';
import { type MmPeriodicSolution } from '../kinetics/mmPeriodicShooting';
import { buildMmRegimenStep } from './mmRegimenTrace';

export function buildMmCompartmentalSteps(args: {
  readonly curveDisplay: Extract<
    ModelCurveParameters,
    { readonly kind: 'mm-iv-bolus' | 'mm-iv-infusion' | 'mm-extravascular' }
  >;
  readonly parameters: Readonly<Record<CompartmentalParameterKey, ParameterEstimate>>;
  readonly apparentParameters: boolean;
  readonly bioavailability?: number | null;
  readonly tInfAutoEstimated?: boolean;
  readonly lagTimeRationale?: string;
  readonly periodicState?: MmPeriodicSolution | null;
  readonly displayUnits: DerivedDisplayUnits;
} & CompartmentalDoseScale): CompartmentalModelSteps {
  const {
    curveDisplay,
    parameters: p,
    apparentParameters,
    bioavailability,
    tInfAutoEstimated,
    lagTimeRationale,
    periodicState = null,
    numeratorLatex,
    scaleTerm,
    displayUnits,
  } = args;

  const tUnit = displayUnits.time.label;
  const cUnit = displayUnits.concentration.label;
  const rUnit = displayUnits.rateConstant.label;
  const vUnit = displayUnits.volume.label;
  const vmUnit = displayUnits.vmax.label;
  const vmaxScaleLatex = getVmaxProductScaleLatex(displayUnits);

  const vmax = p.vmax.display!;
  const km = p.km.display!;
  const vd = p.vd.display!;
  const vmDisp = curveDisplay.vm;
  const scaleDisp =
    curveDisplay.kind === 'mm-iv-bolus' ? curveDisplay.c0 : curveDisplay.doseOverVd;
  const isExtravascular = curveDisplay.kind === 'mm-extravascular';
  const vdSym = apparentParameters ? 'V_d/F' : 'V_d';
  const vmaxSym = apparentParameters ? 'V_{\\max}/F' : 'V_{\\max}';
  const doseSym = isExtravascular && !apparentParameters ? 'F\\cdot D' : 'D';
  const scaleSym = curveDisplay.kind === 'mm-iv-bolus' ? 'C_0' : 'S_0';

  const badges: string[] = [];
  const eqNotes: string[] = [
    'Integrated deterministically via fixed-step 4th-order Runge–Kutta (RK4) with coupled forward sensitivity equations.',
  ];
  if (curveDisplay.kind === 'mm-iv-infusion') {
    badges.push(`T_inf = ${formatDisplayNumber(curveDisplay.infusionDuration)} ${tUnit}`);
    eqNotes.push(
      tInfAutoEstimated
        ? `Infusion duration T_inf = ${formatDisplayNumber(curveDisplay.infusionDuration)} ${tUnit} was auto-estimated from the profile peak/cusp (+1 parameter in AICc/BIC).`
        : `Infusion duration T_inf = ${formatDisplayNumber(curveDisplay.infusionDuration)} ${tUnit} was supplied by the user.`,
    );
  } else if (isExtravascular) {
    badges.push(
      apparentParameters
        ? 'Apparent (F unknown)'
        : `F = ${formatDisplayNumber(bioavailability ?? 1)}`,
    );
    if (curveDisplay.tLag !== undefined) {
      badges.push(`t_lag = ${formatDisplayNumber(curveDisplay.tLag)} ${tUnit}`);
      eqNotes.push(
        lagTimeRationale ??
          `Absorption Lag Time t_lag = ${formatDisplayNumber(curveDisplay.tLag)} ${tUnit} enforces C(t) = 0 for t ≤ t_lag with time-shifted absorption (t − t_lag) for t > t_lag.`,
      );
    }
  }

  const mmTLag = isExtravascular ? curveDisplay.tLag : undefined;
  const eqSymbolic =
    curveDisplay.kind === 'mm-iv-bolus'
      ? '\\frac{dC}{dt} = -\\frac{v_m\\,C}{K_m + C}, \\quad C(0) = C_0, \\quad v_m = \\frac{V_{\\max}}{V_d}'
      : curveDisplay.kind === 'mm-iv-infusion'
        ? '\\frac{dC}{dt} = \\frac{k_0(t)}{V_d} - \\frac{v_m\\,C}{K_m + C}, \\quad k_0(t) = \\frac{D}{T_{\\text{inf}}}\\;\\mathbf{1}_{t \\le T_{\\text{inf}}}'
        : mmTLag !== undefined
          ? 'C(t) = 0 \\; (t \\le t_{\\text{lag}}); \\quad \\frac{dC}{dt} = k_a S_0 e^{-k_a(t - t_{\\text{lag}})} - \\frac{v_m\\,C}{K_m + C} \\; (t > t_{\\text{lag}})'
          : '\\frac{dA_g}{dt} = -k_a A_g, \\quad \\frac{dC}{dt} = \\frac{k_a A_g}{V_d} - \\frac{v_m\\,C}{K_m + C}';

  const eqSub =
    curveDisplay.kind === 'mm-iv-bolus'
      ? `\\frac{dC}{dt} = -\\frac{${formatLatexNumber(vmDisp)}\\,C}{${formatLatexNumber(km)} + C}, \\quad C(0) = ${formatLatexQuantity(scaleDisp, cUnit)}`
      : curveDisplay.kind === 'mm-iv-infusion'
        ? `\\frac{dC}{dt} = \\frac{${formatLatexNumber(scaleDisp)}}{${formatLatexNumber(curveDisplay.infusionDuration)}}\\,\\mathbf{1}_{t \\le ${formatLatexNumber(curveDisplay.infusionDuration)}} - \\frac{${formatLatexNumber(vmDisp)}\\,C}{${formatLatexNumber(km)} + C}`
        : mmTLag !== undefined
          ? `\\frac{dC}{dt} = ${formatLatexNumber(curveDisplay.ka)}\\cdot ${formatLatexNumber(scaleDisp)}\\,e^{-${formatLatexNumber(curveDisplay.ka)}(t - ${formatLatexNumber(mmTLag)})} - \\frac{${formatLatexNumber(vmDisp)}\\,C}{${formatLatexNumber(km)} + C} \\; (t > ${formatLatexQuantity(mmTLag, tUnit)}), \\quad C(t) = 0 \\; (t \\le ${formatLatexQuantity(mmTLag, tUnit)})`
          : `\\frac{dC}{dt} = ${formatLatexNumber(curveDisplay.ka)}\\cdot ${formatLatexNumber(scaleDisp)}\\,e^{-${formatLatexNumber(curveDisplay.ka)}\\,t} - \\frac{${formatLatexNumber(vmDisp)}\\,C}{${formatLatexNumber(km)} + C}`;

  const mmIntermediates: DerivationIntermediateValue[] = [
    makeNumericIntermediate(apparentParameters ? 'Vd/F' : 'Vd', vd, { unit: vUnit }),
    makeNumericIntermediate(apparentParameters ? 'Vmax/F' : 'Vmax', vmax, { unit: vmUnit }),
    makeNumericIntermediate('Km', km, { symbolLatex: 'K_m', unit: cUnit }),
  ];
  if (isExtravascular && p.ka.display !== null) {
    mmIntermediates.push(
      makeNumericIntermediate('ka', p.ka.display, { symbolLatex: 'k_a', unit: rUnit }),
    );
  }
  if (isExtravascular && mmTLag !== undefined) {
    mmIntermediates.push(
      makeNumericIntermediate('Absorption Lag Time (t_lag)', mmTLag, {
        symbolLatex: 't_{\\text{lag}}',
        unit: tUnit,
      }),
    );
  }

  const regimenStep = buildMmRegimenStep({ curveDisplay, periodicState, displayUnits });
  if (curveDisplay.regimen.kind === 'history') {
    badges.push('Dosing History piecewise RK4');
  } else if (curveDisplay.regimen.kind === 'steady-state') {
    badges.push('Steady-State periodic shooting');
  }

  return {
    badges,
    steps: [
      {
        id: 'comp-model-equation',
        title:
          mmTLag !== undefined
            ? 'Capacity-Limited Michaelis–Menten Time-Shifted Differential Equation (+t_lag, RK4)'
            : 'Capacity-Limited Michaelis–Menten Differential Equation (RK4)',
        symbolicLatex: eqSymbolic,
        substitutedLatex: eqSub,
        resultValue: mmTLag !== undefined ? mmTLag : vmDisp,
        resultFormatted: formatDisplayNumber(mmTLag !== undefined ? mmTLag : vmDisp),
        resultUnit: mmTLag !== undefined ? tUnit : undefined,
        intermediates: [
          makeNumericIntermediate('Concentration-Scaled Vmax/Vd (vm)', vmDisp, {
            symbolLatex: 'v_m',
            unit: `${cUnit}/${tUnit}`,
          }),
          makeNumericIntermediate('Michaelis Constant (Km)', km, {
            symbolLatex: 'K_m',
            unit: cUnit,
          }),
          ...(mmTLag !== undefined
            ? [
                makeNumericIntermediate('Absorption Lag Time (t_lag)', mmTLag, {
                  symbolLatex: 't_{\\text{lag}}',
                  unit: tUnit,
                }),
              ]
            : []),
        ],
        notes: eqNotes,
      },
      ...(regimenStep ? [regimenStep] : []),
      {
        id: 'comp-mm-params',
        title: apparentParameters
          ? 'Apparent Michaelis–Menten Conversions (Vd/F, Vmax/F, Km)'
          : 'Michaelis–Menten Parameter Conversions (Vd, Vmax, Km)',
        symbolicLatex: `${vdSym} = \\frac{${doseSym}}{${scaleSym}}, \\quad ${vmaxSym} = v_m \\cdot ${vdSym}, \\quad CL(C) = \\frac{${vmaxSym}}{K_m + C}`,
        substitutedLatex: `${vdSym} = \\frac{${numeratorLatex}}{${formatLatexNumber(scaleDisp)}${scaleTerm}} = ${formatLatexQuantity(vd, vUnit)}, \\quad ${vmaxSym} = ${formatLatexNumber(vmDisp)} \\times ${formatLatexNumber(vd)}${vmaxScaleLatex} = ${formatLatexQuantity(vmax, vmUnit)}, \\quad K_m = ${formatLatexQuantity(km, cUnit)}`,
        resultValue: vmax,
        resultFormatted: formatDisplayNumber(vmax),
        resultUnit: vmUnit,
        intermediates: mmIntermediates,
        notes: [
          'Clearance CL(C) = Vmax / (Km + C) and half-life are concentration-dependent under Non-Linear Elimination and are not reported as constants.',
        ],
      },
    ],
  };
}

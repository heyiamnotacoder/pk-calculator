import {
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
} from '../core/derivationTraceTypes';
import { type FeatheringLineDisplay } from './feathering';
import { formatDisplayNumber } from '../core/numericFormat';
import { backScaleSteadyStateIntercept, steadyStateAccumulationFactor } from '../kinetics/steadyStateMath';
import { type DerivedDisplayUnits } from '../core/types';

interface SteadyStateBackScalePhase {
  readonly label: string;
  readonly interceptSymbol: string;
  readonly rateSymbol: string;
  readonly line: FeatheringLineDisplay;
}

/**
 * Builds the KaTeX Derivation Trace step documenting steady-state Feathering back-scaling:
 * R_i = 1 / (1 - e^{-lambda_i * tau}), A_i = A_{i,ss} * (1 - e^{-lambda_i * tau}).
 */
export function buildSteadyStateFeatheringBackScaleStep(args: {
  readonly steadyStateIntervalHours: number;
  readonly phases: readonly SteadyStateBackScalePhase[];
  readonly displayUnits: DerivedDisplayUnits;
}): { readonly step: DerivationStep; readonly badge: string } {
  const { steadyStateIntervalHours, phases, displayUnits } = args;
  const tauDisplay = displayUnits.time.fromBase(steadyStateIntervalHours);
  const tUnit = displayUnits.time.label;
  const cUnit = displayUnits.concentration.label;

  const intermediates: DerivationIntermediateValue[] = [
    makeNumericIntermediate('Dosing Interval (τ)', tauDisplay, {
      symbolLatex: '\\tau',
      unit: tUnit,
    }),
  ];

  const subParts: string[] = [];
  let firstSingleDose: number | null = null;

  for (const phase of phases) {
    const rateDisp = phase.line.rateDisplay;
    const ssInterceptDisp = phase.line.interceptDisplay;
    const factor = steadyStateAccumulationFactor(rateDisp, tauDisplay);
    const singleDoseIntercept = backScaleSteadyStateIntercept(ssInterceptDisp, rateDisp, tauDisplay);
    if (firstSingleDose === null) {
      firstSingleDose = singleDoseIntercept;
    }

    intermediates.push(
      makeNumericIntermediate(`${phase.label} Accumulation Factor (R)`, factor, {
        symbolLatex: `R_{${phase.rateSymbol}}`,
      }),
      makeNumericIntermediate(`${phase.label} Single-Dose Intercept`, singleDoseIntercept, {
        symbolLatex: phase.interceptSymbol,
        unit: cUnit,
      }),
    );

    subParts.push(
      `${phase.interceptSymbol} = ${formatLatexNumber(ssInterceptDisp)}\\left(1 - e^{-${formatLatexNumber(rateDisp)}\\cdot ${formatLatexNumber(tauDisplay)}}\\right) = ${formatLatexQuantity(singleDoseIntercept, cUnit)}\\;(R = ${formatLatexNumber(factor)})`,
    );
  }

  return {
    badge: `Steady-State [0, τ = ${formatDisplayNumber(tauDisplay)} ${tUnit}]`,
    step: {
      id: 'feathering-steady-state-backscale',
      title: 'Steady-State Intercept Back-Scaling to Single-Dose Parameters',
      symbolicLatex:
        'R(\\lambda_i, \\tau) = \\frac{1}{1 - e^{-\\lambda_i \\tau}}, \\quad A_i = \\frac{A_{i,ss}}{R(\\lambda_i, \\tau)} = A_{i,ss}\\left(1 - e^{-\\lambda_i \\tau}\\right)',
      substitutedLatex: subParts.join(', \\quad '),
      resultValue: firstSingleDose,
      resultFormatted: firstSingleDose !== null ? formatDisplayNumber(firstSingleDose) : null,
      resultUnit: firstSingleDose !== null ? cUnit : undefined,
      intermediates,
      notes: [
        `Peeled exponential lines on [0, ${formatDisplayNumber(tauDisplay)} ${tUnit}] directly capture steady-state intercepts A_{i,ss}; dividing each by its accumulation factor 1 / (1 − e^{-λ_i τ}) recovers exact single-dose intercepts A_i to seed Stage 2 weighted LM.`,
      ],
    },
  };
}

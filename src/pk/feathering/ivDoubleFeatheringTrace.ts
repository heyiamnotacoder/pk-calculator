import {
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
} from '../core/derivationTraceTypes';
import { type FeatheringLineDisplay, type PeeledResidualPoint } from './feathering';
import { formatDisplayNumber } from '../core/numericFormat';
import { buildSteadyStateFeatheringBackScaleStep } from './steadyStateFeatheringTrace';
import { resolveValidSteadyStateInterval, type DerivedDisplayUnits } from '../core/types';

export interface BuildIvDoubleFeatheringTraceInput {
  readonly terminalObservationCount: number;
  readonly terminalLineDisplay: FeatheringLineDisplay;
  readonly intermediateLineDisplay: FeatheringLineDisplay;
  readonly distributionLineDisplay: FeatheringLineDisplay;
  readonly peeledPoints: readonly PeeledResidualPoint[];
  readonly steadyStateIntervalHours?: number | null;
  readonly displayUnits: DerivedDisplayUnits;
}

/**
 * KaTeX Derivation Trace for Stage 1 IV Double Feathering (γ → β → α) on 3-Compartment profiles.
 */
export function buildIvDoubleFeatheringTrace(
  input: BuildIvDoubleFeatheringTraceInput,
): DerivationTrace {
  const {
    terminalObservationCount,
    terminalLineDisplay: term,
    intermediateLineDisplay: inter,
    distributionLineDisplay: rapid,
    peeledPoints,
    displayUnits,
  } = input;

  const cUnit = displayUnits.concentration.label;
  const tUnit = displayUnits.time.label;
  const rUnit = displayUnits.rateConstant.label;

  const interPoints = peeledPoints.filter((pt) => pt.phase === 'intermediate');
  const rapidPoints = peeledPoints.filter((pt) => pt.phase === 'distribution');

  const mapPeeledIntermediates = (
    points: readonly PeeledResidualPoint[],
  ): DerivationIntermediateValue[] =>
    points.map((pt) => {
      const obsDisp = displayUnits.concentration.fromBase(pt.observedBase);
      const subDisp = displayUnits.concentration.fromBase(pt.extrapolatedTerminalBase);
      return makeNumericIntermediate(
        `t = ${formatDisplayNumber(pt.timeDisplay)} ${tUnit}: ${formatDisplayNumber(obsDisp)} − ${formatDisplayNumber(subDisp)}`,
        pt.residualDisplay,
        { unit: cUnit },
      );
    });

  const interIntermediates = mapPeeledIntermediates(interPoints);
  const rapidIntermediates = mapPeeledIntermediates(rapidPoints);

  const sampleInter = interPoints[0] ?? null;
  const sampleRapid = rapidPoints[0] ?? null;

  const steps: DerivationStep[] = [
    {
      id: 'feathering-terminal-line',
      title: 'Step 1 — Extrapolate Terminal Phase Line (γ)',
      symbolicLatex: 'C_{\\text{term}}(t) = C\\,e^{-\\gamma t}',
      substitutedLatex: `C_{\\text{term}}(t) = ${formatLatexNumber(term.interceptDisplay)}\\,e^{-${formatLatexNumber(term.rateDisplay)}\\,t}`,
      resultValue: term.rateDisplay,
      resultFormatted: formatDisplayNumber(term.rateDisplay),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate('Terminal Intercept (C)', term.interceptDisplay, {
          symbolLatex: 'C',
          unit: cUnit,
        }),
        makeNumericIntermediate('Terminal Rate (γ)', term.rateDisplay, {
          symbolLatex: '\\gamma',
          unit: rUnit,
        }),
        makeNumericIntermediate('Terminal Points Anchored', terminalObservationCount),
      ],
      notes: [
        `Anchored directly on the active Terminal Phase (${terminalObservationCount} Observations).`,
      ],
    },
    {
      id: 'feathering-peeling',
      title: 'Step 2 — First Peel: Intermediate Distribution Residuals R₁(t)',
      symbolicLatex: 'R_1(t) = C_{\\text{obs}}(t) - C\\,e^{-\\gamma t}',
      substitutedLatex: sampleInter
        ? `R_1(${formatLatexNumber(sampleInter.timeDisplay)}) = ${formatLatexNumber(displayUnits.concentration.fromBase(sampleInter.observedBase))} - ${formatLatexNumber(displayUnits.concentration.fromBase(sampleInter.extrapolatedTerminalBase))} = ${formatLatexQuantity(sampleInter.residualDisplay, cUnit)}`
        : 'R_1(t) = C_{\\text{obs}}(t) - C\\,e^{-\\gamma t}',
      resultValue: sampleInter ? sampleInter.residualDisplay : null,
      resultFormatted: sampleInter ? formatDisplayNumber(sampleInter.residualDisplay) : null,
      resultUnit: cUnit,
      intermediates: interIntermediates,
      notes: [
        `Isolated ${interPoints.length} pre-terminal intermediate-phase residual(s) above the 0.5% noise floor.`,
      ],
    },
    {
      id: 'feathering-intermediate-regression',
      title: 'Step 3 — Peeled Intermediate Distribution Regression (β)',
      symbolicLatex: '\\ln R_1(t) = \\ln B - \\beta\\,t',
      substitutedLatex: `R_1(t) = ${formatLatexNumber(inter.interceptDisplay)}\\,e^{-${formatLatexNumber(inter.rateDisplay)}\\,t} \\;\\Longrightarrow\\; \\beta = ${formatLatexQuantity(inter.rateDisplay, rUnit)}`,
      resultValue: inter.rateDisplay,
      resultFormatted: formatDisplayNumber(inter.rateDisplay),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate('Intermediate Intercept (B)', inter.interceptDisplay, {
          symbolLatex: 'B',
          unit: cUnit,
        }),
        makeNumericIntermediate('Intermediate Rate (β)', inter.rateDisplay, {
          symbolLatex: '\\beta',
          unit: rUnit,
        }),
      ],
      notes: [
        'Log-linear regression on the intermediate suffix of R₁(t) isolates the β phase.',
      ],
    },
    {
      id: 'feathering-second-peel',
      title: 'Step 4 — Second Peel: Rapid Distribution Residuals R₂(t)',
      symbolicLatex: 'R_2(t) = C_{\\text{obs}}(t) - B\\,e^{-\\beta t} - C\\,e^{-\\gamma t}',
      substitutedLatex: sampleRapid
        ? `R_2(${formatLatexNumber(sampleRapid.timeDisplay)}) = ${formatLatexNumber(displayUnits.concentration.fromBase(sampleRapid.observedBase))} - ${formatLatexNumber(displayUnits.concentration.fromBase(sampleRapid.extrapolatedTerminalBase))} = ${formatLatexQuantity(sampleRapid.residualDisplay, cUnit)}`
        : 'R_2(t) = C_{\\text{obs}}(t) - B\\,e^{-\\beta t} - C\\,e^{-\\gamma t}',
      resultValue: sampleRapid ? sampleRapid.residualDisplay : null,
      resultFormatted: sampleRapid ? formatDisplayNumber(sampleRapid.residualDisplay) : null,
      resultUnit: cUnit,
      intermediates: rapidIntermediates,
      notes: [
        `Isolated ${rapidPoints.length} early rapid-distribution residual(s) after subtracting both B·e^(-βt) and C·e^(-γt).`,
      ],
    },
    {
      id: 'feathering-peeled-regression',
      title: 'Step 5 — Peeled Rapid Distribution Regression (α)',
      symbolicLatex: '\\ln R_2(t) = \\ln A - \\alpha\\,t',
      substitutedLatex: `R_2(t) = ${formatLatexNumber(rapid.interceptDisplay)}\\,e^{-${formatLatexNumber(rapid.rateDisplay)}\\,t} \\;\\Longrightarrow\\; \\alpha = ${formatLatexQuantity(rapid.rateDisplay, rUnit)}`,
      resultValue: rapid.rateDisplay,
      resultFormatted: formatDisplayNumber(rapid.rateDisplay),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate('Rapid Intercept (A)', rapid.interceptDisplay, {
          symbolLatex: 'A',
          unit: cUnit,
        }),
        makeNumericIntermediate('Rapid Rate (α)', rapid.rateDisplay, {
          symbolLatex: '\\alpha',
          unit: rUnit,
        }),
      ],
      notes: [
        'Stage 1 double Feathering (γ → β → α) seeds Stage 2 deterministic weighted Levenberg–Marquardt optimization alongside deterministic micro-parameter fallback seeds.',
      ],
    },
  ];

  const badges: string[] = ['Double Peeled (γ → β → α)'];
  const validTau = resolveValidSteadyStateInterval(input.steadyStateIntervalHours);
  if (validTau !== null) {
    const backScale = buildSteadyStateFeatheringBackScaleStep({
      steadyStateIntervalHours: validTau,
      phases: [
        { label: 'Terminal (γ)', interceptSymbol: 'C', rateSymbol: '\\gamma', line: term },
        { label: 'Intermediate (β)', interceptSymbol: 'B', rateSymbol: '\\beta', line: inter },
        { label: 'Rapid (α)', interceptSymbol: 'A', rateSymbol: '\\alpha', line: rapid },
      ],
      displayUnits,
    });
    badges.push(backScale.badge);
    steps.push(backScale.step);
  }

  return {
    sections: [
      {
        id: 'feathering',
        stage: 'feathering',
        title: 'Stage 1 Double Feathering — Tri-Exponential Peeling (γ → β → α)',
        subtitle: `Double peeling (${interPoints.length} intermediate β, ${rapidPoints.length} rapid α residuals)`,
        badges,
        steps,
      },
    ],
  };
}

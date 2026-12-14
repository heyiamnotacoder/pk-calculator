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

export interface BuildDoubleFeatheringTraceInput {
  readonly terminalObservationCount: number;
  readonly terminalLineDisplay: FeatheringLineDisplay;
  readonly distributionLineDisplay: FeatheringLineDisplay;
  readonly absorptionLineDisplay: FeatheringLineDisplay;
  readonly peeledPoints: readonly PeeledResidualPoint[];
  readonly steadyStateIntervalHours?: number | null;
  readonly displayUnits: DerivedDisplayUnits;
}

export function buildDoubleFeatheringTrace(
  input: BuildDoubleFeatheringTraceInput,
): DerivationTrace {
  const {
    terminalObservationCount,
    terminalLineDisplay: term,
    distributionLineDisplay: dist,
    absorptionLineDisplay: abs,
    peeledPoints,
    steadyStateIntervalHours,
    displayUnits,
  } = input;

  const cUnit = displayUnits.concentration.label;
  const tUnit = displayUnits.time.label;
  const rUnit = displayUnits.rateConstant.label;

  const distPoints = peeledPoints.filter((pt) => pt.phase === 'distribution');
  const absPoints = peeledPoints.filter((pt) => pt.phase === 'absorption');

  const distIntermediates: DerivationIntermediateValue[] = distPoints.map((pt) => {
    const obsDisp = displayUnits.concentration.fromBase(pt.observedBase);
    const termDisp = displayUnits.concentration.fromBase(pt.extrapolatedTerminalBase);
    return makeNumericIntermediate(
      `t = ${formatDisplayNumber(pt.timeDisplay)} ${tUnit}: ${formatDisplayNumber(obsDisp)} − ${formatDisplayNumber(termDisp)}`,
      pt.residualDisplay,
      { unit: cUnit },
    );
  });

  const absIntermediates: DerivationIntermediateValue[] = absPoints.map((pt) => {
    const obsDisp = displayUnits.concentration.fromBase(pt.observedBase);
    const biexpDisp = displayUnits.concentration.fromBase(pt.extrapolatedTerminalBase);
    return makeNumericIntermediate(
      `t = ${formatDisplayNumber(pt.timeDisplay)} ${tUnit}: ${formatDisplayNumber(biexpDisp)} − ${formatDisplayNumber(obsDisp)}`,
      pt.residualDisplay,
      { unit: cUnit },
    );
  });

  const sampleDist = distPoints[0] ?? null;
  const sampleAbs = absPoints[0] ?? null;

  const steps: DerivationStep[] = [
    {
      id: 'feathering-terminal-line',
      title: 'Step 1 — Extrapolate Terminal Phase Line (β)',
      symbolicLatex: 'C_{\\text{term}}(t) = B\\,e^{-\\beta t}',
      substitutedLatex: `C_{\\text{term}}(t) = ${formatLatexNumber(term.interceptDisplay)}\\,e^{-${formatLatexNumber(term.rateDisplay)}\\,t}`,
      resultValue: term.rateDisplay,
      resultFormatted: formatDisplayNumber(term.rateDisplay),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate('Terminal Intercept (B)', term.interceptDisplay, {
          symbolLatex: 'B',
          unit: cUnit,
        }),
        makeNumericIntermediate('Terminal Rate (β)', term.rateDisplay, {
          symbolLatex: '\\beta',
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
      title: 'Step 2 — First Peel: Distribution Residuals R₁(t)',
      symbolicLatex: 'R_1(t) = C_{\\text{obs}}(t) - B\\,e^{-\\beta t}',
      substitutedLatex: sampleDist
        ? `R_1(${formatLatexNumber(sampleDist.timeDisplay)}) = ${formatLatexNumber(displayUnits.concentration.fromBase(sampleDist.observedBase))} - ${formatLatexNumber(displayUnits.concentration.fromBase(sampleDist.extrapolatedTerminalBase))} = ${formatLatexQuantity(sampleDist.residualDisplay, cUnit)}`
        : 'R_1(t) = C_{\\text{obs}}(t) - B\\,e^{-\\beta t}',
      resultValue: sampleDist ? sampleDist.residualDisplay : null,
      resultFormatted: sampleDist ? formatDisplayNumber(sampleDist.residualDisplay) : null,
      resultUnit: cUnit,
      intermediates: distIntermediates,
      notes: [
        `Isolated ${distPoints.length} post-peak, pre-terminal positive distribution residual(s).`,
      ],
    },
    {
      id: 'feathering-peeled-regression',
      title: 'Step 3 — Peeled Distribution Phase Regression (α)',
      symbolicLatex: '\\ln R_1(t) = \\ln A - \\alpha\\,t',
      substitutedLatex: `R_1(t) = ${formatLatexNumber(dist.interceptDisplay)}\\,e^{-${formatLatexNumber(dist.rateDisplay)}\\,t} \\;\\Longrightarrow\\; \\alpha = ${formatLatexQuantity(dist.rateDisplay, rUnit)}`,
      resultValue: dist.rateDisplay,
      resultFormatted: formatDisplayNumber(dist.rateDisplay),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate('Distribution Intercept (A)', dist.interceptDisplay, {
          symbolLatex: 'A',
          unit: cUnit,
        }),
        makeNumericIntermediate('Distribution Rate (α)', dist.rateDisplay, {
          symbolLatex: '\\alpha',
          unit: rUnit,
        }),
      ],
      notes: ['Extrapolates the biexponential disposition curve A·e^(-αt) + B·e^(-βt) back to t = 0.'],
    },
    {
      id: 'feathering-second-peel',
      title: 'Step 4 — Second Peel: Absorption Residuals R₂(t)',
      symbolicLatex: 'R_2(t) = A\\,e^{-\\alpha t} + B\\,e^{-\\beta t} - C_{\\text{obs}}(t)',
      substitutedLatex: sampleAbs
        ? `R_2(${formatLatexNumber(sampleAbs.timeDisplay)}) = ${formatLatexNumber(displayUnits.concentration.fromBase(sampleAbs.extrapolatedTerminalBase))} - ${formatLatexNumber(displayUnits.concentration.fromBase(sampleAbs.observedBase))} = ${formatLatexQuantity(sampleAbs.residualDisplay, cUnit)}`
        : 'R_2(t) = A\\,e^{-\\alpha t} + B\\,e^{-\\beta t} - C_{\\text{obs}}(t)',
      resultValue: sampleAbs ? sampleAbs.residualDisplay : null,
      resultFormatted: sampleAbs ? formatDisplayNumber(sampleAbs.residualDisplay) : null,
      resultUnit: cUnit,
      intermediates: absIntermediates,
      notes: [
        `Isolated ${absPoints.length} early pre-distribution absorption residual(s) below the extrapolated biexponential line.`,
      ],
    },
    {
      id: 'feathering-absorption-regression',
      title: 'Step 5 — Peeled Absorption Phase Regression (ka)',
      symbolicLatex: '\\ln R_2(t) = \\ln I_a - k_a\\,t',
      substitutedLatex: `R_2(t) = ${formatLatexNumber(abs.interceptDisplay)}\\,e^{-${formatLatexNumber(abs.rateDisplay)}\\,t} \\;\\Longrightarrow\\; k_a = ${formatLatexQuantity(abs.rateDisplay, rUnit)}`,
      resultValue: abs.rateDisplay,
      resultFormatted: formatDisplayNumber(abs.rateDisplay),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate('Absorption Intercept (Ia)', abs.interceptDisplay, {
          symbolLatex: 'I_a',
          unit: cUnit,
        }),
        makeNumericIntermediate('Absorption Rate (ka)', abs.rateDisplay, {
          symbolLatex: 'k_a',
          unit: rUnit,
        }),
      ],
      notes: [
        'Stage 1 double Feathering seeds Stage 2 deterministic weighted Levenberg–Marquardt optimization alongside deterministic micro-parameter fallback seeds.',
      ],
    },
  ];

  const badges: string[] = ['Double Peeled (α & ka)'];
  const validTau = resolveValidSteadyStateInterval(steadyStateIntervalHours);
  if (validTau !== null) {
    const backScale = buildSteadyStateFeatheringBackScaleStep({
      steadyStateIntervalHours: validTau,
      phases: [
        { label: 'Terminal (β)', interceptSymbol: 'B', rateSymbol: '\\beta', line: term },
        { label: 'Distribution (α)', interceptSymbol: 'A', rateSymbol: '\\alpha', line: dist },
        { label: 'Absorption (ka)', interceptSymbol: 'I_a', rateSymbol: 'k_a', line: abs },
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
        title: 'Stage 1 Double Feathering — Distribution & Absorption Peeling',
        subtitle: `Triexponential peeling (${distPoints.length} distribution, ${absPoints.length} absorption residuals)`,
        badges,
        steps,
      },
    ],
  };
}

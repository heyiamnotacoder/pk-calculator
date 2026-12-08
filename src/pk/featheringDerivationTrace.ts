import {
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
} from './derivationTraceTypes';
import {
  type FeatheringLineDisplay,
  type FeatheringResult,
  type PeeledResidualPoint,
} from './feathering';
import { buildIvDoubleFeatheringTrace } from './ivDoubleFeatheringTrace';
import { formatDisplayNumber } from './numericFormat';
import { type DerivedDisplayUnits } from './types';

export interface BuildFeatheringTraceInput {
  readonly status: FeatheringResult['status'];
  readonly phaseKind: 'distribution' | 'absorption' | 'double' | 'double-iv';
  readonly reason: string | null;
  readonly terminalObservationCount: number;
  readonly terminalLineDisplay: FeatheringLineDisplay | null;
  readonly intermediateLineDisplay?: FeatheringLineDisplay | null;
  readonly peeledLineDisplay?: FeatheringLineDisplay | null;
  readonly distributionLineDisplay?: FeatheringLineDisplay | null;
  readonly absorptionLineDisplay?: FeatheringLineDisplay | null;
  readonly peeledPoints: readonly PeeledResidualPoint[];
  readonly displayUnits: DerivedDisplayUnits;
}

function buildDoubleFeatheringTrace(input: BuildFeatheringTraceInput): DerivationTrace {
  const {
    terminalObservationCount,
    terminalLineDisplay,
    distributionLineDisplay,
    absorptionLineDisplay,
    peeledPoints,
    displayUnits,
  } = input;

  const cUnit = displayUnits.concentration.label;
  const tUnit = displayUnits.time.label;
  const rUnit = displayUnits.rateConstant.label;
  const term = terminalLineDisplay!;
  const dist = distributionLineDisplay!;
  const abs = absorptionLineDisplay!;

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

  return {
    sections: [
      {
        id: 'feathering',
        stage: 'feathering',
        title: 'Stage 1 Double Feathering — Distribution & Absorption Peeling',
        subtitle: `Triexponential peeling (${distPoints.length} distribution, ${absPoints.length} absorption residuals)`,
        badges: ['Double Peeled (α & ka)'],
        steps,
      },
    ],
  };
}

export function buildFeatheringDerivationTrace(input: BuildFeatheringTraceInput): DerivationTrace {
  if (
    input.status === 'valid-3comp' &&
    input.terminalLineDisplay &&
    input.intermediateLineDisplay &&
    input.distributionLineDisplay
  ) {
    return buildIvDoubleFeatheringTrace({
      terminalObservationCount: input.terminalObservationCount,
      terminalLineDisplay: input.terminalLineDisplay,
      intermediateLineDisplay: input.intermediateLineDisplay,
      distributionLineDisplay: input.distributionLineDisplay,
      peeledPoints: input.peeledPoints,
      displayUnits: input.displayUnits,
    });
  }
  if (
    input.status === 'valid-2comp-absorption' &&
    input.terminalLineDisplay &&
    input.distributionLineDisplay &&
    input.absorptionLineDisplay
  ) {
    return buildDoubleFeatheringTrace(input);
  }

  const {
    status,
    phaseKind,
    reason,
    terminalObservationCount,
    terminalLineDisplay,
    peeledLineDisplay,
    peeledPoints,
    displayUnits,
  } = input;

  const cUnit = displayUnits.concentration.label;
  const tUnit = displayUnits.time.label;
  const rUnit = displayUnits.rateConstant.label;
  const isAbsorption = phaseKind === 'absorption';

  if (status === 'unavailable' || !terminalLineDisplay) {
    return {
      sections: [
        {
          id: 'feathering',
          stage: 'feathering',
          title: 'Stage 1 Feathering (Method of Residuals)',
          subtitle: 'Unavailable — valid Terminal Phase required',
          badges: ['Unavailable'],
          steps: [
            {
              id: 'feathering-terminal-line',
              title: 'Terminal Phase Anchor Line',
              symbolicLatex: 'C_{\\text{term}}(t) = B\\,e^{-\\beta t}',
              substitutedLatex: 'C_{\\text{term}}(t) = \\text{Unavailable}',
              resultValue: null,
              resultFormatted: null,
              intermediates: [],
              notes: [reason ?? 'A valid declining Terminal Phase (λz) is required to anchor Feathering.'],
            },
          ],
        },
      ],
    };
  }

  const termIntercept = terminalLineDisplay.interceptDisplay;
  const termRate = terminalLineDisplay.rateDisplay;
  const termSymbol = isAbsorption ? 'I' : 'B';
  const rateSymbol = isAbsorption ? 'k_e' : '\\beta';

  const steps: DerivationStep[] = [
    {
      id: 'feathering-terminal-line',
      title: 'Step 1 — Extrapolate Terminal Phase Line',
      symbolicLatex: `C_{\\text{term}}(t) = ${termSymbol}\\,e^{-${rateSymbol} t}`,
      substitutedLatex: `C_{\\text{term}}(t) = ${formatLatexNumber(termIntercept)}\\,e^{-${formatLatexNumber(termRate)}\\,t}`,
      resultValue: termRate,
      resultFormatted: formatDisplayNumber(termRate),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate(`Terminal Intercept (${isAbsorption ? 'I' : 'B'})`, termIntercept, {
          symbolLatex: termSymbol,
          unit: cUnit,
        }),
        makeNumericIntermediate(`Terminal Rate (${isAbsorption ? 'ke' : 'β'})`, termRate, {
          symbolLatex: rateSymbol,
          unit: rUnit,
        }),
        makeNumericIntermediate('Terminal Points Anchored', terminalObservationCount),
      ],
      notes: [
        `Anchored directly on the active Terminal Phase (${terminalObservationCount} Observations).`,
      ],
    },
  ];

  const peelIntermediates: DerivationIntermediateValue[] = peeledPoints.map((pt) => {
    const obsDisp = displayUnits.concentration.fromBase(pt.observedBase);
    const termDisp = displayUnits.concentration.fromBase(pt.extrapolatedTerminalBase);
    return makeNumericIntermediate(
      `t = ${formatDisplayNumber(pt.timeDisplay)} ${tUnit}: ${
        isAbsorption
          ? `${formatDisplayNumber(termDisp)} − ${formatDisplayNumber(obsDisp)}`
          : `${formatDisplayNumber(obsDisp)} − ${formatDisplayNumber(termDisp)}`
      }`,
      pt.residualDisplay,
      { unit: cUnit },
    );
  });

  const samplePt = peeledPoints[0] ?? null;
  let sampleSubLatex = 'R(t) = \\text{No positive residuals above 0.5\\% noise floor}';
  if (samplePt) {
    const obsDisp = displayUnits.concentration.fromBase(samplePt.observedBase);
    const termDisp = displayUnits.concentration.fromBase(samplePt.extrapolatedTerminalBase);
    sampleSubLatex = isAbsorption
      ? `R(${formatLatexNumber(samplePt.timeDisplay)}) = ${formatLatexNumber(termDisp)} - ${formatLatexNumber(obsDisp)} = ${formatLatexQuantity(samplePt.residualDisplay, cUnit)}`
      : `R(${formatLatexNumber(samplePt.timeDisplay)}) = ${formatLatexNumber(obsDisp)} - ${formatLatexNumber(termDisp)} = ${formatLatexQuantity(samplePt.residualDisplay, cUnit)}`;
  }

  steps.push({
    id: 'feathering-peeling',
    title: isAbsorption
      ? 'Step 2 — Absorption Residual Subtractions'
      : 'Step 2 — Distribution Residual Subtractions',
    symbolicLatex: isAbsorption
      ? 'R(t) = C_{\\text{term}}(t) - C_{\\text{obs}}(t)'
      : 'R(t) = C_{\\text{obs}}(t) - C_{\\text{term}}(t)',
    substitutedLatex: sampleSubLatex,
    resultValue: samplePt ? samplePt.residualDisplay : null,
    resultFormatted: samplePt ? formatDisplayNumber(samplePt.residualDisplay) : null,
    resultUnit: cUnit,
    intermediates: peelIntermediates,
    notes: [
      peeledPoints.length > 0
        ? `Isolated ${peeledPoints.length} positive pre-terminal residual(s) exceeding 0.5% of C_term(t).`
        : reason ?? 'No pre-terminal residuals exceeded the 0.5% noise floor.',
    ],
  });

  if (peeledLineDisplay && (status === 'valid-2comp' || status === 'valid-absorption')) {
    const peeledIntercept = peeledLineDisplay.interceptDisplay;
    const peeledRate = peeledLineDisplay.rateDisplay;
    const pSym = isAbsorption ? 'I_a' : 'A';
    const rSym = isAbsorption ? 'k_a' : '\\alpha';
    steps.push({
      id: 'feathering-peeled-regression',
      title: isAbsorption
        ? 'Step 3 — Peeled Absorption Phase Regression (ka)'
        : 'Step 3 — Peeled Distribution Phase Regression (α)',
      symbolicLatex: `\\ln R(t) = \\ln ${pSym} - ${rSym}\\,t`,
      substitutedLatex: `R(t) = ${formatLatexNumber(peeledIntercept)}\\,e^{-${formatLatexNumber(peeledRate)}\\,t} \\;\\Longrightarrow\\; ${rSym} = ${formatLatexQuantity(peeledRate, rUnit)}`,
      resultValue: peeledRate,
      resultFormatted: formatDisplayNumber(peeledRate),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate(`Peeled Intercept (${isAbsorption ? 'Ia' : 'A'})`, peeledIntercept, {
          symbolLatex: pSym,
          unit: cUnit,
        }),
        makeNumericIntermediate(`Peeled Rate (${isAbsorption ? 'ka' : 'α'})`, peeledRate, {
          symbolLatex: rSym,
          unit: rUnit,
        }),
      ],
      notes: [
        'Closed-form Stage 1 Feathering parameters seed Stage 2 deterministic weighted Levenberg–Marquardt optimization.',
      ],
    });
  } else {
    steps.push({
      id: 'feathering-peeled-regression',
      title: 'Step 3 — Peeled Phase Assessment',
      symbolicLatex: '\\ln R(t) = \\ln A - \\alpha\\,t',
      substitutedLatex: '\\text{Terminal monoexponential phase only (no separable fast phase)}',
      resultValue: null,
      resultFormatted: null,
      intermediates: [],
      notes: [reason ?? 'Profile appears monoexponential under Stage 1 Feathering.'],
    });
  }

  return {
    sections: [
      {
        id: 'feathering',
        stage: 'feathering',
        title: isAbsorption
          ? 'Stage 1 Feathering — Absorption Residual Peeling'
          : 'Stage 1 Feathering — Distribution Residual Peeling',
        subtitle:
          status === 'valid-2comp'
            ? `Biexponential peeling (${peeledPoints.length} residuals)`
            : status === 'valid-absorption'
              ? `Absorption peeling (${peeledPoints.length} residuals)`
              : 'Terminal monoexponential line only',
        badges: [
          status === 'valid-2comp'
            ? '2-Phase Peeled'
            : status === 'valid-absorption'
              ? 'Absorption Peeled'
              : 'Terminal Only',
        ],
        steps,
      },
    ],
  };
}

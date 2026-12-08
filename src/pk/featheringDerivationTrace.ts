import {
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
} from './derivationTraceTypes';
import { buildDoubleFeatheringTrace } from './doubleFeatheringTrace';
import {
  type FeatheringLineDisplay,
  type FeatheringResult,
  type PeeledResidualPoint,
} from './feathering';
import { buildIvDoubleFeatheringTrace } from './ivDoubleFeatheringTrace';
import { formatDisplayNumber } from './numericFormat';
import { buildSteadyStateFeatheringBackScaleStep } from './steadyStateFeatheringTrace';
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
  readonly steadyStateIntervalHours?: number | null;
  readonly displayUnits: DerivedDisplayUnits;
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
      steadyStateIntervalHours: input.steadyStateIntervalHours,
      displayUnits: input.displayUnits,
    });
  }
  if (
    input.status === 'valid-2comp-absorption' &&
    input.terminalLineDisplay &&
    input.distributionLineDisplay &&
    input.absorptionLineDisplay
  ) {
    return buildDoubleFeatheringTrace({
      terminalObservationCount: input.terminalObservationCount,
      terminalLineDisplay: input.terminalLineDisplay,
      distributionLineDisplay: input.distributionLineDisplay,
      absorptionLineDisplay: input.absorptionLineDisplay,
      peeledPoints: input.peeledPoints,
      steadyStateIntervalHours: input.steadyStateIntervalHours,
      displayUnits: input.displayUnits,
    });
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

  const badges: string[] = [
    status === 'valid-2comp'
      ? '2-Phase Peeled'
      : status === 'valid-absorption'
        ? 'Absorption Peeled'
        : 'Terminal Only',
  ];

  if (
    input.steadyStateIntervalHours !== undefined &&
    input.steadyStateIntervalHours !== null &&
    input.steadyStateIntervalHours > 0
  ) {
    const phases = [
      {
        label: isAbsorption ? 'Terminal (ke)' : 'Terminal (β)',
        interceptSymbol: termSymbol,
        rateSymbol,
        line: terminalLineDisplay,
      },
      ...(peeledLineDisplay && (status === 'valid-2comp' || status === 'valid-absorption')
        ? [
            {
              label: isAbsorption ? 'Absorption (ka)' : 'Distribution (α)',
              interceptSymbol: isAbsorption ? 'I_a' : 'A',
              rateSymbol: isAbsorption ? 'k_a' : '\\alpha',
              line: peeledLineDisplay,
            },
          ]
        : []),
    ];
    const backScale = buildSteadyStateFeatheringBackScaleStep({
      steadyStateIntervalHours: input.steadyStateIntervalHours,
      phases,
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
        title: isAbsorption
          ? 'Stage 1 Feathering — Absorption Residual Peeling'
          : 'Stage 1 Feathering — Distribution Residual Peeling',
        subtitle:
          status === 'valid-2comp'
            ? `Biexponential peeling (${peeledPoints.length} residuals)`
            : status === 'valid-absorption'
              ? `Absorption peeling (${peeledPoints.length} residuals)`
              : 'Terminal monoexponential line only',
        badges,
        steps,
      },
    ],
  };
}

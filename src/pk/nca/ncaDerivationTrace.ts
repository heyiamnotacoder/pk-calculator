import {
  formatLatexFixed,
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  makeTextIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
  type DerivationTraceSection,
} from '../core/derivationTraceTypes';
import { type NcaMetrics, type TrapezoidalSegment } from './nca';
import { buildDispositionSection } from './ncaDispositionTrace';
import { buildTrapezoidalSection } from './ncaTrapezoidalTrace';
import { formatDisplayNumber } from '../core/numericFormat';
import { type TerminalPhaseResult } from './terminalPhase';
import {
  type AdministrationRoute,
  type BlqPolicy,
  type DerivedDisplayUnits,
  type NormalizedObservation,
  type TrapezoidalRule,
} from '../core/types';

export interface BuildNcaTraceInput {
  readonly blqPolicy: BlqPolicy;
  readonly trapezoidalRule: TrapezoidalRule;
  readonly effectiveRoute: AdministrationRoute | undefined;
  readonly normalizedObservations: readonly NormalizedObservation[];
  readonly activeCount: number;
  readonly displayUnits: DerivedDisplayUnits;
  readonly rawDoseMg: number;
  readonly effectiveDoseMg: number;
  readonly bioavailability: number | null;
  readonly apparentParameters: boolean;
  readonly extravascularRoute: boolean;
  readonly infusionDurationHours: number | null;
  readonly c0BackExtrapolatedDisplay: number | null;
  readonly firstTwoActiveForC0: readonly [
    { readonly tDisplay: number; readonly cDisplay: number },
    { readonly tDisplay: number; readonly cDisplay: number } | null,
  ] | null;
  readonly zeroAnchorInserted: boolean;
  readonly terminalPhase: TerminalPhaseResult;
  readonly segments: readonly TrapezoidalSegment[];
  readonly metrics: NcaMetrics;
  readonly aucExtrapDisplay: number | null;
  readonly aumcExtrapDisplay: number | null;
}

function buildTerminalPhaseSection(input: BuildNcaTraceInput): DerivationTraceSection {
  const { blqPolicy, normalizedObservations, activeCount, terminalPhase, metrics, displayUnits } =
    input;
  const cUnit = displayUnits.concentration.label;
  const tUnit = displayUnits.time.label;
  const rUnit = displayUnits.rateConstant.label;
  const hlUnit = displayUnits.halfLife.label;

  const excludedCount = normalizedObservations.filter((o) => o.blqDisposition === 'excluded').length;
  const blqZeroCount = normalizedObservations.filter(
    (o) => o.blqDisposition === 'blq-zero-for-auc',
  ).length;
  const blqOmittedCount = normalizedObservations.filter(
    (o) => o.blqDisposition === 'blq-omitted',
  ).length;

  const obsNotes: string[] = [
    blqPolicy === 'regulatory'
      ? `Active BLQ Policy: Regulatory default (${blqZeroCount} pre-Tmax BLQ set to 0 for AUC; ${blqOmittedCount} post-Tmax BLQ omitted).`
      : `Active BLQ Policy: Omit-All (${blqOmittedCount} BLQ Observations omitted from both AUC and regression).`,
  ];
  if (excludedCount > 0) {
    obsNotes.push(
      `${excludedCount} Observation${excludedCount === 1 ? '' : 's'} manually excluded from NCA and Terminal Phase.`,
    );
  }

  const cMax = metrics.cMax.display!;
  const tMax = metrics.tMax.display!;
  const cLast = metrics.cLast.display!;
  const tLast = metrics.tLast.display!;

  const steps: DerivationStep[] = [
    {
      id: 'nca-active-observations',
      title: 'Quantifiable Observations, BLQ Policy & Observed Extrema',
      symbolicLatex:
        'C_{\\max} = \\max_{i} C_i, \\quad T_{\\max} = t(C_{\\max}), \\quad C_{\\text{last}} = C(T_{\\text{last}})',
      substitutedLatex: `C_{\\max} = ${formatLatexQuantity(cMax, cUnit)}\\;\\text{at}\\;T_{\\max} = ${formatLatexQuantity(tMax, tUnit)}, \\quad C_{\\text{last}} = ${formatLatexQuantity(cLast, cUnit)}\\;\\text{at}\\;T_{\\text{last}} = ${formatLatexQuantity(tLast, tUnit)}`,
      resultValue: cMax,
      resultFormatted: formatDisplayNumber(cMax),
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('Quantifiable Observations', activeCount, {
          symbolLatex: 'n_{\\text{obs}}',
        }),
        makeNumericIntermediate('Excluded Observations', excludedCount),
        makeNumericIntermediate('BLQ Set to 0 (Pre-Tmax)', blqZeroCount),
        makeNumericIntermediate('BLQ Omitted', blqOmittedCount),
      ],
      notes: obsNotes,
    },
  ];

  const lambdaZ = metrics.lambdaZ.display;
  const halfLife = metrics.halfLife.display;
  const regDisp = terminalPhase.regressionDisplay;

  if (terminalPhase.status === 'valid' && lambdaZ !== null && regDisp !== null) {
    const slopeDisp = -lambdaZ;
    const r2 = terminalPhase.rSquared ?? 1;
    const adjR2 = terminalPhase.adjustedRSquared;
    const tRange = terminalPhase.timeRangeDisplay;

    const termIntermediates: DerivationIntermediateValue[] = [
      makeNumericIntermediate('Terminal Points (n)', terminalPhase.pointCount, {
        symbolLatex: 'n_{\\text{term}}',
      }),
      makeNumericIntermediate('Log-Linear Slope (m)', slopeDisp, {
        symbolLatex: 'm',
        unit: rUnit,
      }),
      makeNumericIntermediate('Log-Linear Intercept', regDisp.interceptLn, {
        symbolLatex: '\\beta_0',
      }),
      makeNumericIntermediate('R²', r2, {
        symbolLatex: 'R^2',
        formatted: r2.toFixed(4),
      }),
    ];
    if (adjR2 !== null) {
      termIntermediates.push(
        makeNumericIntermediate('Adjusted R²', adjR2, {
          symbolLatex: 'R^2_{\\text{adj}}',
          formatted: adjR2.toFixed(4),
        }),
      );
    }
    if (tRange) {
      termIntermediates.push(
        makeTextIntermediate(
          'Terminal Time Window',
          `${formatDisplayNumber(tRange[0])}–${formatDisplayNumber(tRange[1])} ${tUnit}`,
        ),
      );
    }

    const termNotes: string[] = [
      terminalPhase.mode === 'manual'
        ? `Manual Terminal Phase override active (${terminalPhase.pointCount} user-selected Observations; WinNonlin auto rule bypassed).`
        : `Phoenix WinNonlin adjusted-R² rule evaluated ${terminalPhase.candidates.length} candidate subset(s) and selected the last ${terminalPhase.pointCount} post-Tmax Observations (tie tolerance 0.0001 favors more points).`,
    ];

    steps.push({
      id: 'nca-terminal-regression',
      title: 'Terminal Phase Log-Linear Regression (λz)',
      symbolicLatex:
        '\\ln C(t) = \\beta_0 + m\\,t, \\quad \\lambda_z = -m, \\quad R^2_{\\text{adj}} = 1 - \\frac{(1 - R^2)(n - 1)}{n - 2}',
      substitutedLatex: `\\ln C(t) = ${formatLatexNumber(regDisp.interceptLn)} - ${formatLatexNumber(lambdaZ)}\\,t \\;\\Longrightarrow\\; \\lambda_z = ${formatLatexQuantity(lambdaZ, rUnit)}${adjR2 !== null ? `, \\quad R^2_{\\text{adj}} = ${formatLatexFixed(adjR2, 4)}` : ''}`,
      resultValue: lambdaZ,
      resultFormatted: formatDisplayNumber(lambdaZ),
      resultUnit: rUnit,
      intermediates: termIntermediates,
      notes: termNotes,
    });

    if (halfLife !== null) {
      steps.push({
        id: 'nca-half-life',
        title: 'Terminal Elimination Half-Life (t½)',
        symbolicLatex: 't_{1/2} = \\frac{\\ln 2}{\\lambda_z}',
        substitutedLatex: `t_{1/2} = \\frac{0.69315}{${formatLatexQuantity(lambdaZ, rUnit)}} = ${formatLatexQuantity(halfLife, hlUnit)}`,
        resultValue: halfLife,
        resultFormatted: formatDisplayNumber(halfLife),
        resultUnit: hlUnit,
        intermediates: [
          makeNumericIntermediate('Terminal Rate Constant', lambdaZ, {
            symbolLatex: '\\lambda_z',
            unit: rUnit,
          }),
        ],
        notes: [
          'Constant log-linear terminal elimination half-life derived from the active Terminal Phase.',
        ],
      });
    }
  } else {
    const statusMessage =
      terminalPhase.status === 'insufficient-points'
        ? `Insufficient post-Tmax positive Observations (${terminalPhase.pointCount} selected; at least 3 required).`
        : 'Log-linear regression yielded a non-declining slope (m ≥ 0); λz and extrapolated NCA parameters are unavailable.';
    steps.push({
      id: 'nca-terminal-regression',
      title: 'Terminal Phase Log-Linear Regression (λz)',
      symbolicLatex: '\\lambda_z = -m \\quad (\\text{requires } n \\ge 3 \\text{ and } m < 0)',
      substitutedLatex: '\\lambda_z = \\text{Unavailable}',
      resultValue: null,
      resultFormatted: null,
      resultUnit: rUnit,
      intermediates: [makeNumericIntermediate('Selected Terminal Points', terminalPhase.pointCount)],
      notes: [statusMessage],
    });
  }

  return {
    id: 'nca-terminal-phase',
    stage: 'nca-terminal-phase',
    title: 'NCA — Terminal Phase & Half-Life',
    subtitle:
      terminalPhase.mode === 'manual'
        ? `Manual Terminal Phase (${terminalPhase.pointCount} pts)`
        : `WinNonlin Adjusted-R² Auto (${terminalPhase.pointCount} pts)`,
    badges: [
      terminalPhase.mode === 'manual' ? 'Manual Terminal Phase' : 'Auto Terminal Phase',
      blqPolicy === 'regulatory' ? 'BLQ: Regulatory' : 'BLQ: Omit All',
    ],
    steps,
  };
}

export function buildNcaDerivationTrace(input: BuildNcaTraceInput): DerivationTrace {
  const sections: DerivationTraceSection[] = [
    buildTerminalPhaseSection(input),
    buildTrapezoidalSection(input),
  ];
  const disposition = buildDispositionSection(input);
  if (disposition.steps.length > 0) {
    sections.push(disposition);
  }
  return { sections };
}

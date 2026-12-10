import {
  formatLatexFixed,
  formatLatexNumber,
  formatLatexQuantity,
  formatLatexUnit,
  makeNumericIntermediate,
  makeTextIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
  type DerivationTraceSection,
} from '../core/derivationTraceTypes';
import { buildMultiDoseDispositionSection } from './ncaMultiDoseDispositionTrace';
import {
  type NcaMetrics,
  type NcaMultiDoseContext,
  type TrapezoidalSegment,
} from './ncaTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import { type TerminalPhaseResult } from './terminalPhase';
import {
  type AdministrationRoute,
  type BlqPolicy,
  type DerivedDisplayUnits,
  type TrapezoidalRule,
} from '../core/types';

export interface BuildMultiDoseNcaTraceInput {
  readonly blqPolicy: BlqPolicy;
  readonly trapezoidalRule: TrapezoidalRule;
  readonly effectiveRoute: AdministrationRoute | undefined;
  readonly multiDose: NcaMultiDoseContext;
  readonly displayUnits: DerivedDisplayUnits;
  readonly rawDoseMg: number;
  readonly effectiveDoseMg: number;
  readonly bioavailability: number | null;
  readonly apparentParameters: boolean;
  readonly extravascularRoute: boolean;
  readonly c0BackExtrapolatedDisplay: number | null;
  readonly firstTwoActiveForC0: readonly [
    { readonly tDisplay: number; readonly cDisplay: number },
    { readonly tDisplay: number; readonly cDisplay: number } | null,
  ] | null;
  readonly zeroAnchorInserted: boolean;
  readonly steadyStatePeriodicityAnchorDisplay: number | null;
  readonly terminalPhase: TerminalPhaseResult;
  readonly segments: readonly TrapezoidalSegment[];
  readonly metrics: NcaMetrics;
}

function buildIntervalTerminalSection(input: BuildMultiDoseNcaTraceInput): DerivationTraceSection {
  const { blqPolicy, multiDose, terminalPhase, metrics, displayUnits } = input;
  const cUnit = displayUnits.concentration.label;
  const tUnit = displayUnits.time.label;
  const rUnit = displayUnits.rateConstant.label;
  const hlUnit = displayUnits.halfLife.label;
  const iv = multiDose.activeInterval;

  const cMax = metrics.cMax.display;
  const tMax = metrics.tMax.display;
  const cMin = metrics.cMin.display;
  const cTrough = metrics.cTrough.display;

  const extremaIntermediates: DerivationIntermediateValue[] = [
    makeTextIntermediate(
      'Active Dosing Interval',
      `${iv.label} [${formatDisplayNumber(iv.startTimeDisplay)}–${formatDisplayNumber(iv.endTimeDisplay)} ${tUnit}]`,
    ),
    makeNumericIntermediate('Dosing Interval (τ)', iv.tauDisplay, {
      symbolLatex: '\\tau',
      unit: tUnit,
    }),
    makeNumericIntermediate('Interval Active Observations', iv.activeObservationCount, {
      symbolLatex: 'n_{\\text{obs}}',
    }),
  ];
  if (cMin !== null) {
    extremaIntermediates.push(
      makeNumericIntermediate('Minimum Concentration (Cmin)', cMin, {
        symbolLatex: 'C_{\\min}',
        unit: cUnit,
      }),
    );
  }
  if (cTrough !== null) {
    extremaIntermediates.push(
      makeNumericIntermediate('Trough Concentration (Ctrough)', cTrough, {
        symbolLatex: 'C_{\\text{trough}}',
        unit: cUnit,
      }),
    );
  }

  const steps: DerivationStep[] = [
    {
      id: 'nca-interval-extrema',
      title: `Active Dosing Interval (${iv.label}) & Observed Extrema`,
      symbolicLatex:
        'C_{\\max} = \\max_{t \\in [t_0, t_0 + \\tau]} C(t), \\quad T_{\\max} = t(C_{\\max}) - t_0, \\quad C_{\\min} = \\min_{t \\in [t_0, t_0 + \\tau]} C(t)',
      substitutedLatex:
        cMax !== null && tMax !== null
          ? `C_{\\max} = ${formatLatexQuantity(cMax, cUnit)}\\;\\text{at}\\;T_{\\max} = ${formatLatexQuantity(tMax, tUnit)}${cMin !== null ? `, \\quad C_{\\min} = ${formatLatexQuantity(cMin, cUnit)}` : ''}${cTrough !== null ? `, \\quad C_{\\text{trough}} = ${formatLatexQuantity(cTrough, cUnit)}` : ''}`
          : '\\text{No quantifiable Observations in active interval}',
      resultValue: cMax,
      resultFormatted: cMax !== null ? formatDisplayNumber(cMax) : null,
      resultUnit: cUnit,
      intermediates: extremaIntermediates,
      notes: [
        multiDose.mode === 'steady-state-interval'
          ? `Steady-State Interval mode integrates directly over [0, ${formatDisplayNumber(iv.tauDisplay)} ${tUnit}] with repeating Maintenance Dose ${formatDisplayNumber(iv.doseAmountDisplay)} ${displayUnits.dose.label}.`
          : `Dosing History interval ${iv.label} covers [${formatDisplayNumber(iv.startTimeDisplay)}, ${formatDisplayNumber(iv.endTimeDisplay)} ${tUnit}] (τ = ${formatDisplayNumber(iv.tauDisplay)} ${tUnit}); Tmax is reported relative to interval dose time t₀ = ${formatDisplayNumber(iv.startTimeDisplay)} ${tUnit}.`,
      ],
    },
  ];

  const lambdaZ = metrics.lambdaZ.display;
  const halfLife = metrics.halfLife.display;
  const regDisp = terminalPhase.regressionDisplay;

  if (terminalPhase.status === 'valid' && lambdaZ !== null && regDisp !== null) {
    const adjR2 = terminalPhase.adjustedRSquared;
    const r2 = terminalPhase.rSquared ?? 1;
    steps.push({
      id: 'nca-terminal-regression',
      title: 'Interval Terminal Phase Log-Linear Regression (λz)',
      symbolicLatex:
        '\\ln C(t) = \\beta_0 + m\\,t, \\quad \\lambda_z = -m, \\quad t_{1/2} = \\frac{\\ln 2}{\\lambda_z}',
      substitutedLatex: `\\lambda_z = ${formatLatexQuantity(lambdaZ, rUnit)}, \\quad t_{1/2} = ${halfLife !== null ? formatLatexQuantity(halfLife, hlUnit) : '\\text{—}'}${adjR2 !== null ? `, \\quad R^2_{\\text{adj}} = ${formatLatexFixed(adjR2, 4)}` : ''}`,
      resultValue: lambdaZ,
      resultFormatted: formatDisplayNumber(lambdaZ),
      resultUnit: rUnit,
      intermediates: [
        makeNumericIntermediate('Terminal Points (n)', terminalPhase.pointCount, {
          symbolLatex: 'n_{\\text{term}}',
        }),
        makeNumericIntermediate('R²', r2, { symbolLatex: 'R^2', formatted: r2.toFixed(4) }),
        ...(adjR2 !== null
          ? [
              makeNumericIntermediate('Adjusted R²', adjR2, {
                symbolLatex: 'R^2_{\\text{adj}}',
                formatted: adjR2.toFixed(4),
              }),
            ]
          : []),
      ],
      notes: [
        terminalPhase.mode === 'manual'
          ? `Manual Terminal Phase override active within ${iv.label} (${terminalPhase.pointCount} points).`
          : `WinNonlin adjusted-R² auto-selection within ${iv.label} (${terminalPhase.pointCount} post-Tmax points).`,
      ],
    });
  } else {
    steps.push({
      id: 'nca-terminal-regression',
      title: 'Interval Terminal Phase Log-Linear Regression (λz)',
      symbolicLatex: '\\lambda_z = -m \\quad (\\text{requires } n \\ge 3 \\text{ declining post-}T_{\\max}\\text{ points})',
      substitutedLatex: '\\lambda_z = \\text{Unavailable}',
      resultValue: null,
      resultFormatted: null,
      resultUnit: rUnit,
      intermediates: [makeNumericIntermediate('Selected Terminal Points', terminalPhase.pointCount)],
      notes: [
        'Fewer than 3 declining post-Tmax Observations in the active interval; λz, t½, and λz-dependent extrapolation to exact τ are unavailable.',
      ],
    });
  }

  return {
    id: 'nca-terminal-phase',
    stage: 'nca-terminal-phase',
    title: `Multi-Dose NCA (${iv.label}) — Interval Extrema & Terminal Phase`,
    subtitle: `${iv.label} [${formatDisplayNumber(iv.startTimeDisplay)}–${formatDisplayNumber(iv.endTimeDisplay)} ${tUnit}] · τ = ${formatDisplayNumber(iv.tauDisplay)} ${tUnit}`,
    badges: [
      multiDose.mode === 'steady-state-interval' ? 'Steady-State Interval' : `Interval ${iv.label}`,
      blqPolicy === 'regulatory' ? 'BLQ: Regulatory' : 'BLQ: Omit All',
    ],
    steps,
  };
}

function buildIntervalTrapezoidalSection(input: BuildMultiDoseNcaTraceInput): DerivationTraceSection {
  const {
    trapezoidalRule,
    multiDose,
    displayUnits,
    c0BackExtrapolatedDisplay,
    firstTwoActiveForC0,
    zeroAnchorInserted,
    steadyStatePeriodicityAnchorDisplay,
    segments,
    metrics,
  } = input;

  const cUnit = displayUnits.concentration.label;
  const tUnit = displayUnits.time.label;
  const aucUnit = metrics.aucTau.unit;
  const aumcUnit = metrics.aumcTau.unit;
  const iv = multiDose.activeInterval;
  const steps: DerivationStep[] = [];

  if (c0BackExtrapolatedDisplay !== null && firstTwoActiveForC0) {
    const [p1, p2] = firstTwoActiveForC0;
    const isLogExtrap = p2 !== null && p2.tDisplay > p1.tDisplay && p2.cDisplay < p1.cDisplay;
    const relT1 = p1.tDisplay - iv.startTimeDisplay;
    const relT2 = p2 ? p2.tDisplay - iv.startTimeDisplay : 0;
    steps.push({
      id: 'nca-c0-boundary',
      title: `IV Bolus Post-Dose Initial Concentration Back-Extrapolation (C₀⁺ at ${iv.label})`,
      symbolicLatex: isLogExtrap
        ? 'C(t_0^+) = \\exp\\!\\left(\\ln C_1 - \\frac{\\ln C_2 - \\ln C_1}{\\Delta t_2 - \\Delta t_1}\\,\\Delta t_1\\right)'
        : 'C(t_0^+) = C_1',
      substitutedLatex: isLogExtrap
        ? `C(t_0^+) = \\exp\\!\\left(\\ln(${formatLatexNumber(p1.cDisplay)}) - \\frac{\\ln(${formatLatexNumber(p2.cDisplay)}) - \\ln(${formatLatexNumber(p1.cDisplay)})}{${formatLatexNumber(relT2)} - ${formatLatexNumber(relT1)}} \\cdot ${formatLatexNumber(relT1)}\\right) = ${formatLatexQuantity(c0BackExtrapolatedDisplay, cUnit)}`
        : `C(t_0^+) = ${formatLatexQuantity(c0BackExtrapolatedDisplay, cUnit)}`,
      resultValue: c0BackExtrapolatedDisplay,
      resultFormatted: formatDisplayNumber(c0BackExtrapolatedDisplay),
      resultUnit: cUnit,
      intermediates: [],
      notes: [
        'WinNonlin IV Bolus boundary convention: back-extrapolates post-dose C(t₀⁺) from the first two declining post-dose Observations, keeping any pre-dose C(t₀⁻) solely as trough.',
      ],
    });
  } else if (steadyStatePeriodicityAnchorDisplay !== null) {
    steps.push({
      id: 'nca-ss-start-anchor',
      title: 'Steady-State Interval Periodicity Start Anchor (C(t₀) = C(t₀ + τ))',
      symbolicLatex: 'C(t_0) = C(t_0 + \\tau)',
      substitutedLatex: `C(${formatLatexNumber(iv.startTimeDisplay)}) = ${formatLatexQuantity(steadyStatePeriodicityAnchorDisplay, cUnit)}`,
      resultValue: steadyStatePeriodicityAnchorDisplay,
      resultFormatted: formatDisplayNumber(steadyStatePeriodicityAnchorDisplay),
      resultUnit: cUnit,
      intermediates: [],
      notes: [
        'Pre-dose Observation at interval start was not recorded; steady-state periodicity C(0) = C(τ) anchors the start of trapezoidal integration.',
      ],
    });
  } else if (zeroAnchorInserted) {
    steps.push({
      id: 'nca-zero-anchor',
      title: 'Dose 1 Initial Anchor (t = t₀, C = 0)',
      symbolicLatex: 'C(t_0) = 0',
      substitutedLatex: `C(${formatLatexNumber(iv.startTimeDisplay)}) = 0\\,${formatLatexUnit(cUnit)}`,
      resultValue: 0,
      resultFormatted: '0',
      resultUnit: cUnit,
      intermediates: [],
      notes: ['Inserted Dose 1 origin anchor (C = 0) prior to first quantifiable non-bolus Observation.'],
    });
  }

  if (
    multiDose.tauBoundaryMethod === 'extrapolated' &&
    multiDose.cTauDisplay !== null &&
    metrics.cLast.display !== null &&
    metrics.tLast.display !== null &&
    metrics.lambdaZ.display !== null
  ) {
    const dt = iv.tauDisplay - metrics.tLast.display;
    steps.push({
      id: 'nca-tau-boundary',
      title: 'Interval End Boundary Extrapolation to Exact τ (t_last < τ)',
      symbolicLatex: 'C(t_0 + \\tau) = C_{\\text{last}} \\cdot e^{-\\lambda_z (\\tau - T_{\\text{last}})}',
      substitutedLatex: `C(${formatLatexNumber(iv.endTimeDisplay)}) = ${formatLatexNumber(metrics.cLast.display)} \\cdot e^{-${formatLatexNumber(metrics.lambdaZ.display)} \\cdot ${formatLatexNumber(dt)}} = ${formatLatexQuantity(multiDose.cTauDisplay, cUnit)}`,
      resultValue: multiDose.cTauDisplay,
      resultFormatted: formatDisplayNumber(multiDose.cTauDisplay),
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('Last Observed Relative Time', metrics.tLast.display, {
          symbolLatex: 'T_{\\text{last}}',
          unit: tUnit,
        }),
        makeNumericIntermediate('Extrapolation Span (τ − Tlast)', dt, { unit: tUnit }),
      ],
      notes: [
        'Last quantifiable Observation occurred before exact τ; C(τ) was log-linearly extrapolated using interval λz to close [t_last, t₀ + τ].',
      ],
    });
  } else if (multiDose.tauBoundaryMethod === 'interpolated' && multiDose.cTauDisplay !== null) {
    steps.push({
      id: 'nca-tau-boundary',
      title: 'Interval End Boundary Interpolation to Exact τ',
      symbolicLatex:
        trapezoidalRule === 'linear-up-log-down'
          ? 'C(t_0 + \\tau) = \\exp\\!\\left(\\ln C_1 + \\frac{\\ln C_2 - \\ln C_1}{t_2 - t_1}(t_0 + \\tau - t_1)\\right)'
          : 'C(t_0 + \\tau) = C_1 + \\frac{C_2 - C_1}{t_2 - t_1}(t_0 + \\tau - t_1)',
      substitutedLatex: `C(${formatLatexNumber(iv.endTimeDisplay)}) = ${formatLatexQuantity(multiDose.cTauDisplay, cUnit)}`,
      resultValue: multiDose.cTauDisplay,
      resultFormatted: formatDisplayNumber(multiDose.cTauDisplay),
      resultUnit: cUnit,
      intermediates: [],
      notes: [
        'Washout Observation past t₀ + τ enabled direct boundary interpolation at exact τ without requiring λz extrapolation.',
      ],
    });
  } else if (multiDose.tauBoundaryMethod === 'unavailable') {
    steps.push({
      id: 'nca-tau-boundary',
      title: 'Interval End Boundary Extrapolation to Exact τ (Unavailable)',
      symbolicLatex: 'C(t_0 + \\tau) = C_{\\text{last}} \\cdot e^{-\\lambda_z (\\tau - T_{\\text{last}})}',
      substitutedLatex: 'C(t_0 + \\tau) = \\text{Unavailable (}\\lambda_z\\text{ required)}',
      resultValue: null,
      resultFormatted: null,
      resultUnit: cUnit,
      intermediates: [],
      notes: [
        't_last < τ requires Terminal Phase λz to extrapolate to exact τ, but fewer than 3 declining post-Tmax Observations are available in this interval.',
      ],
    });
  }

  const aucTau = metrics.aucTau.display;
  const aumcTau = metrics.aumcTau.display;
  const logDownCount = segments.filter((s) => s.method === 'log-down').length;
  const linearCount = segments.length - logDownCount;

  const segmentIntermediates: DerivationIntermediateValue[] = segments.map((seg, idx) =>
    makeTextIntermediate(
      `Seg ${idx + 1}: ${formatDisplayNumber(seg.tStartDisplay)}→${formatDisplayNumber(seg.tEndDisplay)} ${tUnit} (${seg.method === 'log-down' ? 'Log-Down' : 'Linear'})`,
      `ΔAUC = ${formatDisplayNumber(seg.aucDisplay)} ${aucUnit}`,
    ),
  );

  steps.push({
    id: 'nca-trapezoidal-tau',
    title: `Dosing-Interval Trapezoidal Integration (AUC₀→τ: ${segments.length} Segments)`,
    symbolicLatex:
      trapezoidalRule === 'linear-up-log-down'
        ? 'AUC_{0 \\to \\tau} = \\sum_{i} \\Delta AUC_i \\quad \\left(\\Delta AUC_{\\text{lin}} = \\frac{C_1+C_2}{2}\\Delta t,\\; \\Delta AUC_{\\text{log}} = \\frac{C_1-C_2}{\\ln(C_1/C_2)}\\Delta t\\right)'
        : 'AUC_{0 \\to \\tau} = \\sum_{i} \\frac{C_i + C_{i+1}}{2}(t_{i+1} - t_i)',
    substitutedLatex:
      aucTau !== null
        ? `AUC_{0 \\to \\tau} = ${formatLatexQuantity(aucTau, aucUnit)}${aumcTau !== null ? `, \\quad AUMC_{0 \\to \\tau} = ${formatLatexQuantity(aumcTau, aumcUnit)}` : ''}`
        : 'AUC_{0 \\to \\tau} = \\text{Unavailable (cannot close to exact }\\tau\\text{)}',
    resultValue: aucTau,
    resultFormatted: aucTau !== null ? formatDisplayNumber(aucTau) : null,
    resultUnit: aucUnit,
    intermediates: segmentIntermediates,
    notes: [
      trapezoidalRule === 'linear-up-log-down'
        ? `Linear-Up / Log-Down applied over ${iv.label} [${formatDisplayNumber(iv.startTimeDisplay)}–${formatDisplayNumber(iv.endTimeDisplay)} ${tUnit}]: ${linearCount} linear and ${logDownCount} log-down segment(s).`
        : `Pure Linear Trapezoidal applied across all ${segments.length} segment(s) in ${iv.label}.`,
    ],
  });

  return {
    id: 'nca-trapezoidal',
    stage: 'nca-trapezoidal',
    title: `Multi-Dose NCA (${iv.label}) — Interval AUC₀→τ Integration`,
    subtitle: `${trapezoidalRule === 'linear-up-log-down' ? 'Linear-Up / Log-Down' : 'Linear Trapezoidal'} · ${segments.length} segments`,
    badges: [
      trapezoidalRule === 'linear-up-log-down' ? 'Linear-Up / Log-Down' : 'Linear Trapezoidal',
      `τ Boundary: ${multiDose.tauBoundaryMethod}`,
    ],
    steps,
  };
}

export function buildMultiDoseNcaDerivationTrace(
  input: BuildMultiDoseNcaTraceInput,
): DerivationTrace {
  return {
    sections: [
      buildIntervalTerminalSection(input),
      buildIntervalTrapezoidalSection(input),
      buildMultiDoseDispositionSection(input),
    ],
  };
}

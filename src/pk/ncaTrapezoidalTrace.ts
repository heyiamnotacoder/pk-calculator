import {
  formatLatexNumber,
  formatLatexQuantity,
  formatLatexUnit,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTraceSection,
} from './derivationTraceTypes';
import { type BuildNcaTraceInput } from './ncaDerivationTrace';
import { formatDisplayNumber } from './numericFormat';

export function buildTrapezoidalSection(input: BuildNcaTraceInput): DerivationTraceSection {
  const {
    trapezoidalRule,
    displayUnits,
    c0BackExtrapolatedDisplay,
    firstTwoActiveForC0,
    zeroAnchorInserted,
    segments,
    metrics,
    aucExtrapDisplay,
    aumcExtrapDisplay,
  } = input;

  const cUnit = displayUnits.concentration.label;
  const tUnit = displayUnits.time.label;
  const aucUnit = metrics.aucLast.unit;
  const aumcUnit = metrics.aumcLast.unit;
  const rUnit = displayUnits.rateConstant.label;

  const steps: DerivationStep[] = [];

  if (c0BackExtrapolatedDisplay !== null && firstTwoActiveForC0) {
    const [p1, p2] = firstTwoActiveForC0;
    const isLogExtrap = p2 !== null && p2.tDisplay > p1.tDisplay && p2.cDisplay < p1.cDisplay;
    steps.push({
      id: 'nca-c0-boundary',
      title: 'IV Bolus Initial Concentration Back-Extrapolation (C₀)',
      symbolicLatex: isLogExtrap
        ? 'C_0 = \\exp\\!\\left(\\ln C_1 - \\frac{\\ln C_2 - \\ln C_1}{t_2 - t_1}\\,t_1\\right)'
        : 'C_0 = C_1',
      substitutedLatex: isLogExtrap
        ? `C_0 = \\exp\\!\\left(\\ln(${formatLatexNumber(p1.cDisplay)}) - \\frac{\\ln(${formatLatexNumber(p2.cDisplay)}) - \\ln(${formatLatexNumber(p1.cDisplay)})}{${formatLatexNumber(p2.tDisplay)} - ${formatLatexNumber(p1.tDisplay)}} \\cdot ${formatLatexNumber(p1.tDisplay)}\\right) = ${formatLatexQuantity(c0BackExtrapolatedDisplay, cUnit)}`
        : `C_0 = ${formatLatexQuantity(c0BackExtrapolatedDisplay, cUnit)}`,
      resultValue: c0BackExtrapolatedDisplay,
      resultFormatted: formatDisplayNumber(c0BackExtrapolatedDisplay),
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('First Observation Time (t₁)', p1.tDisplay, {
          symbolLatex: 't_1',
          unit: tUnit,
        }),
        makeNumericIntermediate('First Observation Conc (C₁)', p1.cDisplay, {
          symbolLatex: 'C_1',
          unit: cUnit,
        }),
      ],
      notes: [
        'WinNonlin IV Bolus boundary convention: back-extrapolates to t = 0 from the first two declining Observations.',
      ],
    });
  } else if (zeroAnchorInserted) {
    steps.push({
      id: 'nca-zero-anchor',
      title: 'Non-Bolus Initial Anchor (t = 0)',
      symbolicLatex: 'C(0) = 0',
      substitutedLatex: `C(0) = 0\\,${formatLatexUnit(cUnit)}`,
      resultValue: 0,
      resultFormatted: '0',
      resultUnit: cUnit,
      intermediates: [],
      notes: [
        'Inserted origin anchor (t = 0, C = 0) prior to the first quantifiable non-bolus Observation for trapezoidal integration.',
      ],
    });
  }

  const logDownSegments = segments.filter((s) => s.method === 'log-down');
  const linearSegments = segments.filter((s) => s.method === 'linear');
  const aucLast = metrics.aucLast.display!;
  const aumcLast = metrics.aumcLast.display!;

  const useLogDownFormula = trapezoidalRule === 'linear-up-log-down' && logDownSegments.length > 0;
  const symbolicTrap = useLogDownFormula
    ? '\\Delta AUC_{\\text{lin}} = \\frac{C_1 + C_2}{2}\\Delta t, \\quad \\Delta AUC_{\\text{log}} = \\frac{C_1 - C_2}{\\ln(C_1/C_2)}\\Delta t, \\quad AUC_{0 \\to t} = \\sum_{i=1}^{N} \\Delta AUC_i'
    : '\\Delta AUC_i = \\frac{C_i + C_{i+1}}{2}(t_{i+1} - t_i), \\quad \\Delta AUMC_i = \\frac{t_i C_i + t_{i+1} C_{i+1}}{2}(t_{i+1} - t_i)';

  const sampleSeg = logDownSegments[0] ?? linearSegments[0] ?? null;
  let sampleDetail = '';
  if (sampleSeg) {
    const dt = sampleSeg.tEndDisplay - sampleSeg.tStartDisplay;
    if (sampleSeg.method === 'log-down') {
      sampleDetail = `\\text{e.g. }[${formatLatexNumber(sampleSeg.tStartDisplay)}, ${formatLatexNumber(sampleSeg.tEndDisplay)}]:\\; \\Delta AUC = \\frac{${formatLatexNumber(sampleSeg.cStartDisplay)} - ${formatLatexNumber(sampleSeg.cEndDisplay)}}{\\ln(${formatLatexNumber(sampleSeg.cStartDisplay)}/${formatLatexNumber(sampleSeg.cEndDisplay)})} \\cdot ${formatLatexNumber(dt)} = ${formatLatexNumber(sampleSeg.aucDisplay)};\\quad `;
    } else {
      sampleDetail = `\\text{e.g. }[${formatLatexNumber(sampleSeg.tStartDisplay)}, ${formatLatexNumber(sampleSeg.tEndDisplay)}]:\\; \\Delta AUC = \\frac{${formatLatexNumber(sampleSeg.cStartDisplay)} + ${formatLatexNumber(sampleSeg.cEndDisplay)}}{2} \\cdot ${formatLatexNumber(dt)} = ${formatLatexNumber(sampleSeg.aucDisplay)};\\quad `;
    }
  }

  const segmentIntermediates: DerivationIntermediateValue[] = segments.map((seg, idx) =>
    makeNumericIntermediate(
      `Seg ${idx + 1}: ${formatDisplayNumber(seg.tStartDisplay)}→${formatDisplayNumber(seg.tEndDisplay)} ${tUnit} (${seg.method === 'log-down' ? 'Log-Down' : 'Linear'})`,
      seg.aucDisplay,
      { unit: aucUnit },
    ),
  );
  segmentIntermediates.push(
    makeNumericIntermediate('AUMC₀→t (Total)', aumcLast, {
      symbolLatex: 'AUMC_{0 \\to t}',
      unit: aumcUnit,
    }),
  );

  steps.push({
    id: 'nca-trapezoidal-sum',
    title: `Trapezoidal Integration (${segments.length} Segments: AUC₀→t & AUMC₀→t)`,
    symbolicLatex: symbolicTrap,
    substitutedLatex: `${sampleDetail}AUC_{0 \\to t} = ${formatLatexQuantity(aucLast, aucUnit)}, \\quad AUMC_{0 \\to t} = ${formatLatexQuantity(aumcLast, aumcUnit)}`,
    resultValue: aucLast,
    resultFormatted: formatDisplayNumber(aucLast),
    resultUnit: aucUnit,
    intermediates: segmentIntermediates,
    notes: [
      trapezoidalRule === 'linear-up-log-down'
        ? `Linear-Up / Log-Down rule applied: ${linearSegments.length} linear segment(s) and ${logDownSegments.length} log-down declining segment(s).`
        : `Pure Linear Trapezoidal rule applied across all ${segments.length} segment(s).`,
    ],
  });

  const lambdaZ = metrics.lambdaZ.display;
  const aucInf = metrics.aucInf.display;
  const pctExtrap = metrics.percentAucExtrap.display;
  const aumcInf = metrics.aumcInf.display;
  const cLast = metrics.cLast.display!;
  const tLast = metrics.tLast.display!;

  if (
    lambdaZ !== null &&
    aucExtrapDisplay !== null &&
    aucInf !== null &&
    pctExtrap !== null &&
    aumcExtrapDisplay !== null &&
    aumcInf !== null
  ) {
    steps.push({
      id: 'nca-auc-extrapolation',
      title: 'Tail Extrapolation (AUC₀→∞, %AUC_extrap & AUMC₀→∞)',
      symbolicLatex:
        'AUC_{0 \\to \\infty} = AUC_{0 \\to t} + \\frac{C_{\\text{last}}}{\\lambda_z}, \\quad \\%AUC_{\\text{extrap}} = \\frac{AUC_{t \\to \\infty}}{AUC_{0 \\to \\infty}} \\times 100\\%, \\quad AUMC_{t \\to \\infty} = \\frac{T_{\\text{last}} C_{\\text{last}}}{\\lambda_z} + \\frac{C_{\\text{last}}}{\\lambda_z^2}',
      substitutedLatex: `AUC_{0 \\to \\infty} = ${formatLatexNumber(aucLast)} + \\frac{${formatLatexNumber(cLast)}}{${formatLatexNumber(lambdaZ)}} = ${formatLatexNumber(aucLast)} + ${formatLatexNumber(aucExtrapDisplay)} = ${formatLatexQuantity(aucInf, aucUnit)}\\;(${formatLatexNumber(pctExtrap)}\\%\\text{ extrap})`,
      resultValue: aucInf,
      resultFormatted: formatDisplayNumber(aucInf),
      resultUnit: aucUnit,
      intermediates: [
        makeNumericIntermediate('AUC_t→∞', aucExtrapDisplay, {
          symbolLatex: 'AUC_{t \\to \\infty}',
          unit: aucUnit,
        }),
        makeNumericIntermediate('%AUC_extrap', pctExtrap, {
          symbolLatex: '\\%AUC_{\\text{extrap}}',
          unit: '%',
        }),
        makeNumericIntermediate('AUMC_t→∞', aumcExtrapDisplay, {
          symbolLatex: 'AUMC_{t \\to \\infty}',
          unit: aumcUnit,
        }),
        makeNumericIntermediate('AUMC₀→∞', aumcInf, {
          symbolLatex: 'AUMC_{0 \\to \\infty}',
          unit: aumcUnit,
        }),
        makeNumericIntermediate('λz', lambdaZ, { symbolLatex: '\\lambda_z', unit: rUnit }),
        makeNumericIntermediate('Tlast', tLast, { symbolLatex: 'T_{\\text{last}}', unit: tUnit }),
      ],
      notes: [
        pctExtrap > 20
          ? `Extrapolated fraction (${pctExtrap.toFixed(1)}%) exceeds the 20% regulatory threshold.`
          : `Extrapolated fraction (${pctExtrap.toFixed(1)}%) is within the ≤ 20% regulatory guideline.`,
      ],
    });
  }

  return {
    id: 'nca-trapezoidal',
    stage: 'nca-trapezoidal',
    title: 'NCA — Trapezoidal Rule AUC & AUMC',
    subtitle:
      trapezoidalRule === 'linear-up-log-down'
        ? `Linear-Up / Log-Down (${segments.length} segments)`
        : `Linear Trapezoidal (${segments.length} segments)`,
    badges: [
      trapezoidalRule === 'linear-up-log-down' ? 'Linear-Up / Log-Down' : 'Linear Trapezoidal',
      `${segments.length} Segments`,
    ],
    steps,
  };
}

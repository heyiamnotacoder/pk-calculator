import {
  buildDoseDenominatorScale,
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  type DerivationStep,
  type DerivationTraceSection,
} from '../core/derivationTraceTypes';
import { type BuildMultiDoseNcaTraceInput } from './ncaMultiDoseTrace';
import { formatDisplayNumber } from '../core/numericFormat';
import { ADMINISTRATION_ROUTE_LABELS } from '../core/types';

export function buildMultiDoseDispositionSection(
  input: BuildMultiDoseNcaTraceInput,
): DerivationTraceSection {
  const {
    effectiveRoute,
    multiDose,
    displayUnits,
    rawDoseMg,
    effectiveDoseMg,
    bioavailability,
    apparentParameters,
    extravascularRoute,
    metrics,
  } = input;

  const cUnit = displayUnits.concentration.label;
  const tUnit = displayUnits.time.label;
  const clUnit = metrics.clSs.unit;
  const vUnit = metrics.vzSs.unit;
  const rUnit = metrics.lambdaZ.unit;
  const iv = multiDose.activeInterval;
  const steps: DerivationStep[] = [];

  const aucTau = metrics.aucTau.display;
  const cAvg = metrics.cAvg.display;
  const cMax = metrics.cMax.display;
  const cMin = metrics.cMin.display;
  const ptf = metrics.ptf.display;
  const swing = metrics.swing.display;
  const clSs = metrics.clSs.display;
  const vzSs = metrics.vzSs.display;
  const lambdaZ = metrics.lambdaZ.display;

  if (aucTau !== null && cAvg !== null) {
    steps.push({
      id: 'nca-cavg',
      title: 'Average Interval Concentration (Cavg)',
      symbolicLatex: 'C_{\\text{avg}} = \\frac{AUC_{0 \\to \\tau}}{\\tau}',
      substitutedLatex: `C_{\\text{avg}} = \\frac{${formatLatexNumber(aucTau)}}{${formatLatexNumber(iv.tauDisplay)}} = ${formatLatexQuantity(cAvg, cUnit)}`,
      resultValue: cAvg,
      resultFormatted: formatDisplayNumber(cAvg),
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('AUC₀→τ', aucTau, {
          symbolLatex: 'AUC_{0 \\to \\tau}',
          unit: metrics.aucTau.unit,
        }),
        makeNumericIntermediate('Dosing Interval (τ)', iv.tauDisplay, {
          symbolLatex: '\\tau',
          unit: tUnit,
        }),
      ],
      notes: ['Time-averaged plasma concentration across the active dosing interval [t₀, t₀ + τ].'],
    });
  }

  if (cMax !== null && cMin !== null && cAvg !== null && ptf !== null) {
    steps.push({
      id: 'nca-ptf',
      title: 'Peak-to-Trough Fluctuation (%PTF)',
      symbolicLatex: '\\%PTF = \\frac{C_{\\max} - C_{\\min}}{C_{\\text{avg}}} \\times 100\\%',
      substitutedLatex: `\\%PTF = \\frac{${formatLatexNumber(cMax)} - ${formatLatexNumber(cMin)}}{${formatLatexNumber(cAvg)}} \\times 100\\% = ${formatLatexNumber(ptf)}\\%`,
      resultValue: ptf,
      resultFormatted: formatDisplayNumber(ptf),
      resultUnit: '%',
      intermediates: [],
      notes: ['Regulatory bioequivalence peak-to-trough fluctuation normalized to Cavg.'],
    });
  }

  if (cMax !== null && cMin !== null && swing !== null) {
    steps.push({
      id: 'nca-swing',
      title: 'Peak-to-Trough Swing (%)',
      symbolicLatex: '\\text{Swing} = \\frac{C_{\\max} - C_{\\min}}{C_{\\min}} \\times 100\\%',
      substitutedLatex: `\\text{Swing} = \\frac{${formatLatexNumber(cMax)} - ${formatLatexNumber(cMin)}}{${formatLatexNumber(cMin)}} \\times 100\\% = ${formatLatexNumber(swing)}\\%`,
      resultValue: swing,
      resultFormatted: formatDisplayNumber(swing),
      resultUnit: '%',
      intermediates: [],
      notes: ['Relative peak excursion above Cmin within the active dosing interval.'],
    });
  }

  const clSymbol = apparentParameters ? 'CL_{ss}/F' : 'CL_{ss}';
  if (multiDose.steadyStateConfirmed && clSs !== null && aucTau !== null) {
    const { numeratorLatex, scaleTerm } = buildDoseDenominatorScale({
      displayUnits,
      rawDoseMg,
      effectiveDoseMg,
      bioavailability,
      applyBioavailabilityFactor: extravascularRoute && bioavailability !== null,
    });
    const symbolicCl =
      extravascularRoute && bioavailability !== null
        ? 'CL_{ss} = \\frac{F \\cdot D}{AUC_{0 \\to \\tau}}'
        : `${clSymbol} = \\frac{D}{AUC_{0 \\to \\tau}}`;
    const ssNote =
      multiDose.steadyStateStatus === 'declared-mode'
        ? 'Steady state declared by Steady-State Interval profile mode.'
        : multiDose.steadyStateStatus === 'elapsed-5-half-lives'
          ? `Steady state confirmed automatically: elapsed time since Dose 1 (${formatDisplayNumber(multiDose.elapsedTimeSinceFirstDoseDisplay)} ${tUnit} ≈ ${multiDose.elapsedHalfLives?.toFixed(1)} t½) meets the ≥ 5 t½ threshold.`
          : 'Steady state confirmed manually by user toggle.';

    steps.push({
      id: 'nca-clss',
      title: apparentParameters
        ? 'Apparent Steady-State Clearance (CLss/F)'
        : 'Steady-State Clearance (CLss)',
      symbolicLatex: symbolicCl,
      substitutedLatex: `${clSymbol} = \\frac{${numeratorLatex}}{${formatLatexNumber(aucTau)}${scaleTerm}} = ${formatLatexQuantity(clSs, clUnit)}`,
      resultValue: clSs,
      resultFormatted: formatDisplayNumber(clSs),
      resultUnit: clUnit,
      intermediates: [
        makeNumericIntermediate('Interval Dose (mg)', rawDoseMg, { symbolLatex: 'D', unit: 'mg' }),
        makeNumericIntermediate('AUC₀→τ', aucTau, {
          symbolLatex: 'AUC_{0 \\to \\tau}',
          unit: metrics.aucTau.unit,
        }),
      ],
      notes: [ssNote],
    });
  } else {
    steps.push({
      id: 'nca-clss',
      title: apparentParameters
        ? 'Apparent Steady-State Clearance (CLss/F — Guarded)'
        : 'Steady-State Clearance (CLss — Guarded)',
      symbolicLatex: `${clSymbol} = \\frac{D}{AUC_{0 \\to \\tau}} \\quad (\\text{valid only at confirmed steady state})`,
      substitutedLatex: `${clSymbol} = \\text{Withheld (steady state not confirmed)}`,
      resultValue: null,
      resultFormatted: null,
      resultUnit: clUnit,
      intermediates: [],
      notes: [
        iv.index === 0
          ? 'Dose 1 is not at steady state; D / AUC₀→τ is withheld to prevent mislabeling single-dose partial exposure as CLss.'
          : `Elapsed time since Dose 1 (${formatDisplayNumber(multiDose.elapsedTimeSinceFirstDoseDisplay)} ${tUnit}) has not reached 5 t½ and steady state has not been user-confirmed; CLss is withheld.`,
      ],
    });
  }

  if (multiDose.steadyStateConfirmed && vzSs !== null && clSs !== null && lambdaZ !== null) {
    const vzSymbol = apparentParameters ? 'V_{z,ss}/F' : 'V_{z,ss}';
    steps.push({
      id: 'nca-vzss',
      title: apparentParameters
        ? 'Apparent Steady-State Terminal Volume (Vz,ss/F)'
        : 'Steady-State Terminal Volume (Vz,ss)',
      symbolicLatex: `${vzSymbol} = \\frac{${clSymbol}}{\\lambda_z}`,
      substitutedLatex: `${vzSymbol} = \\frac{${formatLatexQuantity(clSs, clUnit)}}{${formatLatexQuantity(lambdaZ, rUnit)}} = ${formatLatexQuantity(vzSs, vUnit)}`,
      resultValue: vzSs,
      resultFormatted: formatDisplayNumber(vzSs),
      resultUnit: vUnit,
      intermediates: [],
      notes: ['Terminal-phase volume of distribution derived from confirmed CLss and interval λz.'],
    });
  }

  const acc = multiDose.accumulation;
  if (acc !== null) {
    const racAuc = acc.racAuc.display;
    const racCMax = acc.racCMax.display;
    const parts: string[] = [];
    if (racAuc !== null && aucTau !== null && acc.referenceAucTauDisplay !== null) {
      parts.push(
        `R_{\\text{ac},AUC} = \\frac{${formatLatexNumber(aucTau)}}{${formatLatexNumber(acc.referenceAucTauDisplay)}} = ${formatLatexNumber(racAuc)}`,
      );
    }
    if (racCMax !== null && cMax !== null && acc.referenceCMaxDisplay !== null) {
      parts.push(
        `R_{\\text{ac},C_{\\max}} = \\frac{${formatLatexNumber(cMax)}}{${formatLatexNumber(acc.referenceCMaxDisplay)}} = ${formatLatexNumber(racCMax)}`,
      );
    }
    steps.push({
      id: 'nca-accumulation-ratio',
      title: `Observed Accumulation Ratios (${iv.label} vs. D1)`,
      symbolicLatex:
        'R_{\\text{ac},AUC} = \\frac{AUC_{0 \\to \\tau,\\,k}}{AUC_{0 \\to \\tau,\\,1}}, \\quad R_{\\text{ac},C_{\\max}} = \\frac{C_{\\max,\\,k}}{C_{\\max,\\,1}}',
      substitutedLatex: parts.join(', \\quad '),
      resultValue: racAuc ?? racCMax,
      resultFormatted: formatDisplayNumber((racAuc ?? racCMax)!),
      resultUnit: '',
      intermediates: [
        ...(acc.referenceAucTauDisplay !== null
          ? [
              makeNumericIntermediate('Dose 1 AUC₀→τ', acc.referenceAucTauDisplay, {
                symbolLatex: 'AUC_{0 \\to \\tau,1}',
                unit: metrics.aucTau.unit,
              }),
            ]
          : []),
        ...(acc.referenceCMaxDisplay !== null
          ? [
              makeNumericIntermediate('Dose 1 Cmax', acc.referenceCMaxDisplay, {
                symbolLatex: 'C_{\\max,1}',
                unit: cUnit,
              }),
            ]
          : []),
      ],
      notes: [
        acc.doseMismatch
          ? `Observed unadjusted ratio comparing ${iv.label} against D1 (note: interval doses differ, e.g., loading dose vs. maintenance dose).`
          : `Observed accumulation comparing ${iv.label} directly against Dose 1 under identical dose amount.`,
      ],
    });
  }

  const routeLabel = effectiveRoute ? ADMINISTRATION_ROUTE_LABELS[effectiveRoute] : 'Inferred Route';
  return {
    id: 'nca-parameters',
    stage: 'nca-parameters',
    title: `Multi-Dose NCA (${iv.label}) — Fluctuation, CLss & Accumulation`,
    subtitle: multiDose.steadyStateConfirmed
      ? 'Steady-state confirmed exposure, fluctuation, and clearance'
      : 'Non-steady-state dosing interval (CLss guarded)',
    badges: [
      routeLabel,
      multiDose.steadyStateConfirmed ? 'Steady State Confirmed' : 'CLss Guarded',
    ],
    steps,
  };
}

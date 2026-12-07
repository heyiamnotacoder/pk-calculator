import {
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTraceSection,
} from './derivationTraceTypes';
import { type BuildNcaTraceInput } from './ncaDerivationTrace';
import { formatDisplayNumber } from './numericFormat';
import { ADMINISTRATION_ROUTE_LABELS } from './types';

export function buildDispositionSection(input: BuildNcaTraceInput): DerivationTraceSection {
  const {
    effectiveRoute,
    displayUnits,
    rawDoseMg,
    effectiveDoseMg,
    bioavailability,
    apparentParameters,
    extravascularRoute,
    infusionDurationHours,
    metrics,
  } = input;

  const tUnit = displayUnits.time.label;
  const clUnit = metrics.cl.unit;
  const vUnit = metrics.vz.unit;
  const rUnit = metrics.lambdaZ.unit;
  const aucInf = metrics.aucInf.display;
  const aumcInf = metrics.aumcInf.display;
  const mrt = metrics.mrt.display;
  const lambdaZ = metrics.lambdaZ.display;
  const cl = metrics.cl.display;
  const vz = metrics.vz.display;
  const vss = metrics.vss.display;

  const steps: DerivationStep[] = [];
  const tInfDisplay =
    infusionDurationHours !== null ? displayUnits.time.fromBase(infusionDurationHours) : null;

  if (mrt !== null && aucInf !== null && aumcInf !== null) {
    const rawRatio = aumcInf / aucInf;
    const symbolic =
      tInfDisplay !== null
        ? 'MRT_{\\text{IV}} = \\frac{AUMC_{0 \\to \\infty}}{AUC_{0 \\to \\infty}} - \\frac{T_{\\text{inf}}}{2}'
        : 'MRT = \\frac{AUMC_{0 \\to \\infty}}{AUC_{0 \\to \\infty}}';
    const substituted =
      tInfDisplay !== null
        ? `MRT_{\\text{IV}} = \\frac{${formatLatexNumber(aumcInf)}}{${formatLatexNumber(aucInf)}} - \\frac{${formatLatexNumber(tInfDisplay)}}{2} = ${formatLatexNumber(rawRatio)} - ${formatLatexNumber(tInfDisplay / 2)} = ${formatLatexQuantity(mrt, tUnit)}`
        : `MRT = \\frac{${formatLatexNumber(aumcInf)}}{${formatLatexNumber(aucInf)}} = ${formatLatexQuantity(mrt, tUnit)}`;

    const mrtIntermediates: DerivationIntermediateValue[] = [
      makeNumericIntermediate('Unadjusted AUMC/AUC', rawRatio, { unit: tUnit }),
    ];
    if (tInfDisplay !== null) {
      mrtIntermediates.push(
        makeNumericIntermediate('Infusion Duration', tInfDisplay, {
          symbolLatex: 'T_{\\text{inf}}',
          unit: tUnit,
        }),
      );
    }

    steps.push({
      id: 'nca-mrt',
      title:
        tInfDisplay !== null
          ? 'Mean Residence Time with IV Infusion Adjustment (MRT_IV)'
          : 'Mean Residence Time (MRT)',
      symbolicLatex: symbolic,
      substitutedLatex: substituted,
      resultValue: mrt,
      resultFormatted: formatDisplayNumber(mrt),
      resultUnit: tUnit,
      intermediates: mrtIntermediates,
      notes: [
        tInfDisplay !== null
          ? `Subtracts T_inf / 2 (${formatDisplayNumber(tInfDisplay / 2)} ${tUnit}) to correct zero-order infusion mean input time.`
          : extravascularRoute
            ? 'For extravascular dosing, MRT = MRT_IV + MAT (Mean Absorption Time); Vss requires MRT_IV and is therefore omitted.'
            : 'Bolus mean residence time computed as the ratio of first-moment area to total AUC.',
      ],
    });
  }

  if (cl !== null && aucInf !== null) {
    const concToMgPerL = 1 / displayUnits.concentration.fromBase(1);
    const hasConcScale = Math.abs(concToMgPerL - 1) > 1e-12;
    const clSymbol = apparentParameters ? 'CL/F' : 'CL';
    const symbolicCl =
      extravascularRoute && bioavailability !== null
        ? 'CL = \\frac{F \\cdot D}{AUC_{0 \\to \\infty}}'
        : `${clSymbol} = \\frac{D}{AUC_{0 \\to \\infty}}`;

    const numeratorLatex =
      extravascularRoute && bioavailability !== null
        ? `${formatLatexNumber(bioavailability)} \\times ${formatLatexNumber(rawDoseMg)}\\,\\text{mg}`
        : `${formatLatexNumber(effectiveDoseMg)}\\,\\text{mg}`;
    const denomLatex = hasConcScale
      ? `${formatLatexNumber(aucInf)} \\times ${formatLatexNumber(concToMgPerL)}`
      : formatLatexNumber(aucInf);

    const clIntermediates: DerivationIntermediateValue[] = [
      makeNumericIntermediate('Total Administered Dose (mg)', rawDoseMg, {
        symbolLatex: 'D',
        unit: 'mg',
      }),
      makeNumericIntermediate('AUC₀→∞', aucInf, {
        symbolLatex: 'AUC_{0 \\to \\infty}',
        unit: metrics.aucInf.unit,
      }),
    ];
    if (extravascularRoute && bioavailability !== null) {
      clIntermediates.push(
        makeNumericIntermediate('Bioavailability', bioavailability, { symbolLatex: 'F' }),
        makeNumericIntermediate('Systemically Absorbed Dose (F·D)', effectiveDoseMg, {
          symbolLatex: 'F \\cdot D',
          unit: 'mg',
        }),
      );
    }

    steps.push({
      id: 'nca-clearance',
      title: apparentParameters ? 'Apparent Clearance (CL/F)' : 'Total Systemic Clearance (CL)',
      symbolicLatex: symbolicCl,
      substitutedLatex: `${clSymbol} = \\frac{${numeratorLatex}}{${denomLatex}} = ${formatLatexQuantity(cl, clUnit)}`,
      resultValue: cl,
      resultFormatted: formatDisplayNumber(cl),
      resultUnit: clUnit,
      intermediates: clIntermediates,
      notes: [
        apparentParameters
          ? 'Bioavailability F is unknown for this Extravascular profile; clearance is reported explicitly as Apparent Parameter CL/F.'
          : extravascularRoute && bioavailability !== null
            ? `Converted from Apparent CL/F using user-supplied bioavailability F = ${formatDisplayNumber(bioavailability)}.`
            : 'Systemic clearance calculated directly from administered IV dose and total AUC₀→∞.',
      ],
    });
  }

  if (vz !== null && cl !== null && lambdaZ !== null) {
    const vzSymbol = apparentParameters ? 'V_z/F' : 'V_z';
    const clSymbol = apparentParameters ? 'CL/F' : 'CL';
    steps.push({
      id: 'nca-vz',
      title: apparentParameters
        ? 'Apparent Terminal Volume of Distribution (Vz/F)'
        : 'Terminal Volume of Distribution (Vz)',
      symbolicLatex: `${vzSymbol} = \\frac{${clSymbol}}{\\lambda_z}`,
      substitutedLatex: `${vzSymbol} = \\frac{${formatLatexQuantity(cl, clUnit)}}{${formatLatexQuantity(lambdaZ, rUnit)}} = ${formatLatexQuantity(vz, vUnit)}`,
      resultValue: vz,
      resultFormatted: formatDisplayNumber(vz),
      resultUnit: vUnit,
      intermediates: [
        makeNumericIntermediate(clSymbol, cl, { unit: clUnit }),
        makeNumericIntermediate('λz', lambdaZ, { symbolLatex: '\\lambda_z', unit: rUnit }),
      ],
      notes: ['Terminal-phase volume of distribution anchored on the active λz estimate.'],
    });
  }

  if (vss !== null && cl !== null && mrt !== null) {
    steps.push({
      id: 'nca-vss',
      title: 'Steady-State Volume of Distribution (Vss)',
      symbolicLatex: 'V_{ss} = CL \\cdot MRT_{\\text{IV}}',
      substitutedLatex: `V_{ss} = ${formatLatexQuantity(cl, clUnit)} \\times ${formatLatexQuantity(mrt, tUnit)} = ${formatLatexQuantity(vss, vUnit)}`,
      resultValue: vss,
      resultFormatted: formatDisplayNumber(vss),
      resultUnit: vUnit,
      intermediates: [
        makeNumericIntermediate('CL', cl, { symbolLatex: 'CL', unit: clUnit }),
        makeNumericIntermediate('MRT', mrt, { symbolLatex: 'MRT', unit: tUnit }),
      ],
      notes: [
        tInfDisplay !== null
          ? 'Uses T_inf / 2–adjusted MRT_IV so infusion duration does not inflate Vss.'
          : 'Model-independent steady-state volume of distribution.',
      ],
    });
  } else if (extravascularRoute) {
    steps.push({
      id: 'nca-vss',
      title: 'Steady-State Volume of Distribution (Vss)',
      symbolicLatex:
        'V_{ss} = CL \\cdot MRT_{\\text{IV}} \\quad (\\text{undefined when } MAT \\text{ is unknown})',
      substitutedLatex: 'V_{ss} = \\text{N/A (Extravascular NCA)}',
      resultValue: null,
      resultFormatted: null,
      resultUnit: vUnit,
      intermediates: [],
      notes: [
        'WinNonlin regulatory convention: extravascular MRT includes Mean Absorption Time (MAT), so model-independent Vss cannot be separated without an IV reference.',
      ],
    });
  }

  const routeLabel = effectiveRoute ? ADMINISTRATION_ROUTE_LABELS[effectiveRoute] : 'Inferred Route';
  const badges: string[] = [routeLabel];
  if (tInfDisplay !== null) {
    badges.push(`T_inf = ${formatDisplayNumber(tInfDisplay)} ${tUnit}`);
  }
  if (extravascularRoute) {
    badges.push(
      bioavailability !== null
        ? `F = ${formatDisplayNumber(bioavailability)}`
        : 'Apparent (F unknown)',
    );
  }

  return {
    id: 'nca-parameters',
    stage: 'nca-parameters',
    title: 'NCA — Disposition Parameters (MRT, CL, Vz, Vss)',
    subtitle: apparentParameters
      ? 'Apparent extravascular parameters (F unknown)'
      : tInfDisplay !== null
        ? 'IV Infusion MRT & Vss with T_inf / 2 correction'
        : 'Model-independent clearance & distribution volumes',
    badges,
    steps,
  };
}

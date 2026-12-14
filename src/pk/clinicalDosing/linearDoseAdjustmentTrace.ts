import {
  type DoseAdjustmentSolution,
  type ResolvedLinearPkParameters,
} from './clinicalDosingTypes';
import { getTerminalApproximationPk } from './terminalApproximation';
import {
  EMPTY_DERIVATION_TRACE,
  formatLatexNumber,
  formatLatexQuantity,
  getDosingUnitScaleLatex,
  makeNumericIntermediate,
  type DerivationStep,
  type DerivationTrace,
} from '../core/derivationTraceTypes';
import { formatDisplayNumber } from '../core/numericFormat';

export function buildDoseAdjustmentDerivationTrace(
  params: ResolvedLinearPkParameters | null,
  solution: Omit<DoseAdjustmentSolution, 'derivationTrace'>,
): DerivationTrace {
  if (
    solution.status !== 'ok' ||
    !solution.currentDoseOrRate ||
    !solution.newDoseOrRate ||
    !solution.observedCss ||
    !solution.targetCss
  ) {
    return EMPTY_DERIVATION_TRACE;
  }

  const cObs = solution.observedCss.display;
  const cTgt = solution.targetCss.display;
  const curVal = solution.currentDoseOrRate.display;
  const newVal = solution.newDoseOrRate.display;
  const unit = solution.newDoseOrRate.unit;
  const pctChange = solution.percentChange ?? 0;
  const isContinuous = solution.regimenStyle === 'continuous-infusion';
  const sameInterval =
    !isContinuous &&
    solution.currentInterval &&
    solution.targetInterval &&
    Math.abs(solution.targetInterval.base - solution.currentInterval.base) <= 1e-9;

  const propSymbolic = isContinuous
    ? 'R_{\\text{new}} = R_{\\text{cur}} \\cdot \\frac{C_{\\text{target}}}{C_{\\text{obs}}}, \\quad \\Delta R = R_{\\text{new}} - R_{\\text{cur}}'
    : sameInterval
      ? 'D_{\\text{new}} = D_{\\text{cur}} \\cdot \\frac{C_{\\text{target}}}{C_{\\text{obs}}}, \\quad \\Delta D = D_{\\text{new}} - D_{\\text{cur}}'
      : 'D_{\\text{new}} = D_{\\text{cur}} \\cdot \\frac{C_{\\text{target}}}{C_{\\text{obs}}} \\cdot \\frac{\\tau_2}{\\tau_1}';

  const propSubstituted = isContinuous
    ? `R_{\\text{new}} = ${formatLatexNumber(curVal)} \\times \\frac{${formatLatexNumber(cTgt)}}{${formatLatexNumber(cObs)}} = ${formatLatexQuantity(newVal, unit)}`
    : sameInterval
      ? `D_{\\text{new}} = ${formatLatexNumber(curVal)} \\times \\frac{${formatLatexNumber(cTgt)}}{${formatLatexNumber(cObs)}} = ${formatLatexQuantity(newVal, unit)}`
      : `D_{\\text{new}} = ${formatLatexNumber(curVal)} \\times \\frac{${formatLatexNumber(cTgt)}}{${formatLatexNumber(cObs)}} \\times \\frac{${formatLatexNumber(solution.targetInterval!.display)}}{${formatLatexNumber(solution.currentInterval!.display)}} = ${formatLatexQuantity(newVal, unit)}`;

  const steps: DerivationStep[] = [
    {
      id: 'dosing-adj-proportional',
      title: 'Linear Steady-State Proportionality & Exact Signed Delta',
      symbolicLatex: propSymbolic,
      substitutedLatex: `${propSubstituted} \\quad (${pctChange >= 0 ? '+' : ''}${formatLatexNumber(pctChange)}\\%)`,
      resultValue: newVal,
      resultFormatted: formatDisplayNumber(newVal),
      resultUnit: unit,
      intermediates: [
        ...(solution.signedDelta
          ? [
              makeNumericIntermediate('Signed Delta', solution.signedDelta.display, {
                symbolLatex: '\\Delta',
                unit: solution.signedDelta.unit,
              }),
            ]
          : []),
        ...(solution.impliedClearance
          ? [
              makeNumericIntermediate(
                params?.apparentParameters
                  ? 'Implied Apparent Clearance (CL/F)'
                  : 'Implied Patient Clearance',
                solution.impliedClearance.display,
                {
                  symbolLatex: params?.apparentParameters ? '(CL/F)_{\\text{imp}}' : 'CL_{\\text{imp}}',
                  unit: solution.impliedClearance.unit,
                },
              ),
            ]
          : []),
      ],
      notes: [
        'Assumes true steady state (≥ 4–5 half-lives on current regimen) and constant linear clearance.',
      ],
    },
  ];

  if (params && solution.impliedClearance) {
    const du = params.displayUnits;
    const { vdBase } = getTerminalApproximationPk(params);
    const vdDisp = du.volume.fromBase(vdBase);
    const impliedClDisp = solution.impliedClearance.display;
    const impliedKeDisp = du.rateConstant.fromBase(solution.impliedClearance.base / vdBase);
    const f = isContinuous ? 1 : params.bioavailability;
    const showF = !isContinuous && !params.apparentParameters && f < 1;
    const vdSym = params.apparentParameters ? '(V_d/F)' : 'V_d';
    const unitScale = getDosingUnitScaleLatex(du);

    if (solution.catchUpLoadingBoost) {
      steps.push({
        id: 'dosing-adj-transition',
        title: 'Catch-Up Loading Boost (ΔLD)',
        symbolicLatex: showF
          ? '\\Delta LD = \\frac{V_d (C_{\\text{target}} - C_{\\text{obs}})}{F}'
          : `\\Delta LD = ${vdSym} (C_{\\text{target}} - C_{\\text{obs}})`,
        substitutedLatex: showF
          ? `\\Delta LD = \\frac{${formatLatexNumber(vdDisp)} \\cdot (${formatLatexNumber(cTgt)} - ${formatLatexNumber(cObs)})${unitScale}}{${formatLatexNumber(f)}} = ${formatLatexQuantity(solution.catchUpLoadingBoost.display, solution.catchUpLoadingBoost.unit)}`
          : `\\Delta LD = ${formatLatexNumber(vdDisp)} \\cdot (${formatLatexNumber(cTgt)} - ${formatLatexNumber(cObs)})${unitScale} = ${formatLatexQuantity(solution.catchUpLoadingBoost.display, solution.catchUpLoadingBoost.unit)}`,
        resultValue: solution.catchUpLoadingBoost.display,
        resultFormatted: formatDisplayNumber(solution.catchUpLoadingBoost.display),
        resultUnit: solution.catchUpLoadingBoost.unit,
        intermediates: [
          makeNumericIntermediate('Implied ke (CL_imp / Vd)', impliedKeDisp, {
            symbolLatex: 'k_{e,\\text{imp}}',
            unit: du.rateConstant.label,
          }),
          makeNumericIntermediate('Implied CL', impliedClDisp, {
            symbolLatex: 'CL_{\\text{imp}}',
            unit: solution.impliedClearance.unit,
          }),
        ],
        notes: ['Optional incremental bolus boost to step immediately from C_obs up to C_target.'],
      });
    } else if (solution.washoutHoldTime) {
      steps.push({
        id: 'dosing-adj-transition',
        title: 'Estimated Washout / Hold Time (t_hold)',
        symbolicLatex:
          'k_{e,\\text{imp}} = \\frac{CL_{\\text{imp}}}{V_d}, \\quad t_{\\text{hold}} = \\frac{\\ln(C_{\\text{obs}} / C_{\\text{target}})}{k_{e,\\text{imp}}}',
        substitutedLatex: `t_{\\text{hold}} = \\frac{\\ln(${formatLatexNumber(cObs)} / ${formatLatexNumber(cTgt)})}{${formatLatexNumber(impliedKeDisp)}} = ${formatLatexQuantity(solution.washoutHoldTime.display, solution.washoutHoldTime.unit)}`,
        resultValue: solution.washoutHoldTime.display,
        resultFormatted: formatDisplayNumber(solution.washoutHoldTime.display),
        resultUnit: solution.washoutHoldTime.unit,
        intermediates: [
          makeNumericIntermediate('Implied ke', impliedKeDisp, {
            symbolLatex: 'k_{e,\\text{imp}}',
            unit: du.rateConstant.label,
          }),
        ],
        notes: [
          'Estimated time to hold dosing while plasma concentration decays from C_obs down to C_target.',
        ],
      });
    }
  }

  return {
    sections: [
      {
        id: 'dosing-dose-adjustment',
        stage: 'linear-dosing',
        title: 'Linear Dose Adjustment Derivation',
        subtitle: 'Proportional steady-state scaling, implied CL & transition timing',
        badges: [isContinuous ? 'Continuous IV' : 'Intermittent', 'Linear Proportionality'],
        steps,
      },
    ],
  };
}

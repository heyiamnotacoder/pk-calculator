import {
  type ResolvedLinearPkParameters,
  type TargetCssSolution,
  type TargetPeakTroughSolution,
} from './clinicalDosingTypes';
import { getTerminalApproximationPk } from './terminalApproximation';
import {
  EMPTY_DERIVATION_TRACE,
  formatLatexNumber,
  formatLatexQuantity,
  getDosingUnitScaleLatex,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
} from '../core/derivationTraceTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import { ADMINISTRATION_ROUTE_LABELS } from '../core/types';

export { buildDoseAdjustmentDerivationTrace } from './linearDoseAdjustmentTrace';

function buildActiveLinearPkStep(params: ResolvedLinearPkParameters): DerivationStep {
  const du = params.displayUnits;
  const pk = getTerminalApproximationPk(params);
  const clDisp = du.clearance.fromBase(pk.clBase);
  const vdDisp = du.volume.fromBase(pk.vdBase);
  const keDisp = du.rateConstant.fromBase(pk.keBase);
  const tHalfDisp = du.halfLife.fromBase(pk.tHalfBase);
  const clSym = params.apparentParameters ? 'CL/F' : 'CL';
  const vdSym = params.apparentParameters ? 'V_d/F' : 'V_d';

  const intermediates: DerivationIntermediateValue[] = [
    makeNumericIntermediate(clSym, clDisp, { symbolLatex: clSym, unit: du.clearance.label }),
    makeNumericIntermediate(vdSym, vdDisp, { symbolLatex: vdSym, unit: du.volume.label }),
    makeNumericIntermediate('ke', keDisp, { symbolLatex: 'k_e', unit: du.rateConstant.label }),
    makeNumericIntermediate('t½', tHalfDisp, { symbolLatex: 't_{1/2}', unit: du.halfLife.label }),
  ];
  if (params.route === 'extravascular' && !params.apparentParameters) {
    intermediates.push(
      makeNumericIntermediate('Bioavailability (F)', params.bioavailability, { symbolLatex: 'F' }),
    );
  }
  if (params.infusionDurationBase !== null) {
    intermediates.push(
      makeNumericIntermediate('Infusion Duration', du.time.fromBase(params.infusionDurationBase), {
        symbolLatex: 'T_{\\text{inf}}',
        unit: du.time.label,
      }),
    );
  }

  return {
    id: 'dosing-linear-pk-summary',
    title: 'Active Linear PK Parameters',
    symbolicLatex: `k_e = \\frac{${clSym}}{${vdSym}}, \\quad t_{1/2} = \\frac{\\ln 2}{k_e}`,
    substitutedLatex: `k_e = \\frac{${formatLatexNumber(clDisp)}}{${formatLatexNumber(vdDisp)}} = ${formatLatexQuantity(keDisp, du.rateConstant.label)}, \\quad t_{1/2} = \\frac{0.69315}{${formatLatexNumber(keDisp)}} = ${formatLatexQuantity(tHalfDisp, du.halfLife.label)}`,
    resultValue: keDisp,
    resultFormatted: formatDisplayNumber(keDisp),
    resultUnit: du.rateConstant.label,
    intermediates,
    notes: [`Source: ${params.sourceLabel} (${ADMINISTRATION_ROUTE_LABELS[params.route]}).`],
  };
}

export function buildTargetCssDerivationTrace(
  params: ResolvedLinearPkParameters,
  solution: Omit<TargetCssSolution, 'derivationTrace'>,
): DerivationTrace {
  if (solution.status !== 'ok' || !solution.targetCss) {
    return EMPTY_DERIVATION_TRACE;
  }
  const du = params.displayUnits;
  const pk = getTerminalApproximationPk(params);
  const clDisp = du.clearance.fromBase(pk.clBase);
  const vdDisp = du.volume.fromBase(pk.vdBase);
  const keDisp = du.rateConstant.fromBase(pk.keBase);
  const tHalfDisp = du.halfLife.fromBase(pk.tHalfBase);
  const cssDisp = solution.targetCss.display;
  const unitScale = getDosingUnitScaleLatex(du);
  const steps: DerivationStep[] = [buildActiveLinearPkStep(params)];

  if (solution.regimenStyle === 'continuous-infusion' && solution.infusionRate) {
    steps.push({
      id: 'dosing-css-infusion-rate',
      title: 'Continuous IV Infusion Rate (R₀)',
      symbolicLatex: 'R_0 = CL \\cdot C_{ss}',
      substitutedLatex: `R_0 = ${formatLatexNumber(clDisp)} \\times ${formatLatexNumber(cssDisp)}${unitScale} = ${formatLatexQuantity(solution.infusionRate.display, solution.infusionRate.unit)}`,
      resultValue: solution.infusionRate.display,
      resultFormatted: formatDisplayNumber(solution.infusionRate.display),
      resultUnit: solution.infusionRate.unit,
      intermediates: solution.dailyDose
        ? [
            makeNumericIntermediate('Daily Equivalent', solution.dailyDose.display, {
              unit: solution.dailyDose.unit,
            }),
          ]
        : [],
      notes: ['Constant-rate IV infusion balances zero-order input against first-order elimination.'],
    });

    if (solution.loadingDose) {
      steps.push({
        id: 'dosing-css-loading',
        title: 'Optional IV Bolus Loading Dose (LD)',
        symbolicLatex: 'LD = V_d \\cdot C_{ss}',
        substitutedLatex: `LD = ${formatLatexNumber(vdDisp)} \\times ${formatLatexNumber(cssDisp)}${unitScale} = ${formatLatexQuantity(solution.loadingDose.display, solution.loadingDose.unit)}`,
        resultValue: solution.loadingDose.display,
        resultFormatted: formatDisplayNumber(solution.loadingDose.display),
        resultUnit: solution.loadingDose.unit,
        intermediates: [],
        notes: [
          solution.includeLoadingDose
            ? 'Loading dose included at t = 0 on the Regimen Preview Plot.'
            : 'Optional bolus loading dose to reach target Css immediately without waiting 4–5 half-lives.',
        ],
      });
    }
  } else if (solution.maintenanceDose && solution.interval) {
    const tauDisp = solution.interval.display;
    const f = params.bioavailability;
    const showF = params.route === 'extravascular' && !params.apparentParameters;
    const clSym = params.apparentParameters ? '(CL/F)' : 'CL';

    steps.push({
      id: 'dosing-css-maintenance',
      title: 'Intermittent Maintenance Dose (MD)',
      symbolicLatex: showF
        ? 'MD = \\frac{CL \\cdot C_{ss,\\text{avg}} \\cdot \\tau}{F}'
        : `MD = ${clSym} \\cdot C_{ss,\\text{avg}} \\cdot \\tau`,
      substitutedLatex: showF
        ? `MD = \\frac{${formatLatexNumber(clDisp)} \\times ${formatLatexNumber(cssDisp)} \\times ${formatLatexNumber(tauDisp)}${unitScale}}{${formatLatexNumber(f)}} = ${formatLatexQuantity(solution.maintenanceDose.display, solution.maintenanceDose.unit)}`
        : `MD = ${formatLatexNumber(clDisp)} \\times ${formatLatexNumber(cssDisp)} \\times ${formatLatexNumber(tauDisp)}${unitScale} = ${formatLatexQuantity(solution.maintenanceDose.display, solution.maintenanceDose.unit)}`,
      resultValue: solution.maintenanceDose.display,
      resultFormatted: formatDisplayNumber(solution.maintenanceDose.display),
      resultUnit: solution.maintenanceDose.unit,
      intermediates: solution.dailyDose
        ? [
            makeNumericIntermediate('Daily Total Dose', solution.dailyDose.display, {
              unit: solution.dailyDose.unit,
            }),
          ]
        : [],
      notes: [
        showF
          ? `Adjusted for oral bioavailability F = ${formatDisplayNumber(f)}.`
          : params.apparentParameters
            ? 'Computed directly from Apparent Clearance CL/F for the same extravascular formulation.'
            : 'Intermittent maintenance dose maintaining target average steady-state concentration.',
      ],
    });

    if (solution.loadingDose && solution.accumulationFactor !== null) {
      const rAcc = solution.accumulationFactor;
      steps.push({
        id: 'dosing-css-loading',
        title: 'Accumulation Factor (R_acc) & Optional Loading Dose (LD)',
        symbolicLatex:
          'R_{\\text{acc}} = \\frac{1}{1 - e^{-k_e \\tau}}, \\quad LD = MD \\cdot R_{\\text{acc}}',
        substitutedLatex: `R_{\\text{acc}} = \\frac{1}{1 - e^{-${formatLatexNumber(keDisp)} \\cdot ${formatLatexNumber(tauDisp)}}} = ${formatLatexNumber(rAcc)}, \\quad LD = ${formatLatexNumber(solution.maintenanceDose.display)} \\times ${formatLatexNumber(rAcc)} = ${formatLatexQuantity(solution.loadingDose.display, solution.loadingDose.unit)}`,
        resultValue: solution.loadingDose.display,
        resultFormatted: formatDisplayNumber(solution.loadingDose.display),
        resultUnit: solution.loadingDose.unit,
        intermediates: [
          makeNumericIntermediate('Accumulation Factor (R_acc)', rAcc, {
            symbolLatex: 'R_{\\text{acc}}',
          }),
          ...(solution.predictedSteadyStatePeak && solution.predictedSteadyStateTrough
            ? [
                makeNumericIntermediate('Predicted SS Peak', solution.predictedSteadyStatePeak.display, {
                  symbolLatex: 'C_{ss,\\max}',
                  unit: solution.predictedSteadyStatePeak.unit,
                }),
                makeNumericIntermediate(
                  'Predicted SS Trough',
                  solution.predictedSteadyStateTrough.display,
                  {
                    symbolLatex: 'C_{ss,\\min}',
                    unit: solution.predictedSteadyStateTrough.unit,
                  },
                ),
              ]
            : []),
        ],
        notes: [
          `Time to steady state (4–5 t½): ${formatDisplayNumber(4 * tHalfDisp)}–${formatDisplayNumber(5 * tHalfDisp)} ${du.time.label}.`,
        ],
      });
    }
  }

  return {
    sections: [
      {
        id: 'dosing-target-css',
        stage: 'linear-dosing',
        title: 'Linear Target Css,avg Derivation',
        subtitle:
          solution.regimenStyle === 'continuous-infusion'
            ? 'Continuous IV infusion rate & loading dose'
            : 'Intermittent maintenance dose, accumulation & loading dose',
        badges: [
          solution.regimenStyle === 'continuous-infusion' ? 'Continuous IV' : 'Intermittent',
          ADMINISTRATION_ROUTE_LABELS[params.route],
        ],
        steps,
      },
    ],
  };
}

export function buildPeakTroughDerivationTrace(
  params: ResolvedLinearPkParameters,
  solution: Omit<TargetPeakTroughSolution, 'derivationTrace'>,
): DerivationTrace {
  if (!solution.targetPeak || !solution.targetTrough || !solution.tauMax) {
    return EMPTY_DERIVATION_TRACE;
  }
  const du = params.displayUnits;
  const pk = getTerminalApproximationPk(params);
  const keDisp = du.rateConstant.fromBase(pk.keBase);
  const clDisp = du.clearance.fromBase(pk.clBase);
  const vdDisp = du.volume.fromBase(pk.vdBase);
  const peakDisp = solution.targetPeak.display;
  const troughDisp = solution.targetTrough.display;
  const tInfDisp = solution.infusionDuration?.display ?? 0;
  const hasInfusion = tInfDisp > 0;
  const unitScale = getDosingUnitScaleLatex(du);

  const steps: DerivationStep[] = [
    buildActiveLinearPkStep(params),
    {
      id: 'dosing-pt-tau-max',
      title: hasInfusion
        ? 'Maximum Feasible Interval (Sawchuk–Zaske τ_max)'
        : 'Maximum Feasible Interval (τ_max)',
      symbolicLatex: hasInfusion
        ? '\\tau_{\\max} = \\frac{\\ln(C_{\\text{peak}} / C_{\\text{trough}})}{k_e} + T_{\\text{inf}}'
        : '\\tau_{\\max} = \\frac{\\ln(C_{\\text{peak}} / C_{\\text{trough}})}{k_e}',
      substitutedLatex: hasInfusion
        ? `\\tau_{\\max} = \\frac{\\ln(${formatLatexNumber(peakDisp)} / ${formatLatexNumber(troughDisp)})}{${formatLatexNumber(keDisp)}} + ${formatLatexNumber(tInfDisp)} = ${formatLatexQuantity(solution.tauMax.display, solution.tauMax.unit)}`
        : `\\tau_{\\max} = \\frac{\\ln(${formatLatexNumber(peakDisp)} / ${formatLatexNumber(troughDisp)})}{${formatLatexNumber(keDisp)}} = ${formatLatexQuantity(solution.tauMax.display, solution.tauMax.unit)}`,
      resultValue: solution.tauMax.display,
      resultFormatted: formatDisplayNumber(solution.tauMax.display),
      resultUnit: solution.tauMax.unit,
      intermediates: [
        ...(solution.suggestedInterval
          ? [
              makeNumericIntermediate(
                'Practical Suggested Interval',
                solution.suggestedInterval.display,
                {
                  symbolLatex: '\\tau_{\\text{prac}}',
                  unit: solution.suggestedInterval.unit,
                },
              ),
            ]
          : []),
        ...(solution.selectedInterval
          ? [
              makeNumericIntermediate('Selected Interval (τ)', solution.selectedInterval.display, {
                symbolLatex: '\\tau',
                unit: solution.selectedInterval.unit,
              }),
            ]
          : []),
      ],
      notes: [
        solution.status === 'infeasible'
          ? 'Selected interval τ exceeds τ_max (or is shorter than practical limits); no single intermittent dose can satisfy both peak and trough bounds simultaneously.'
          : 'Any dosing interval τ ≤ τ_max admits a feasible maintenance dose keeping steady-state concentrations within [C_trough, C_peak].',
      ],
    },
  ];

  if (
    solution.status === 'ok' &&
    solution.selectedInterval &&
    solution.maintenanceDose &&
    solution.loadingDose
  ) {
    const tauDisp = solution.selectedInterval.display;
    const f = params.bioavailability;
    const showF = params.route === 'extravascular' && !params.apparentParameters;
    const vdSym = params.apparentParameters ? '(V_d/F)' : 'V_d';

    steps.push({
      id: 'dosing-pt-maintenance',
      title: hasInfusion
        ? 'Peak-Anchored Maintenance Dose (Sawchuk–Zaske IV Infusion)'
        : 'Peak-Anchored Maintenance Dose (MD)',
      symbolicLatex: hasInfusion
        ? 'MD = \\frac{CL \\cdot T_{\\text{inf}} \\cdot C_{\\text{peak}} \\cdot (1 - e^{-k_e \\tau})}{1 - e^{-k_e T_{\\text{inf}}}}'
        : showF
          ? 'MD = \\frac{V_d \\cdot C_{\\text{peak}} \\cdot (1 - e^{-k_e \\tau})}{F}'
          : `MD = ${vdSym} \\cdot C_{\\text{peak}} \\cdot (1 - e^{-k_e \\tau})`,
      substitutedLatex: hasInfusion
        ? `MD = \\frac{${formatLatexNumber(clDisp)} \\cdot ${formatLatexNumber(tInfDisp)} \\cdot ${formatLatexNumber(peakDisp)} \\cdot (1 - e^{-${formatLatexNumber(keDisp)} \\cdot ${formatLatexNumber(tauDisp)}})${unitScale}}{1 - e^{-${formatLatexNumber(keDisp)} \\cdot ${formatLatexNumber(tInfDisp)}}} = ${formatLatexQuantity(solution.maintenanceDose.display, solution.maintenanceDose.unit)}`
        : showF
          ? `MD = \\frac{${formatLatexNumber(vdDisp)} \\cdot ${formatLatexNumber(peakDisp)} \\cdot (1 - e^{-${formatLatexNumber(keDisp)} \\cdot ${formatLatexNumber(tauDisp)}})${unitScale}}{${formatLatexNumber(f)}} = ${formatLatexQuantity(solution.maintenanceDose.display, solution.maintenanceDose.unit)}`
          : `MD = ${formatLatexNumber(vdDisp)} \\cdot ${formatLatexNumber(peakDisp)} \\cdot (1 - e^{-${formatLatexNumber(keDisp)} \\cdot ${formatLatexNumber(tauDisp)}})${unitScale} = ${formatLatexQuantity(solution.maintenanceDose.display, solution.maintenanceDose.unit)}`,
      resultValue: solution.maintenanceDose.display,
      resultFormatted: formatDisplayNumber(solution.maintenanceDose.display),
      resultUnit: solution.maintenanceDose.unit,
      intermediates: [
        ...(solution.maintenanceDoseMin && solution.maintenanceDoseMax
          ? [
              makeNumericIntermediate(
                'Minimum Feasible MD (Trough Bound)',
                solution.maintenanceDoseMin.display,
                {
                  symbolLatex: 'MD_{\\min}',
                  unit: solution.maintenanceDoseMin.unit,
                },
              ),
              makeNumericIntermediate(
                'Maximum Feasible MD (Peak Bound)',
                solution.maintenanceDoseMax.display,
                {
                  symbolLatex: 'MD_{\\max}',
                  unit: solution.maintenanceDoseMax.unit,
                },
              ),
            ]
          : []),
      ],
      notes: ['Peak-anchored maintenance dose guarantees C_ss,peak ≤ C_peak and C_ss,trough ≥ C_trough.'],
    });

    steps.push({
      id: 'dosing-pt-loading',
      title: 'Loading Dose (LD) & Predicted Steady-State Window',
      symbolicLatex: 'LD = \\frac{MD}{1 - e^{-k_e \\tau}}',
      substitutedLatex: `LD = \\frac{${formatLatexNumber(solution.maintenanceDose.display)}}{1 - e^{-${formatLatexNumber(keDisp)} \\cdot ${formatLatexNumber(tauDisp)}}} = ${formatLatexQuantity(solution.loadingDose.display, solution.loadingDose.unit)}`,
      resultValue: solution.loadingDose.display,
      resultFormatted: formatDisplayNumber(solution.loadingDose.display),
      resultUnit: solution.loadingDose.unit,
      intermediates: [
        ...(solution.predictedSteadyStatePeak && solution.predictedSteadyStateTrough
          ? [
              makeNumericIntermediate('Predicted SS Peak', solution.predictedSteadyStatePeak.display, {
                symbolLatex: 'C_{ss,\\max}',
                unit: solution.predictedSteadyStatePeak.unit,
              }),
              makeNumericIntermediate(
                'Predicted SS Trough',
                solution.predictedSteadyStateTrough.display,
                {
                  symbolLatex: 'C_{ss,\\min}',
                  unit: solution.predictedSteadyStateTrough.unit,
                },
              ),
            ]
          : []),
      ],
      notes: ['Loading dose achieves the target steady-state peak concentration on the first dose.'],
    });
  }

  return {
    sections: [
      {
        id: 'dosing-peak-trough',
        stage: 'linear-dosing',
        title: 'Peak & Trough Window Derivation',
        subtitle: hasInfusion
          ? 'Sawchuk–Zaske intermittent IV infusion equations'
          : 'Intermittent 1-compartment peak/trough equations',
        badges: [
          ADMINISTRATION_ROUTE_LABELS[params.route],
          solution.status === 'infeasible' ? 'Infeasible Window' : 'Feasible Window',
        ],
        steps,
      },
    ],
  };
}

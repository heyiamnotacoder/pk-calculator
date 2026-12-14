import {
  EMPTY_DERIVATION_TRACE,
  formatLatexFixed,
  formatLatexNumber,
  formatLatexQuantity,
  getDosingUnitScaleLatex,
  getMmTimeScaleLatex,
  makeNumericIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
} from '../core/derivationTraceTypes';
import {
  type MmTargetDoseSolution,
  type ResolvedMmPkParameters,
} from './michaelisMentenDosingTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import { ADMINISTRATION_ROUTE_LABELS } from '../core/types';

export function buildMmTargetDoseDerivationTrace(
  params: ResolvedMmPkParameters,
  solution: Omit<MmTargetDoseSolution, 'derivationTrace'>,
): DerivationTrace {
  if (
    solution.status !== 'ok' ||
    !solution.targetCss ||
    !solution.vmaxHourly ||
    !solution.vmaxDaily ||
    !solution.km ||
    !solution.requiredActiveRate ||
    !solution.requiredActiveDailyRate ||
    !solution.requiredDailyDose ||
    !solution.sensitivity
  ) {
    return EMPTY_DERIVATION_TRACE;
  }

  const du = params.displayUnits;
  const cUnit = du.concentration.label;
  const tUnit = du.time.label;
  const doseUnit = du.dose.label;
  const vmaxDailyDisp = solution.vmaxDaily.display;
  const vmaxHourlyDisp = solution.vmaxHourly.display;
  const kmDisp = solution.km.display;
  const cssDisp = solution.targetCss.display;
  const sf = solution.saltFactor * solution.bioavailability;
  const vmaxSym = params.apparentParameters ? '(V_{\\max}/F)' : 'V_{\\max}';
  const vdSym = params.apparentParameters ? '(V_d/F)' : 'V_d';

  const steps: DerivationStep[] = [];

  if (params.estimationMethod === 'two-point' && params.referencePairs) {
    const [p1, p2] = params.referencePairs;
    const [low, high] =
      p1.effectiveRateBaseMgPerHour < p2.effectiveRateBaseMgPerHour ? [p1, p2] : [p2, p1];
    const rLowDay = du.dose.fromBase(low.effectiveRateBaseMgPerHour * 24);
    const rHighDay = du.dose.fromBase(high.effectiveRateBaseMgPerHour * 24);
    const clLowDay = rLowDay / low.cssDisplay;
    const clHighDay = rHighDay / high.cssDisplay;

    steps.push({
      id: 'mm-two-point-estimation',
      title: '2-Point Steady-State Estimation (Mullen / Eadie–Hofstee)',
      symbolicLatex:
        'R_i = S \\cdot F \\cdot D_i, \\quad K_m = \\frac{R_2 - R_1}{R_1/C_1 - R_2/C_2}, \\quad V_{\\max} = R_1\\!\\left(1 + \\frac{K_m}{C_1}\\right)',
      substitutedLatex: `K_m = \\frac{${formatLatexNumber(rHighDay)} - ${formatLatexNumber(rLowDay)}}{${formatLatexNumber(clLowDay)} - ${formatLatexNumber(clHighDay)}} = ${formatLatexQuantity(kmDisp, cUnit)}, \\quad V_{\\max} = ${formatLatexNumber(rLowDay)}\\!\\left(1 + \\frac{${formatLatexNumber(kmDisp)}}{${formatLatexNumber(low.cssDisplay)}}\\right) = ${formatLatexQuantity(vmaxDailyDisp, `${doseUnit}/day`)}`,
      resultValue: kmDisp,
      resultFormatted: formatDisplayNumber(kmDisp),
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('Active Rate R₁ (Low Pair)', rLowDay, {
          symbolLatex: 'R_1',
          unit: `${doseUnit}/day`,
        }),
        makeNumericIntermediate('Active Rate R₂ (High Pair)', rHighDay, {
          symbolLatex: 'R_2',
          unit: `${doseUnit}/day`,
        }),
        makeNumericIntermediate('Estimated Vmax (Daily)', vmaxDailyDisp, {
          symbolLatex: 'V_{\\max}',
          unit: `${doseUnit}/day`,
        }),
        makeNumericIntermediate('Estimated Vmax (Hourly)', vmaxHourlyDisp, {
          symbolLatex: 'V_{\\max}',
          unit: solution.vmaxHourly.unit,
        }),
      ],
      notes: [
        `Solved analytically from two steady-state (Dose, Css) pairs using S = ${formatDisplayNumber(solution.saltFactor)} and F = ${formatDisplayNumber(solution.bioavailability)}.`,
      ],
    });
  }

  const showSf = sf < 1 - 1e-12;
  const rActiveDailyDisp = solution.requiredActiveDailyRate.display;
  const reqDailyDisp = solution.requiredDailyDose.display;

  const rateIntermediates: DerivationIntermediateValue[] = [
    makeNumericIntermediate('Active Rate (Per Time Unit)', solution.requiredActiveRate.display, {
      symbolLatex: 'R_{\\text{act}}',
      unit: solution.requiredActiveRate.unit,
    }),
    makeNumericIntermediate('Active Daily Rate', rActiveDailyDisp, {
      symbolLatex: 'R_{\\text{day}}',
      unit: solution.requiredActiveDailyRate.unit,
    }),
    makeNumericIntermediate('Salt Factor (S)', solution.saltFactor, { symbolLatex: 'S' }),
    makeNumericIntermediate('Bioavailability (F)', solution.bioavailability, { symbolLatex: 'F' }),
  ];
  if (solution.maintenanceDosePerInterval && solution.interval) {
    rateIntermediates.push(
      makeNumericIntermediate(
        `Dose per q${formatDisplayNumber(solution.interval.display)}${solution.interval.unit}`,
        solution.maintenanceDosePerInterval.display,
        { symbolLatex: 'MD', unit: solution.maintenanceDosePerInterval.unit },
      ),
    );
  }
  if (solution.signedDeltaDailyDose && solution.dosePercentChange !== null) {
    rateIntermediates.push(
      makeNumericIntermediate(
        `Delta vs Current (${solution.dosePercentChange >= 0 ? '+' : ''}${formatDisplayNumber(solution.dosePercentChange)}%)`,
        solution.signedDeltaDailyDose.display,
        { symbolLatex: '\\Delta D', unit: solution.signedDeltaDailyDose.unit },
      ),
    );
  }

  steps.push({
    id: 'mm-required-rate',
    title: 'Capacity-Limited Steady-State Dosing Rate & Prescribed Daily Dose',
    symbolicLatex: showSf
      ? `R_{\\text{act}} = \\frac{${vmaxSym} \\cdot C_{ss}}{K_m + C_{ss}}, \\quad D_{\\text{day}} = \\frac{R_{\\text{act}}}{S \\cdot F}`
      : `D_{\\text{day}} = \\frac{${vmaxSym} \\cdot C_{ss}}{K_m + C_{ss}}`,
    substitutedLatex: showSf
      ? `R_{\\text{act}} = \\frac{${formatLatexNumber(vmaxDailyDisp)} \\times ${formatLatexNumber(cssDisp)}}{${formatLatexNumber(kmDisp)} + ${formatLatexNumber(cssDisp)}} = ${formatLatexQuantity(rActiveDailyDisp, `${doseUnit}/day`)}, \\quad D_{\\text{day}} = \\frac{${formatLatexNumber(rActiveDailyDisp)}}{${formatLatexNumber(solution.saltFactor)} \\times ${formatLatexNumber(solution.bioavailability)}} = ${formatLatexQuantity(reqDailyDisp, `${doseUnit}/day`)}`
      : `D_{\\text{day}} = \\frac{${formatLatexNumber(vmaxDailyDisp)} \\times ${formatLatexNumber(cssDisp)}}{${formatLatexNumber(kmDisp)} + ${formatLatexNumber(cssDisp)}} = ${formatLatexQuantity(reqDailyDisp, `${doseUnit}/day`)}`,
    resultValue: reqDailyDisp,
    resultFormatted: formatDisplayNumber(reqDailyDisp),
    resultUnit: `${doseUnit}/day`,
    intermediates: rateIntermediates,
    notes: [
      params.apparentParameters
        ? 'Derived from Apparent Vmax/F; prescribed extravascular dose applies to the same formulation.'
        : 'Steady-state active input rate R_act must remain strictly below Vmax to avoid unbounded zero-order accumulation.',
    ],
  });

  if (solution.practicalDailyDose) {
    const pracDisp = solution.practicalDailyDose.display;
    const pracActiveDay = pracDisp * sf;
    const predCss = solution.practicalPredictedCss;
    steps.push({
      id: 'mm-practical-dose',
      title: 'Practical Rounded Daily Dose & Predicted Steady-State Css',
      symbolicLatex: `R_{\\text{prac}} = S \\cdot F \\cdot D_{\\text{prac}}, \\quad C_{ss,\\text{pred}} = \\frac{K_m \\cdot R_{\\text{prac}}}{${vmaxSym} - R_{\\text{prac}}}`,
      substitutedLatex: predCss
        ? `C_{ss,\\text{pred}} = \\frac{${formatLatexNumber(kmDisp)} \\times ${formatLatexNumber(pracActiveDay)}}{${formatLatexNumber(vmaxDailyDisp)} - ${formatLatexNumber(pracActiveDay)}} = ${formatLatexQuantity(predCss.display, cUnit)}`
        : `R_{\\text{prac}} = ${formatLatexQuantity(pracActiveDay, `${doseUnit}/day`)} \\ge ${vmaxSym} = ${formatLatexQuantity(vmaxDailyDisp, `${doseUnit}/day`)}\\;(\\text{Exceeds } V_{\\max})`,
      resultValue: predCss ? predCss.display : null,
      resultFormatted: predCss ? formatDisplayNumber(predCss.display) : null,
      resultUnit: cUnit,
      intermediates: [
        makeNumericIntermediate('Practical Daily Dose', pracDisp, {
          symbolLatex: 'D_{\\text{prac}}',
          unit: `${doseUnit}/day`,
        }),
        makeNumericIntermediate('Practical Active Daily Rate', pracActiveDay, {
          symbolLatex: 'R_{\\text{prac}}',
          unit: `${doseUnit}/day`,
        }),
      ],
      notes: [
        predCss
          ? `Rounding to ${formatDisplayNumber(pracDisp)} ${doseUnit}/day yields predicted Css = ${formatDisplayNumber(predCss.display)} ${cUnit}.`
          : 'Rounded dose equals or exceeds Vmax — do not round up; use a lower increment.',
      ],
    });
  }

  const sens = solution.sensitivity;
  steps.push({
    id: 'mm-sensitivity',
    title: 'Saturation Fraction & Disproportionate-Jump Sensitivity',
    symbolicLatex:
      'f_{\\text{sat}} = \\frac{C_{ss}}{K_m + C_{ss}}, \\quad E = \\frac{dC/C}{dR/R} = 1 + \\frac{C_{ss}}{K_m} = \\frac{1}{1 - f_{\\text{sat}}}',
    substitutedLatex: `f_{\\text{sat}} = \\frac{${formatLatexNumber(cssDisp)}}{${formatLatexNumber(kmDisp)} + ${formatLatexNumber(cssDisp)}} = ${formatLatexFixed(sens.saturationPercent, 1)}\\%, \\quad E = 1 + \\frac{${formatLatexNumber(cssDisp)}}{${formatLatexNumber(kmDisp)}} = ${formatLatexFixed(sens.localElasticity, 2)}\\times`,
    resultValue: sens.localElasticity,
    resultFormatted: sens.localElasticity.toFixed(2),
    intermediates: [
      makeNumericIntermediate('Saturation (% of Vmax)', sens.saturationPercent, {
        symbolLatex: 'f_{\\text{sat}}',
        formatted: `${sens.saturationPercent.toFixed(1)}%`,
      }),
      ...(sens.probeConcIncreasePercent !== null
        ? [
            makeNumericIntermediate(
              `+${sens.probeDoseIncreasePercent}% Dose Probe → ΔC`,
              sens.probeConcIncreasePercent,
              { formatted: `+${sens.probeConcIncreasePercent.toFixed(1)}%` },
            ),
          ]
        : []),
    ],
    notes: [sens.probeSummary, ...(sens.actualSummary ? [sens.actualSummary] : [])],
  });

  if (solution.vd && solution.timeTo90PercentSteadyState) {
    const vdDisp = solution.vd.display;
    const t90Disp = solution.timeTo90PercentSteadyState.display;
    const c0Disp = solution.currentCss?.display ?? 0;
    const kmPlusCss = kmDisp + cssDisp;
    const unitScale = getDosingUnitScaleLatex(du);
    const t90Scale = getMmTimeScaleLatex(du);

    const t90Intermediates: DerivationIntermediateValue[] = [
      makeNumericIntermediate(params.apparentParameters ? 'Vd/F' : 'Vd', vdDisp, {
        symbolLatex: vdSym,
        unit: solution.vd.unit,
      }),
      makeNumericIntermediate('Initial Concentration (C₀)', c0Disp, {
        symbolLatex: 'C_0',
        unit: cUnit,
      }),
    ];
    if (solution.timeTo90PercentSteadyStateDays !== null) {
      t90Intermediates.push(
        makeNumericIntermediate('t₉₀% (Days)', solution.timeTo90PercentSteadyStateDays, {
          unit: 'days',
        }),
      );
    }
    if (solution.loadingDose) {
      t90Intermediates.push(
        makeNumericIntermediate('Optional Loading Dose', solution.loadingDose.display, {
          symbolLatex: 'LD',
          unit: solution.loadingDose.unit,
        }),
      );
    }

    const t90Sub = `t_{90\\%} = \\frac{${formatLatexNumber(vdDisp)} \\cdot (${formatLatexNumber(kmDisp)} + ${formatLatexNumber(cssDisp)})}{${formatLatexNumber(vmaxHourlyDisp)} \\cdot ${formatLatexNumber(kmDisp)}}\\!\\left[${formatLatexNumber(kmPlusCss)}\\ln 10 - 0.90(${formatLatexNumber(cssDisp)} - ${formatLatexNumber(c0Disp)})\\right]${t90Scale} = ${formatLatexQuantity(t90Disp, tUnit)}`;
    const ldPart = solution.loadingDose
      ? `, \\quad LD = \\frac{${formatLatexNumber(vdDisp)}(${formatLatexNumber(cssDisp)} - ${formatLatexNumber(c0Disp)})${unitScale}}{${formatLatexNumber(sf)}} = ${formatLatexQuantity(solution.loadingDose.display, solution.loadingDose.unit)}`
      : '';

    steps.push({
      id: 'mm-t90-loading',
      title: 'Analytical Time to 90% Steady State (t₉₀%) & Optional Loading Dose',
      symbolicLatex: `t_{90\\%} = \\frac{${vdSym}(K_m + C_{ss})}{${vmaxSym} K_m}\\!\\left[(K_m + C_{ss})\\ln 10 - 0.90(C_{ss} - C_0)\\right], \\quad LD = \\frac{${vdSym}(C_{\\text{target}} - C_0)}{S \\cdot F}`,
      substitutedLatex: `${t90Sub}${ldPart}`,
      resultValue: t90Disp,
      resultFormatted: formatDisplayNumber(t90Disp),
      resultUnit: tUnit,
      intermediates: t90Intermediates,
      notes: [
        'Unlike linear kinetics (fixed 4–5 t½), Michaelis–Menten time to steady state lengthens dramatically as C_target approaches or exceeds Km.',
      ],
    });
  }

  return {
    sections: [
      {
        id: 'dosing-michaelis-menten',
        stage: 'mm-dosing',
        title: 'Michaelis–Menten Target-to-Dose Derivation',
        subtitle:
          params.estimationMethod === 'two-point'
            ? '2-Point Vmax/Km estimation, steady-state rate, saturation & t₉₀%'
            : 'Capacity-limited steady-state rate, saturation sensitivity & t₉₀%',
        badges: [
          ADMINISTRATION_ROUTE_LABELS[params.route],
          `S = ${formatDisplayNumber(solution.saltFactor)}`,
          `F = ${formatDisplayNumber(solution.bioavailability)}`,
        ],
        steps,
      },
    ],
  };
}

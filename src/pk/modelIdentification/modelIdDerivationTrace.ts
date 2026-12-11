import { type ModelCandidateResult } from '../compartmental/compartmentalTypes';
import { type SemiLogCurvatureDiagnostic } from './curvatureDiagnostic';
import {
  escapeLatexText,
  formatLatexFixed,
  formatLatexNumber,
  formatLatexQuantity,
  formatWeightingLatex,
  makeNumericIntermediate,
  makeTextIntermediate,
  type DerivationIntermediateValue,
  type DerivationStep,
  type DerivationTrace,
} from '../core/derivationTraceTypes';
import { type LagTimeEvaluationSummary } from './lagTimeDetection';
import { type RouteInferenceSummary } from './modelIdentification';
import { formatDisplayNumber } from '../core/numericFormat';
import {
  ADMINISTRATION_ROUTE_LABELS,
  type DerivedDisplayUnits,
  type DosingMode,
  type StructuralModelId,
  type WeightingScheme,
} from '../core/types';

export interface BuildModelIdTraceInput {
  readonly weightingScheme: WeightingScheme;
  readonly observationCount: number;
  readonly dosingMode?: DosingMode;
  readonly steadyStateIntervalDisplay?: number | null;
  readonly routeInference: RouteInferenceSummary;
  readonly lagTime: LagTimeEvaluationSummary;
  readonly curvature: SemiLogCurvatureDiagnostic;
  readonly candidates: readonly ModelCandidateResult[];
  readonly recommendedModelId: StructuralModelId | null;
  readonly displayUnits: DerivedDisplayUnits;
}

export function buildModelIdentificationDerivationTrace(
  input: BuildModelIdTraceInput,
): DerivationTrace {
  const {
    weightingScheme,
    observationCount,
    dosingMode = 'single',
    steadyStateIntervalDisplay = null,
    routeInference,
    lagTime,
    curvature,
    candidates,
    recommendedModelId,
    displayUnits,
  } = input;

  const tUnit = displayUnits.time.label;
  const rUnit = displayUnits.rateConstant.label;
  const weightingInfo = formatWeightingLatex(weightingScheme);
  const routeLabel = ADMINISTRATION_ROUTE_LABELS[routeInference.resolvedRoute];

  const routeIntermediates: DerivationIntermediateValue[] = [
    makeNumericIntermediate('First Sampling Time (t_first)', routeInference.tFirstDisplay, {
      symbolLatex: 't_{\\text{first}}',
      unit: tUnit,
    }),
    makeNumericIntermediate('Observed Peak Time (Tmax)', routeInference.tMaxDisplay, {
      symbolLatex: 'T_{\\max}',
      unit: tUnit,
    }),
    makeTextIntermediate('Resolved Route', `${routeLabel} (${routeInference.mode})`),
  ];

  let routeSubstituted = `T_{\\max} = ${formatLatexQuantity(routeInference.tMaxDisplay, tUnit)}\\;${
    routeInference.trajectoryShape === 'monotonically-declining' ? '=' : '>'
  }\\;t_{\\text{first}} = ${formatLatexQuantity(routeInference.tFirstDisplay, tUnit)} \\;\\Longrightarrow\\; \\text{${escapeLatexText(routeLabel)}}`;

  if (routeInference.effectiveInfusionDurationDisplay !== null) {
    routeSubstituted += `, \\quad T_{\\text{inf}} = ${formatLatexQuantity(routeInference.effectiveInfusionDurationDisplay, tUnit)}`;
    routeIntermediates.push(
      makeNumericIntermediate(
        `Infusion Duration (${routeInference.infusionDurationMode === 'manual' ? 'Manual' : 'Auto'})`,
        routeInference.effectiveInfusionDurationDisplay,
        { symbolLatex: 'T_{\\text{inf}}', unit: tUnit },
      ),
    );
  }
  if (routeInference.bioavailability !== null) {
    routeIntermediates.push(
      makeNumericIntermediate('Bioavailability (F)', routeInference.bioavailability, {
        symbolLatex: 'F',
      }),
    );
  }

  const routeNotes: string[] = [routeInference.rationale];
  if (routeInference.flipFlopMode) {
    routeNotes.push('Flip-Flop kinetics mode (ka < ke) is active for Extravascular fitting.');
  }

  const isMultiDose = dosingMode !== 'single';
  const steps: DerivationStep[] = [
    {
      id: 'model-id-route',
      title: isMultiDose
        ? 'Within-Interval Administration Route & T_inf Inference'
        : 'Administration Route & T_inf Inference',
      symbolicLatex: isMultiDose
        ? 't_{\\text{post}} = t - t_{\\text{dose}}: \\quad t_{\\text{post},\\max} = t_{\\text{post},1} \\;\\forall\\,\\text{intervals} \\Rightarrow \\text{IV Bolus}; \\quad \\exists\\,t_{\\text{post},\\max} > t_{\\text{post},1} \\Rightarrow \\text{IV Infusion vs. Extravascular}'
        : 'T_{\\max} = t_{\\text{first}} \\Rightarrow \\text{IV Bolus}; \\quad T_{\\max} > t_{\\text{first}} \\Rightarrow \\text{Compete IV Infusion vs. Extravascular}',
      substitutedLatex: routeSubstituted,
      resultValue: routeInference.effectiveInfusionDurationDisplay,
      resultFormatted:
        routeInference.effectiveInfusionDurationDisplay !== null
          ? formatDisplayNumber(routeInference.effectiveInfusionDurationDisplay)
          : routeLabel,
      resultUnit: routeInference.effectiveInfusionDurationDisplay !== null ? tUnit : undefined,
      intermediates: routeIntermediates,
      notes: routeNotes,
    },
  ];

  if (routeInference.candidateRoutes.includes('extravascular')) {
    const isSteadyStateLag = dosingMode === 'steady-state-interval' && steadyStateIntervalDisplay !== null;
    const effectiveBoundDisplay = lagTime.upperBoundDisplay ?? lagTime.firstQuantTimeDisplay;
    const lagIntermediates: DerivationIntermediateValue[] = [
      makeTextIntermediate('Lag Time Policy', lagTime.mode),
      makeTextIntermediate(
        '+t_lag Candidates',
        lagTime.candidatesActivated ? 'Activated' : 'Suppressed (t_lag = 0)',
      ),
    ];
    if (isSteadyStateLag && effectiveBoundDisplay !== null) {
      lagIntermediates.push(
        makeNumericIntermediate('Steady-State Lag Bound (min(Tmax, τ))', effectiveBoundDisplay, {
          symbolLatex: '\\min(T_{\\max}, \\tau)',
          unit: tUnit,
        }),
      );
    } else if (lagTime.firstQuantTimeDisplay !== null) {
      lagIntermediates.push(
        makeNumericIntermediate('First Quantifiable Time (t_first,quant)', lagTime.firstQuantTimeDisplay, {
          symbolLatex: 't_{\\text{first,quant}}',
          unit: tUnit,
        }),
      );
    }
    if (lagTime.leadingBlqCount > 0 && lagTime.lastLeadingBlqTimeDisplay !== null) {
      lagIntermediates.push(
        makeNumericIntermediate('Latest Post-Dose BLQ/Zero Time', lagTime.lastLeadingBlqTimeDisplay, {
          symbolLatex: 't_{\\text{BLQ,last}}',
          unit: tUnit,
        }),
      );
    }

    const lagSub =
      effectiveBoundDisplay !== null
        ? `\\text{Mode} = \\text{${escapeLatexText(lagTime.mode)}}, \\quad 0 \\le t_{\\text{lag}} < ${formatLatexQuantity(effectiveBoundDisplay, tUnit)} \\;\\Longrightarrow\\; \\text{${escapeLatexText(lagTime.candidatesActivated ? '+t_lag candidates active' : 't_lag = 0 baseline')}}`
        : `\\text{Mode} = \\text{${escapeLatexText(lagTime.mode)}}`;

    steps.push({
      id: 'model-id-lag-time',
      title: isSteadyStateLag
        ? 'Steady-State Absorption Lag Time (t_lag) Onset-Delay Screening'
        : 'Absorption Lag Time (t_lag) Onset-Delay Screening',
      symbolicLatex: isSteadyStateLag
        ? 's = (t - t_{\\text{lag}}) \\bmod \\tau, \\quad 0 \\le t_{\\text{lag}} < \\min(T_{\\max}, \\tau)'
        : 'C(t) = 0 \\; (t \\le t_{\\text{lag}}), \\quad 0 \\le t_{\\text{lag}} < t_{\\text{first,quant}}',
      substitutedLatex: lagSub,
      resultValue: effectiveBoundDisplay,
      resultFormatted: lagTime.candidatesActivated ? 'Activated' : 'Suppressed',
      intermediates: lagIntermediates,
      notes: [lagTime.rationale],
    });
  }

  // Step 2: Semi-log curvature proof
  if (curvature.classification !== 'insufficient' && curvature.quadraticCoeff !== null) {
    const c2 = curvature.quadraticCoeff;
    const tStat = curvature.tStatistic ?? 0;
    const deltaR2Pct = (curvature.deltaR2 ?? 0) * 100;
    const curvClassLabel =
      curvature.classification === 'convex'
        ? 'Convex (Non-Linear MM Signal)'
        : curvature.classification === 'concave'
          ? 'Concave (Multi-Comp Distribution Signal)'
          : 'Linear (Monoexponential)';

    const curvIntermediates: DerivationIntermediateValue[] = [
      makeNumericIntermediate('Decay Observations', curvature.decayPointCount, {
        symbolLatex: 'n_{\\text{decay}}',
      }),
      makeNumericIntermediate('Quadratic Coeff (c₂)', c2, {
        symbolLatex: 'c_2',
        formatted: c2.toFixed(3),
      }),
      makeNumericIntermediate('t-Statistic (df = ' + curvature.degreesOfFreedom + ')', tStat, {
        symbolLatex: 't_{c_2}',
        formatted: formatDisplayNumber(tStat),
      }),
      makeNumericIntermediate('Linear R²', curvature.linearR2 ?? 1, {
        symbolLatex: 'R^2_{\\text{lin}}',
        formatted: (curvature.linearR2 ?? 1).toFixed(4),
      }),
      makeNumericIntermediate('Quadratic R²', curvature.quadraticR2 ?? 1, {
        symbolLatex: 'R^2_{\\text{quad}}',
        formatted: (curvature.quadraticR2 ?? 1).toFixed(4),
      }),
    ];
    if (curvature.earlySlopeDisplay !== null && curvature.lateSlopeDisplay !== null) {
      curvIntermediates.push(
        makeNumericIntermediate('Early Semi-Log Slope', curvature.earlySlopeDisplay, {
          symbolLatex: 'm_{\\text{early}}',
          unit: rUnit,
        }),
        makeNumericIntermediate('Late Semi-Log Slope', curvature.lateSlopeDisplay, {
          symbolLatex: 'm_{\\text{late}}',
          unit: rUnit,
        }),
      );
    }

    steps.push({
      id: 'model-id-curvature',
      title: 'Semi-Log Curvature Diagnostic (1-Comp vs. 2-Comp vs. Michaelis–Menten)',
      symbolicLatex:
        '\\ln C(t) = c_0 + c_1 u + c_2 u^2, \\quad u = \\frac{2(t - t_{\\text{start}})}{t_{\\text{end}} - t_{\\text{start}}} - 1 \\in [-1, 1]',
      substitutedLatex: `c_2 = ${c2 >= 0 ? '+' : ''}${formatLatexFixed(c2, 3)}, \\quad \\Delta R^2 = +${formatLatexFixed(deltaR2Pct, 2)}\\%, \\quad t = ${formatLatexNumber(tStat)}\\;(\\text{${escapeLatexText(curvClassLabel)}})`,
      resultValue: c2,
      resultFormatted: c2.toFixed(3),
      intermediates: curvIntermediates,
      notes: [curvature.summary],
    });
  } else {
    steps.push({
      id: 'model-id-curvature',
      title: 'Semi-Log Curvature Diagnostic',
      symbolicLatex: '\\ln C(t) = c_0 + c_1 u + c_2 u^2 \\quad (\\text{requires } n_{\\text{decay}} \\ge 4)',
      substitutedLatex: '\\text{Insufficient post-peak Observations for curvature test}',
      resultValue: null,
      resultFormatted: null,
      intermediates: [makeNumericIntermediate('Decay Observations', curvature.decayPointCount)],
      notes: [curvature.summary],
    });
  }

  // Step 3: Weighted Least-Squares Objective & AICc / BIC Ranking
  const recommended =
    candidates.find((c) => c.modelId === recommendedModelId && c.status === 'fitted') ??
    candidates.find((c) => c.status === 'fitted') ??
    null;

  const icIntermediates: DerivationIntermediateValue[] = candidates
    .filter((c) => c.status === 'fitted' && c.metrics)
    .map((c) => {
      const m = c.metrics!;
      const aiccStr = m.aicc !== null ? m.aicc.toFixed(2) : 'N/A';
      const deltaStr = m.deltaAicc !== null ? ` (Δ=${m.deltaAicc.toFixed(2)})` : '';
      return makeTextIntermediate(
        `#${c.rank ?? '—'} ${c.shortLabel} (p=${m.parameterCount})`,
        `AICc = ${aiccStr}${deltaStr}, BIC = ${m.bic.toFixed(2)}, WRSS = ${formatDisplayNumber(m.weightedSse)}`,
      );
    });

  let icSubLatex = `${weightingInfo.formulaLatex}, \\quad \\text{No fitted candidates}`;
  let winnerAicc: number | null = null;

  if (recommended && recommended.metrics) {
    const m = recommended.metrics;
    const p = m.parameterCount;
    const n = m.observationCount;
    winnerAicc = m.aicc;
    const wrssL = formatLatexNumber(m.weightedSse);
    const aicSub = `AIC = ${n}\\ln\\!\\left(\\frac{${wrssL}}{${n}}\\right) + 2(${p}) = ${formatLatexFixed(m.aic, 2)}`;
    const aiccPart =
      m.aicc !== null
        ? `AIC_c = ${formatLatexFixed(m.aic, 2)} + \\frac{2(${p})(${p + 1})}{${n} - ${p} - 1} = ${formatLatexFixed(m.aicc, 2)}`
        : `AIC_c = \\text{N/A (small } n\\text{)}`;
    const bicSub = `BIC = ${n}\\ln\\!\\left(\\frac{${wrssL}}{${n}}\\right) + ${p}\\ln(${n}) = ${formatLatexFixed(m.bic, 2)}`;

    icSubLatex = `${weightingInfo.formulaLatex}, \\quad ${aicSub}, \\quad ${aiccPart}, \\quad ${bicSub}`;
  }

  steps.push({
    id: 'model-id-information-criteria',
    title: 'Weighted Objective & Information Criteria Ranking (AIC, AICc, BIC)',
    symbolicLatex:
      'WRSS = \\sum_{i=1}^{n} w_i (C_{\\text{obs},i} - \\hat{C}_i)^2, \\quad AIC = n\\ln\\!\\left(\\frac{WRSS}{n}\\right) + 2p, \\quad AIC_c = AIC + \\frac{2p(p+1)}{n - p - 1}, \\quad BIC = n\\ln\\!\\left(\\frac{WRSS}{n}\\right) + p\\ln n',
    substitutedLatex: icSubLatex,
    resultValue: winnerAicc,
    resultFormatted: winnerAicc !== null ? winnerAicc.toFixed(2) : null,
    intermediates: icIntermediates,
    notes: [
      `Active Weighting Scheme: ${weightingInfo.label} across n = ${observationCount} quantifiable Observations.`,
      recommended
        ? `Recommended Structural Model: ${recommended.label} (lowest finite-sample AICc among identifiable candidates).`
        : 'No candidate Structural Model could be fitted.',
    ],
  });

  const badges: string[] = [routeLabel, `Weighting: ${weightingScheme}`];
  if (steadyStateIntervalDisplay !== null && steadyStateIntervalDisplay > 0) {
    badges.push(`Steady-State [0, τ = ${formatDisplayNumber(steadyStateIntervalDisplay)} ${tUnit}]`);
  }
  if (dosingMode === 'dosing-history') {
    badges.push('Dosing History superposition');
  }
  if (recommended) {
    badges.push(`Winner: ${recommended.shortLabel}`);
  }

  return {
    sections: [
      {
        id: 'model-identification',
        stage: 'model-identification',
        title: 'Model Identification — Route, Curvature & AICc/BIC Proof',
        subtitle: recommended
          ? `Recommended: ${recommended.label}`
          : 'Candidate model evaluation',
        badges,
        steps,
      },
    ],
  };
}

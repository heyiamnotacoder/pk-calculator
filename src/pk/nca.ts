import { buildNcaDerivationTrace } from './ncaDerivationTrace';
import { computeMultiDoseNca } from './ncaMultiDose';
import { integrateTrapezoidalSegment } from './ncaTrapezoidal';
import {
  DEFAULT_TRAPEZOIDAL_RULE,
  HIGH_AUC_EXTRAP_THRESHOLD_PCT,
  isTrapezoidalRule,
  makeNcaMetric,
  STEADY_STATE_HALF_LIFE_THRESHOLD,
  TRAPEZOIDAL_RULES,
  WELL_SAMPLED_INTERVAL_MIN_OBS,
  type ComputeNcaOptions,
  type NcaAccumulationMetrics,
  type NcaAnalysisMode,
  type NcaIntervalSummary,
  type NcaMetrics,
  type NcaMetricValue,
  type NcaMultiDoseContext,
  type NcaResult,
  type NcaSteadyStateStatus,
  type NcaTauBoundaryMethod,
  type NcaTroughSource,
  type NcaWarning,
  type NcaWarningCode,
  type TrapezoidalSegment,
  type TrapezoidalSegmentMethod,
} from './ncaTypes';
import { normalizeProfile } from './profile';
import { extractQuantifiablePoints, selectTerminalPhase } from './terminalPhase';
import {
  resolveValidBioavailability,
  resolveValidInfusionDuration,
  type ConcentrationTimeProfile,
  type TrapezoidalRule,
} from './types';

export {
  DEFAULT_TRAPEZOIDAL_RULE,
  HIGH_AUC_EXTRAP_THRESHOLD_PCT,
  isTrapezoidalRule,
  STEADY_STATE_HALF_LIFE_THRESHOLD,
  TRAPEZOIDAL_RULES,
  WELL_SAMPLED_INTERVAL_MIN_OBS,
  type ComputeNcaOptions,
  type NcaAccumulationMetrics,
  type NcaAnalysisMode,
  type NcaIntervalSummary,
  type NcaMetrics,
  type NcaMetricValue,
  type NcaMultiDoseContext,
  type NcaResult,
  type NcaSteadyStateStatus,
  type NcaTauBoundaryMethod,
  type NcaTroughSource,
  type NcaWarning,
  type NcaWarningCode,
  type TrapezoidalSegment,
  type TrapezoidalSegmentMethod,
};

export function computeNca(
  profile: ConcentrationTimeProfile,
  options?: ComputeNcaOptions,
): NcaResult {
  const normalized = normalizeProfile(profile);
  const rule: TrapezoidalRule =
    options?.trapezoidalRule ?? profile.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE;

  if (
    normalized.dosingMode === 'steady-state-interval' ||
    normalized.dosingMode === 'dosing-history'
  ) {
    return computeMultiDoseNca(normalized, rule, options);
  }

  const { displayUnits } = normalized;
  const primaryDose = normalized.dosingEvents[0]!;
  const activePoints = extractQuantifiablePoints(normalized.observations);

  let cMaxBase = activePoints[0]!.concentrationBase;
  let tMaxBase = activePoints[0]!.timeHours;
  for (const pt of activePoints) {
    if (pt.concentrationBase > cMaxBase) {
      cMaxBase = pt.concentrationBase;
      tMaxBase = pt.timeHours;
    }
  }

  const lastActive = activePoints[activePoints.length - 1]!;
  const tLastBase = lastActive.timeHours;
  const cLastBase = lastActive.concentrationBase;

  // Build trapezoidal sequence from BLQ-resolved observations (active + pre-Tmax regulatory 0)
  const trapPoints: Array<{ readonly timeHours: number; readonly concentrationBase: number }> = [];
  for (const obs of normalized.observations) {
    if (obs.blqDisposition === 'active' && obs.concentrationBase !== null) {
      trapPoints.push({ timeHours: obs.timeHours, concentrationBase: obs.concentrationBase });
    } else if (obs.blqDisposition === 'blq-zero-for-auc') {
      trapPoints.push({ timeHours: obs.timeHours, concentrationBase: 0 });
    }
  }

  // Handle t = 0 boundary (WinNonlin IV Bolus C0 back-extrapolation or non-bolus zero anchor)
  // Respect explicit omitted/excluded t=0 observations so BLQ omit-all never fabricates (0, 0)
  let c0BackExtrapolatedBase: number | null = null;
  let zeroAnchorInserted = false;

  const hasExplicitOmittedZero = normalized.observations.some(
    (obs) =>
      obs.timeHours === 0 &&
      (obs.blqDisposition === 'blq-omitted' || obs.blqDisposition === 'excluded'),
  );

  const effectiveRoute = primaryDose.route ?? options?.inferredRoute;

  if (trapPoints.length > 0 && trapPoints[0]!.timeHours > 0 && !hasExplicitOmittedZero) {
    const firstActive = activePoints[0]!;
    const hasPreTmaxBlqZero = trapPoints[0]!.concentrationBase === 0;
    const isIvBolusShape =
      effectiveRoute === 'iv-bolus' ||
      (effectiveRoute === undefined && !hasPreTmaxBlqZero && tMaxBase === firstActive.timeHours);

    if (isIvBolusShape) {
      const p1 = activePoints[0]!;
      const p2 = activePoints[1];
      if (p2 && p2.timeHours > p1.timeHours && p2.concentrationBase < p1.concentrationBase) {
        const slope0 = (p2.lnConcBase - p1.lnConcBase) / (p2.timeHours - p1.timeHours);
        c0BackExtrapolatedBase = Math.exp(p1.lnConcBase - slope0 * p1.timeHours);
      } else {
        c0BackExtrapolatedBase = p1.concentrationBase;
      }
      trapPoints.unshift({ timeHours: 0, concentrationBase: c0BackExtrapolatedBase });
    } else {
      zeroAnchorInserted = true;
      trapPoints.unshift({ timeHours: 0, concentrationBase: 0 });
    }
  }

  const segments: TrapezoidalSegment[] = [];
  let aucLastBase = 0;
  let aumcLastBase = 0;

  for (let i = 0; i < trapPoints.length - 1; i += 1) {
    const p1 = trapPoints[i]!;
    const p2 = trapPoints[i + 1]!;
    const segment = integrateTrapezoidalSegment(
      p1.timeHours,
      p1.concentrationBase,
      p2.timeHours,
      p2.concentrationBase,
      rule,
      displayUnits,
    );
    segments.push(segment);
    aucLastBase += segment.aucBase;
    aumcLastBase += segment.aumcBase;
  }

  const { terminalPhase, warnings: terminalWarnings } = selectTerminalPhase(
    activePoints,
    tMaxBase,
    displayUnits,
  );
  const warnings: NcaWarning[] = [...terminalWarnings];

  const lambdaZBase =
    terminalPhase.status === 'valid' && terminalPhase.slopeBase !== null
      ? -terminalPhase.slopeBase
      : null;

  const halfLifeBase = lambdaZBase !== null ? Math.LN2 / lambdaZBase : null;
  const aucExtrapBase = lambdaZBase !== null ? cLastBase / lambdaZBase : null;
  const aucInfBase = aucExtrapBase !== null ? aucLastBase + aucExtrapBase : null;
  const percentAucExtrap =
    aucExtrapBase !== null && aucInfBase !== null && aucInfBase > 0
      ? (aucExtrapBase / aucInfBase) * 100
      : null;

  if (percentAucExtrap !== null && percentAucExtrap > HIGH_AUC_EXTRAP_THRESHOLD_PCT) {
    warnings.push({
      code: 'HIGH_AUC_EXTRAPOLATION',
      severity: 'warning',
      message: `Extrapolated AUC (%AUC_extrap = ${percentAucExtrap.toFixed(1)}%) exceeds the 20% regulatory threshold; sampling duration may be insufficient for reliable AUC0→∞, CL, Vz, and Vss.`,
    });
  }

  const aumcExtrapBase =
    lambdaZBase !== null
      ? (tLastBase * cLastBase) / lambdaZBase + cLastBase / (lambdaZBase * lambdaZBase)
      : null;
  const aumcInfBase = aumcExtrapBase !== null ? aumcLastBase + aumcExtrapBase : null;

  const rawInfusionDurationHours =
    resolveValidInfusionDuration(primaryDose.infusionDurationHours) ??
    resolveValidInfusionDuration(options?.inferredInfusionDurationHours);

  const infusionDurationHours =
    effectiveRoute === 'iv-infusion' ? rawInfusionDurationHours : null;

  const infusionMrtAdjusted = infusionDurationHours !== null;
  const mrtBase =
    aumcInfBase !== null && aucInfBase !== null && aucInfBase > 0
      ? aumcInfBase / aucInfBase - (infusionDurationHours !== null ? infusionDurationHours / 2 : 0)
      : null;

  const extravascularRoute = effectiveRoute === 'extravascular';
  const bioavailability = resolveValidBioavailability(primaryDose.bioavailability);
  const apparentParameters = extravascularRoute && bioavailability === null;
  const effectiveDoseMg =
    primaryDose.amountMg * (extravascularRoute ? (bioavailability ?? 1) : 1);

  const clBase = aucInfBase !== null && aucInfBase > 0 ? effectiveDoseMg / aucInfBase : null;
  const vzBase =
    clBase !== null && lambdaZBase !== null && lambdaZBase > 0 ? clBase / lambdaZBase : null;
  // Regulatory NCA (WinNonlin): Vss = CL * MRT_iv is undefined for extravascular profiles because MAT is unknown
  const vssBase = !extravascularRoute && clBase !== null && mrtBase !== null ? clBase * mrtBase : null;

  const c0BackExtrapolatedDisplay =
    c0BackExtrapolatedBase !== null
      ? displayUnits.concentration.fromBase(c0BackExtrapolatedBase)
      : null;

  const firstTwoActiveForC0 =
    c0BackExtrapolatedBase !== null && activePoints.length > 0
      ? ([
          {
            tDisplay: displayUnits.time.fromBase(activePoints[0]!.timeHours),
            cDisplay: displayUnits.concentration.fromBase(activePoints[0]!.concentrationBase),
          },
          activePoints[1]
            ? {
                tDisplay: displayUnits.time.fromBase(activePoints[1].timeHours),
                cDisplay: displayUnits.concentration.fromBase(activePoints[1].concentrationBase),
              }
            : null,
        ] as const)
      : null;

  const metrics: NcaMetrics = {
    cMax: makeNcaMetric(cMaxBase, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    tMax: makeNcaMetric(tMaxBase, displayUnits.time.fromBase, displayUnits.time.label),
    cLast: makeNcaMetric(cLastBase, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    tLast: makeNcaMetric(tLastBase, displayUnits.time.fromBase, displayUnits.time.label),
    aucLast: makeNcaMetric(aucLastBase, displayUnits.auc.fromBase, displayUnits.auc.label),
    aucInf: makeNcaMetric(aucInfBase, displayUnits.auc.fromBase, displayUnits.auc.label),
    percentAucExtrap: makeNcaMetric(percentAucExtrap, (v) => v, '%'),
    aumcLast: makeNcaMetric(aumcLastBase, displayUnits.aumc.fromBase, displayUnits.aumc.label),
    aumcInf: makeNcaMetric(aumcInfBase, displayUnits.aumc.fromBase, displayUnits.aumc.label),
    mrt: makeNcaMetric(mrtBase, displayUnits.time.fromBase, displayUnits.time.label),
    lambdaZ: makeNcaMetric(lambdaZBase, displayUnits.rateConstant.fromBase, displayUnits.rateConstant.label),
    halfLife: makeNcaMetric(halfLifeBase, displayUnits.halfLife.fromBase, displayUnits.halfLife.label),
    cl: makeNcaMetric(clBase, displayUnits.clearance.fromBase, displayUnits.clearance.label),
    vz: makeNcaMetric(vzBase, displayUnits.volume.fromBase, displayUnits.volume.label),
    vss: makeNcaMetric(vssBase, displayUnits.volume.fromBase, displayUnits.volume.label),
    aucTau: makeNcaMetric(null, displayUnits.auc.fromBase, displayUnits.auc.label),
    aumcTau: makeNcaMetric(null, displayUnits.aumc.fromBase, displayUnits.aumc.label),
    cMin: makeNcaMetric(null, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    cTrough: makeNcaMetric(null, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    cAvg: makeNcaMetric(null, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    ptf: makeNcaMetric(null, (v) => v, '%'),
    swing: makeNcaMetric(null, (v) => v, '%'),
    clSs: makeNcaMetric(null, displayUnits.clearance.fromBase, displayUnits.clearance.label),
    vzSs: makeNcaMetric(null, displayUnits.volume.fromBase, displayUnits.volume.label),
    racAuc: makeNcaMetric(null, (v) => v, ''),
    racCMax: makeNcaMetric(null, (v) => v, ''),
  };

  const derivationTrace = buildNcaDerivationTrace({
    blqPolicy: normalized.blqPolicy,
    trapezoidalRule: rule,
    effectiveRoute,
    normalizedObservations: normalized.observations,
    activeCount: activePoints.length,
    displayUnits,
    rawDoseMg: primaryDose.amountMg,
    effectiveDoseMg,
    bioavailability,
    apparentParameters,
    extravascularRoute,
    infusionDurationHours,
    c0BackExtrapolatedDisplay,
    firstTwoActiveForC0,
    zeroAnchorInserted,
    terminalPhase,
    segments,
    metrics,
    aucExtrapDisplay:
      aucExtrapBase !== null ? displayUnits.auc.fromBase(aucExtrapBase) : null,
    aumcExtrapDisplay:
      aumcExtrapBase !== null ? displayUnits.aumc.fromBase(aumcExtrapBase) : null,
  });

  return {
    analysisMode: 'single-dose',
    multiDose: null,
    trapezoidalRule: rule,
    apparentParameters,
    extravascularRoute,
    infusionMrtAdjusted,
    c0BackExtrapolatedBase,
    c0BackExtrapolatedDisplay,
    zeroAnchorInserted,
    terminalPhase,
    segments,
    metrics,
    warnings,
    derivationTrace,
  };
}

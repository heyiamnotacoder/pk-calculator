import { type DerivationTrace } from './derivationTraceTypes';
import { buildNcaDerivationTrace } from './ncaDerivationTrace';
import { normalizeProfile } from './profile';
import {
  extractQuantifiablePoints,
  selectTerminalPhase,
  type TerminalPhaseResult,
  type TerminalPhaseWarningCode,
} from './terminalPhase';
import {
  DEFAULT_TRAPEZOIDAL_RULE,
  resolveValidBioavailability,
  resolveValidInfusionDuration,
  TRAPEZOIDAL_RULES,
  type AdministrationRoute,
  type ConcentrationTimeProfile,
  type DerivedDisplayUnits,
  type TrapezoidalRule,
} from './types';

export { DEFAULT_TRAPEZOIDAL_RULE, TRAPEZOIDAL_RULES };

export const HIGH_AUC_EXTRAP_THRESHOLD_PCT = 20;

export function isTrapezoidalRule(value: unknown): value is TrapezoidalRule {
  return typeof value === 'string' && (TRAPEZOIDAL_RULES as readonly string[]).includes(value);
}

export type NcaWarningCode = TerminalPhaseWarningCode | 'HIGH_AUC_EXTRAPOLATION';

export interface NcaWarning {
  readonly code: NcaWarningCode;
  readonly severity: 'warning' | 'error';
  readonly message: string;
}

export interface NcaMetricValue {
  readonly base: number | null;
  readonly display: number | null;
  readonly unit: string;
}

export type TrapezoidalSegmentMethod = 'linear' | 'log-down';

export interface TrapezoidalSegment {
  readonly tStartBase: number;
  readonly tEndBase: number;
  readonly cStartBase: number;
  readonly cEndBase: number;
  readonly method: TrapezoidalSegmentMethod;
  readonly aucBase: number;
  readonly aumcBase: number;
  readonly tStartDisplay: number;
  readonly tEndDisplay: number;
  readonly cStartDisplay: number;
  readonly cEndDisplay: number;
  readonly aucDisplay: number;
  readonly aumcDisplay: number;
}

export interface NcaMetrics {
  readonly cMax: NcaMetricValue;
  readonly tMax: NcaMetricValue;
  readonly cLast: NcaMetricValue;
  readonly tLast: NcaMetricValue;
  readonly aucLast: NcaMetricValue;
  readonly aucInf: NcaMetricValue;
  readonly percentAucExtrap: NcaMetricValue;
  readonly aumcLast: NcaMetricValue;
  readonly aumcInf: NcaMetricValue;
  readonly mrt: NcaMetricValue;
  readonly lambdaZ: NcaMetricValue;
  readonly halfLife: NcaMetricValue;
  readonly cl: NcaMetricValue;
  readonly vz: NcaMetricValue;
  readonly vss: NcaMetricValue;
}

export interface NcaResult {
  readonly trapezoidalRule: TrapezoidalRule;
  readonly apparentParameters: boolean;
  readonly extravascularRoute: boolean;
  readonly infusionMrtAdjusted: boolean;
  readonly c0BackExtrapolatedBase: number | null;
  readonly c0BackExtrapolatedDisplay: number | null;
  readonly zeroAnchorInserted: boolean;
  readonly terminalPhase: TerminalPhaseResult;
  readonly segments: readonly TrapezoidalSegment[];
  readonly metrics: NcaMetrics;
  readonly warnings: readonly NcaWarning[];
  readonly derivationTrace: DerivationTrace;
}

export interface ComputeNcaOptions {
  readonly trapezoidalRule?: TrapezoidalRule;
  /** Inferred Administration Route used when profile.dosingEvents[0].route is omitted. */
  readonly inferredRoute?: AdministrationRoute;
  /** Inferred IV Infusion duration (hours) used when route is iv-infusion and infusionDuration is omitted. */
  readonly inferredInfusionDurationHours?: number;
}

function integrateTrapezoidalSegment(
  t1: number,
  c1: number,
  t2: number,
  c2: number,
  rule: TrapezoidalRule,
  displayUnits: DerivedDisplayUnits,
): TrapezoidalSegment {
  const dt = t2 - t1;
  let method: TrapezoidalSegmentMethod = 'linear';
  let aucBase = 0;
  let aumcBase = 0;

  if (dt > 0) {
    const isStrictlyDecliningPositive =
      rule === 'linear-up-log-down' &&
      c1 > 0 &&
      c2 > 0 &&
      c2 < c1 &&
      (c1 - c2) / c1 > 1e-12;

    if (isStrictlyDecliningPositive) {
      const lnRatio = Math.log(c1 / c2);
      method = 'log-down';
      aucBase = ((c1 - c2) / lnRatio) * dt;
      aumcBase =
        ((t1 * c1 - t2 * c2) / lnRatio) * dt +
        ((c1 - c2) / (lnRatio * lnRatio)) * dt * dt;
    } else {
      aucBase = ((c1 + c2) / 2) * dt;
      aumcBase = ((t1 * c1 + t2 * c2) / 2) * dt;
    }
  }

  return {
    tStartBase: t1,
    tEndBase: t2,
    cStartBase: c1,
    cEndBase: c2,
    method,
    aucBase,
    aumcBase,
    tStartDisplay: displayUnits.time.fromBase(t1),
    tEndDisplay: displayUnits.time.fromBase(t2),
    cStartDisplay: displayUnits.concentration.fromBase(c1),
    cEndDisplay: displayUnits.concentration.fromBase(c2),
    aucDisplay: displayUnits.auc.fromBase(aucBase),
    aumcDisplay: displayUnits.aumc.fromBase(aumcBase),
  };
}

function makeMetric(
  base: number | null,
  fromBase: (value: number) => number,
  unit: string,
): NcaMetricValue {
  if (base === null || !Number.isFinite(base)) {
    return { base: null, display: null, unit };
  }
  return {
    base,
    display: fromBase(base),
    unit,
  };
}

export function computeNca(
  profile: ConcentrationTimeProfile,
  options?: ComputeNcaOptions,
): NcaResult {
  const normalized = normalizeProfile(profile);
  const rule: TrapezoidalRule =
    options?.trapezoidalRule ?? profile.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE;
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
    cMax: makeMetric(cMaxBase, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    tMax: makeMetric(tMaxBase, displayUnits.time.fromBase, displayUnits.time.label),
    cLast: makeMetric(cLastBase, displayUnits.concentration.fromBase, displayUnits.concentration.label),
    tLast: makeMetric(tLastBase, displayUnits.time.fromBase, displayUnits.time.label),
    aucLast: makeMetric(aucLastBase, displayUnits.auc.fromBase, displayUnits.auc.label),
    aucInf: makeMetric(aucInfBase, displayUnits.auc.fromBase, displayUnits.auc.label),
    percentAucExtrap: makeMetric(percentAucExtrap, (v) => v, '%'),
    aumcLast: makeMetric(aumcLastBase, displayUnits.aumc.fromBase, displayUnits.aumc.label),
    aumcInf: makeMetric(aumcInfBase, displayUnits.aumc.fromBase, displayUnits.aumc.label),
    mrt: makeMetric(mrtBase, displayUnits.time.fromBase, displayUnits.time.label),
    lambdaZ: makeMetric(lambdaZBase, displayUnits.rateConstant.fromBase, displayUnits.rateConstant.label),
    halfLife: makeMetric(halfLifeBase, displayUnits.halfLife.fromBase, displayUnits.halfLife.label),
    cl: makeMetric(clBase, displayUnits.clearance.fromBase, displayUnits.clearance.label),
    vz: makeMetric(vzBase, displayUnits.volume.fromBase, displayUnits.volume.label),
    vss: makeMetric(vssBase, displayUnits.volume.fromBase, displayUnits.volume.label),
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

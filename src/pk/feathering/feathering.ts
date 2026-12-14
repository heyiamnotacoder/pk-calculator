import { type DerivationTrace } from '../core/derivationTraceTypes';
import { buildFeatheringDerivationTrace } from './featheringDerivationTrace';
import {
  fitLogLinearRegression,
  type QuantifiablePoint,
  type TerminalPhaseResult,
} from '../nca/terminalPhase';
import { type DerivedDisplayUnits } from '../core/types';

export interface ExponentialLineBase {
  readonly intercept: number;
  readonly rate: number;
}

export interface FeatheringLineDisplay {
  readonly interceptDisplay: number;
  readonly rateDisplay: number;
  readonly tStartDisplay: number;
  readonly tEndDisplay: number;
}

export interface PeeledResidualPoint {
  readonly observationId: string;
  readonly timeBase: number;
  readonly timeDisplay: number;
  readonly observedBase: number;
  readonly extrapolatedTerminalBase: number;
  readonly residualBase: number;
  readonly residualDisplay: number;
  readonly phase?: 'distribution' | 'intermediate' | 'absorption';
}

export interface FeatheringResult {
  readonly status:
    | 'valid-2comp'
    | 'valid-3comp'
    | 'valid-absorption'
    | 'valid-2comp-absorption'
    | 'terminal-only'
    | 'unavailable';
  readonly reason: string | null;
  readonly terminalObservationIds: readonly string[];
  readonly terminalLineBase: ExponentialLineBase | null;
  readonly terminalLineDisplay: FeatheringLineDisplay | null;
  readonly intermediateLineBase: ExponentialLineBase | null;
  readonly intermediateLineDisplay: FeatheringLineDisplay | null;
  readonly distributionLineBase: ExponentialLineBase | null;
  readonly distributionLineDisplay: FeatheringLineDisplay | null;
  readonly absorptionLineBase: ExponentialLineBase | null;
  readonly absorptionLineDisplay: FeatheringLineDisplay | null;
  readonly peeledPoints: readonly PeeledResidualPoint[];
  readonly oneCompInitialBase: { readonly A: number; readonly alpha: number } | null;
  readonly steadyStateIntervalHours?: number | null;
  /**
   * How Stage 1 seeded a Dosing History profile (ADR-0006): peeled on the first dosing interval,
   * or Terminal Phase λz + superposition QR projection (no semi-log overlay). Absent otherwise.
   */
  readonly stage1Method?: 'first-interval-feathering' | 'superposition-qr';
  readonly derivationTrace: DerivationTrace;
}

/** Pure selector returning whether Stage 1 Feathering isolated at least one peeled exponential phase. */
export function hasPeeledFeathering(feathering: FeatheringResult | null | undefined): boolean {
  return (
    feathering?.status === 'valid-2comp' ||
    feathering?.status === 'valid-3comp' ||
    feathering?.status === 'valid-absorption' ||
    feathering?.status === 'valid-2comp-absorption'
  );
}

export function estimateOneCompInitial(
  activePoints: readonly QuantifiablePoint[],
  terminalPhase: TerminalPhaseResult,
): { readonly A: number; readonly alpha: number } | null {
  if (activePoints.length < 2) {
    return null;
  }

  const allFit = fitLogLinearRegression(activePoints);
  if (allFit && allFit.validSlope) {
    const A = Math.exp(allFit.intercept);
    const alpha = -allFit.slope;
    if (Number.isFinite(A) && A > 0 && Number.isFinite(alpha) && alpha > 0) {
      return { A, alpha };
    }
  }

  if (
    terminalPhase.status === 'valid' &&
    terminalPhase.interceptBase !== null &&
    terminalPhase.slopeBase !== null &&
    terminalPhase.slopeBase < 0
  ) {
    const A = Math.exp(terminalPhase.interceptBase);
    const alpha = -terminalPhase.slopeBase;
    if (Number.isFinite(A) && A > 0 && Number.isFinite(alpha) && alpha > 0) {
      return { A, alpha };
    }
  }

  const first = activePoints[0]!;
  const last = activePoints[activePoints.length - 1]!;
  const span = Math.max(last.timeHours - first.timeHours, 1e-3);
  const ratio = Math.max(first.concentrationBase / Math.max(last.concentrationBase, 1e-9), 1.1);
  const alpha = Math.log(ratio) / span;
  const A = first.concentrationBase * Math.exp(alpha * first.timeHours);
  return Number.isFinite(A) && A > 0 && Number.isFinite(alpha) && alpha > 0
    ? { A, alpha }
    : null;
}

function makeFeatheringResult(args: {
  readonly status: FeatheringResult['status'];
  readonly phaseKind: 'distribution' | 'absorption';
  readonly displayUnits: DerivedDisplayUnits;
  readonly reason: string | null;
  readonly terminalObservationIds: readonly string[];
  readonly terminalLineBase: ExponentialLineBase | null;
  readonly terminalLineDisplay: FeatheringLineDisplay | null;
  readonly peeledLineBase?: ExponentialLineBase | null;
  readonly peeledLineDisplay?: FeatheringLineDisplay | null;
  readonly peeledPoints: readonly PeeledResidualPoint[];
  readonly oneCompInitialBase: { readonly A: number; readonly alpha: number } | null;
  readonly steadyStateIntervalHours?: number | null;
}): FeatheringResult {
  const isAbs = args.status === 'valid-absorption';
  const isDist = args.status === 'valid-2comp';
  return {
    status: args.status,
    reason: args.reason,
    terminalObservationIds: args.terminalObservationIds,
    terminalLineBase: args.terminalLineBase,
    terminalLineDisplay: args.terminalLineDisplay,
    intermediateLineBase: null,
    intermediateLineDisplay: null,
    distributionLineBase: isDist ? (args.peeledLineBase ?? null) : null,
    distributionLineDisplay: isDist ? (args.peeledLineDisplay ?? null) : null,
    absorptionLineBase: isAbs ? (args.peeledLineBase ?? null) : null,
    absorptionLineDisplay: isAbs ? (args.peeledLineDisplay ?? null) : null,
    peeledPoints: args.peeledPoints,
    oneCompInitialBase: args.oneCompInitialBase,
    ...(args.steadyStateIntervalHours !== undefined
      ? { steadyStateIntervalHours: args.steadyStateIntervalHours }
      : {}),
    derivationTrace: buildFeatheringDerivationTrace({
      status: args.status,
      phaseKind: args.phaseKind,
      reason: args.reason,
      terminalObservationCount: args.terminalObservationIds.length,
      terminalLineDisplay: args.terminalLineDisplay,
      peeledLineDisplay: args.peeledLineDisplay ?? null,
      peeledPoints: args.peeledPoints,
      steadyStateIntervalHours: args.steadyStateIntervalHours,
      displayUnits: args.displayUnits,
    }),
  };
}

function buildUnavailableFeathering(
  oneCompInitialBase: { readonly A: number; readonly alpha: number } | null,
  displayUnits: DerivedDisplayUnits,
  phaseKind: 'distribution' | 'absorption' = 'distribution',
  steadyStateIntervalHours?: number | null,
): FeatheringResult {
  return makeFeatheringResult({
    status: 'unavailable',
    phaseKind,
    displayUnits,
    reason: 'A valid declining Terminal Phase (λz) is required to anchor Feathering.',
    terminalObservationIds: [],
    terminalLineBase: null,
    terminalLineDisplay: null,
    peeledPoints: [],
    oneCompInitialBase,
    steadyStateIntervalHours,
  });
}

function runResidualPeeling(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly terminalPhase: TerminalPhaseResult;
  readonly displayUnits: DerivedDisplayUnits;
  readonly phaseKind: 'distribution' | 'absorption';
  readonly minTimeBase: number;
  readonly lineStartBase: number;
  readonly fewPointsReason: string;
  readonly invalidSlopeReason: string;
  readonly slowSlopeReason: string;
  readonly steadyStateIntervalHours?: number | null;
}): FeatheringResult {
  const {
    activePoints,
    terminalPhase,
    displayUnits,
    phaseKind,
    minTimeBase,
    lineStartBase,
    fewPointsReason,
    invalidSlopeReason,
    slowSlopeReason,
    steadyStateIntervalHours,
  } = args;

  const oneCompInitialBase = estimateOneCompInitial(activePoints, terminalPhase);

  if (
    terminalPhase.status !== 'valid' ||
    terminalPhase.interceptBase === null ||
    terminalPhase.slopeBase === null ||
    terminalPhase.slopeBase >= 0 ||
    terminalPhase.selectedIds.length === 0 ||
    activePoints.length === 0
  ) {
    return buildUnavailableFeathering(
      oneCompInitialBase,
      displayUnits,
      phaseKind,
      steadyStateIntervalHours,
    );
  }

  const betaBase = -terminalPhase.slopeBase;
  const bBase = Math.exp(terminalPhase.interceptBase);
  const terminalLineBase: ExponentialLineBase = { intercept: bBase, rate: betaBase };

  const lastTimeBase = activePoints[activePoints.length - 1]!.timeHours;
  const terminalLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(bBase),
    rateDisplay: displayUnits.rateConstant.fromBase(betaBase),
    tStartDisplay: displayUnits.time.fromBase(Math.min(lineStartBase, lastTimeBase)),
    tEndDisplay: displayUnits.time.fromBase(lastTimeBase),
  };

  const terminalIdSet = new Set(terminalPhase.selectedIds);
  const terminalPoints = activePoints.filter((pt) => terminalIdSet.has(pt.id));
  const terminalStartBase =
    terminalPoints.length > 0 ? terminalPoints[0]!.timeHours : activePoints[0]!.timeHours;

  const peeledPoints: PeeledResidualPoint[] = [];
  const peeledQuantifiable: QuantifiablePoint[] = [];

  for (const pt of activePoints) {
    if (
      pt.timeHours < minTimeBase - 1e-6 ||
      pt.timeHours >= terminalStartBase ||
      terminalIdSet.has(pt.id)
    ) {
      continue;
    }
    const extrapolated = bBase * Math.exp(-betaBase * pt.timeHours);
    const residualBase =
      phaseKind === 'absorption'
        ? extrapolated - pt.concentrationBase
        : pt.concentrationBase - extrapolated;

    // Ignore sub-noise residuals (< 0.5% of extrapolated terminal value)
    if (Number.isFinite(residualBase) && residualBase > 5e-3 * extrapolated) {
      peeledPoints.push({
        observationId: pt.id,
        timeBase: pt.timeHours,
        timeDisplay: displayUnits.time.fromBase(pt.timeHours),
        observedBase: pt.concentrationBase,
        extrapolatedTerminalBase: extrapolated,
        residualBase,
        residualDisplay: displayUnits.concentration.fromBase(residualBase),
        phase: phaseKind,
      });
      peeledQuantifiable.push({
        id: pt.id,
        timeHours: pt.timeHours,
        concentrationBase: residualBase,
        lnConcBase: Math.log(residualBase),
        terminalOverride: null,
      });
    }
  }

  const terminalOnly = (reason: string) =>
    makeFeatheringResult({
      status: 'terminal-only',
      phaseKind,
      displayUnits,
      reason,
      terminalObservationIds: terminalPhase.selectedIds,
      terminalLineBase,
      terminalLineDisplay,
      peeledPoints,
      oneCompInitialBase,
      steadyStateIntervalHours,
    });

  if (peeledQuantifiable.length < 2) {
    return terminalOnly(fewPointsReason);
  }

  const peeledFit = fitLogLinearRegression(peeledQuantifiable);
  if (!peeledFit || !peeledFit.validSlope) {
    return terminalOnly(invalidSlopeReason);
  }

  const peeledRateBase = -peeledFit.slope;
  const peeledInterceptBase = Math.exp(peeledFit.intercept);
  if (
    !Number.isFinite(peeledInterceptBase) ||
    peeledInterceptBase <= 0 ||
    !Number.isFinite(peeledRateBase) ||
    peeledRateBase <= betaBase * 1.05
  ) {
    return terminalOnly(slowSlopeReason);
  }

  const lastPeeledTimeBase = peeledPoints[peeledPoints.length - 1]!.timeBase;
  const peeledLineBase: ExponentialLineBase = {
    intercept: peeledInterceptBase,
    rate: peeledRateBase,
  };
  const peeledLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(peeledInterceptBase),
    rateDisplay: displayUnits.rateConstant.fromBase(peeledRateBase),
    tStartDisplay: displayUnits.time.fromBase(lineStartBase),
    tEndDisplay: displayUnits.time.fromBase(lastPeeledTimeBase),
  };

  return makeFeatheringResult({
    status: phaseKind === 'absorption' ? 'valid-absorption' : 'valid-2comp',
    phaseKind,
    displayUnits,
    reason: null,
    terminalObservationIds: terminalPhase.selectedIds,
    terminalLineBase,
    terminalLineDisplay,
    peeledLineBase,
    peeledLineDisplay,
    peeledPoints,
    oneCompInitialBase,
    steadyStateIntervalHours,
  });
}

/**
 * Stage 1 closed-form IV Bolus Feathering (method of residuals) anchored on the active Terminal Phase.
 */
export function computeIvBolusFeathering(
  activePoints: readonly QuantifiablePoint[],
  terminalPhase: TerminalPhaseResult,
  displayUnits: DerivedDisplayUnits,
  steadyStateIntervalHours?: number | null,
): FeatheringResult {
  return runResidualPeeling({
    activePoints,
    terminalPhase,
    displayUnits,
    phaseKind: 'distribution',
    minTimeBase: 0,
    lineStartBase: 0,
    steadyStateIntervalHours,
    fewPointsReason:
      'Fewer than 2 positive pre-terminal peeled residuals exist; curve appears monoexponential with no separable distribution phase.',
    invalidSlopeReason:
      'Peeled pre-terminal residuals do not show a declining log-linear distribution slope.',
    slowSlopeReason: 'Peeled distribution slope is not faster than the Terminal Phase slope (α ≤ β).',
  });
}

/**
 * Stage 1 Post-Infusion Feathering (t >= T_inf) for 2-Comp IV Infusion seeding & visual inspection.
 */
export function computeIvInfusionFeathering(
  activePoints: readonly QuantifiablePoint[],
  terminalPhase: TerminalPhaseResult,
  tInfBase: number,
  displayUnits: DerivedDisplayUnits,
  steadyStateIntervalHours?: number | null,
): FeatheringResult {
  if (!(tInfBase > 0)) {
    return buildUnavailableFeathering(
      estimateOneCompInitial(activePoints, terminalPhase),
      displayUnits,
      'distribution',
      steadyStateIntervalHours,
    );
  }
  return runResidualPeeling({
    activePoints,
    terminalPhase,
    displayUnits,
    phaseKind: 'distribution',
    minTimeBase: tInfBase,
    lineStartBase: tInfBase,
    steadyStateIntervalHours,
    fewPointsReason:
      'Fewer than 2 positive post-infusion pre-terminal residuals exist; post-infusion decay appears monoexponential.',
    invalidSlopeReason:
      'Peeled post-infusion residuals do not show a declining log-linear distribution slope.',
    slowSlopeReason: 'Peeled post-infusion slope is not faster than the Terminal Phase slope (α ≤ β).',
  });
}

/**
 * Stage 1 Extravascular Absorption Feathering (method of residuals):
 * Extrapolates the terminal line I·exp(-ke·t) back to t = 0 and peels positive absorption
 * residuals R(t) = I·exp(-ke·t) - C(t) to isolate the first-order absorption slope (-ka).
 */
export function computeExtravascularFeathering(
  activePoints: readonly QuantifiablePoint[],
  terminalPhase: TerminalPhaseResult,
  displayUnits: DerivedDisplayUnits,
  steadyStateIntervalHours?: number | null,
): FeatheringResult {
  return runResidualPeeling({
    activePoints,
    terminalPhase,
    displayUnits,
    phaseKind: 'absorption',
    minTimeBase: 0,
    lineStartBase: 0,
    steadyStateIntervalHours,
    fewPointsReason:
      'Fewer than 2 positive pre-terminal absorption residuals (C_term - C_obs) exist to peel the absorption phase.',
    invalidSlopeReason:
      'Peeled absorption residuals do not show a declining log-linear absorption slope.',
    slowSlopeReason:
      'Peeled absorption slope is not faster than the Terminal Phase slope; absorption and elimination rates are close.',
  });
}

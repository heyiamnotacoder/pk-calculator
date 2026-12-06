import {
  fitLogLinearRegression,
  type QuantifiablePoint,
  type TerminalPhaseResult,
} from './terminalPhase';
import { type DerivedDisplayUnits } from './types';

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
}

export interface FeatheringResult {
  readonly status: 'valid-2comp' | 'terminal-only' | 'unavailable';
  readonly reason: string | null;
  readonly terminalObservationIds: readonly string[];
  readonly terminalLineBase: ExponentialLineBase | null;
  readonly terminalLineDisplay: FeatheringLineDisplay | null;
  readonly distributionLineBase: ExponentialLineBase | null;
  readonly distributionLineDisplay: FeatheringLineDisplay | null;
  readonly peeledPoints: readonly PeeledResidualPoint[];
  readonly oneCompInitialBase: { readonly A: number; readonly alpha: number } | null;
}

function estimateOneCompInitial(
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

  // Deterministic positive fallback when profile is flat or non-monotonic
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

/**
 * Stage 1 closed-form Feathering (method of residuals) anchored on the active Terminal Phase.
 * Extrapolates the terminal line B·exp(-β·t) back to t = 0 and peels earlier positive residuals
 * to estimate the distribution phase A·exp(-α·t).
 */
export function computeIvBolusFeathering(
  activePoints: readonly QuantifiablePoint[],
  terminalPhase: TerminalPhaseResult,
  displayUnits: DerivedDisplayUnits,
): FeatheringResult {
  const oneCompInitialBase = estimateOneCompInitial(activePoints, terminalPhase);

  if (
    terminalPhase.status !== 'valid' ||
    terminalPhase.interceptBase === null ||
    terminalPhase.slopeBase === null ||
    terminalPhase.slopeBase >= 0 ||
    terminalPhase.selectedIds.length === 0 ||
    activePoints.length === 0
  ) {
    return {
      status: 'unavailable',
      reason: 'A valid declining Terminal Phase (λz) is required to anchor Feathering.',
      terminalObservationIds: [],
      terminalLineBase: null,
      terminalLineDisplay: null,
      distributionLineBase: null,
      distributionLineDisplay: null,
      peeledPoints: [],
      oneCompInitialBase,
    };
  }

  const betaBase = -terminalPhase.slopeBase;
  const bBase = Math.exp(terminalPhase.interceptBase);
  const terminalLineBase: ExponentialLineBase = { intercept: bBase, rate: betaBase };

  const lastTimeBase = activePoints[activePoints.length - 1]!.timeHours;
  const terminalLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(bBase),
    rateDisplay: displayUnits.rateConstant.fromBase(betaBase),
    tStartDisplay: 0,
    tEndDisplay: displayUnits.time.fromBase(lastTimeBase),
  };

  const terminalIdSet = new Set(terminalPhase.selectedIds);
  const terminalPoints = activePoints.filter((pt) => terminalIdSet.has(pt.id));
  const terminalStartBase =
    terminalPoints.length > 0 ? terminalPoints[0]!.timeHours : activePoints[0]!.timeHours;

  const peeledPoints: PeeledResidualPoint[] = [];
  const peeledQuantifiable: QuantifiablePoint[] = [];

  for (const pt of activePoints) {
    if (pt.timeHours >= terminalStartBase || terminalIdSet.has(pt.id)) {
      continue;
    }
    const extrapolated = bBase * Math.exp(-betaBase * pt.timeHours);
    const residualBase = pt.concentrationBase - extrapolated;
    // Ignore sub-noise positive residuals (< 0.5% of extrapolated terminal value)
    if (Number.isFinite(residualBase) && residualBase > 5e-3 * extrapolated) {
      peeledPoints.push({
        observationId: pt.id,
        timeBase: pt.timeHours,
        timeDisplay: displayUnits.time.fromBase(pt.timeHours),
        observedBase: pt.concentrationBase,
        extrapolatedTerminalBase: extrapolated,
        residualBase,
        residualDisplay: displayUnits.concentration.fromBase(residualBase),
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

  if (peeledQuantifiable.length < 2) {
    return {
      status: 'terminal-only',
      reason:
        'Fewer than 2 positive pre-terminal peeled residuals exist; curve appears monoexponential with no separable distribution phase.',
      terminalObservationIds: terminalPhase.selectedIds,
      terminalLineBase,
      terminalLineDisplay,
      distributionLineBase: null,
      distributionLineDisplay: null,
      peeledPoints,
      oneCompInitialBase,
    };
  }

  const distFit = fitLogLinearRegression(peeledQuantifiable);
  if (!distFit || !distFit.validSlope) {
    return {
      status: 'terminal-only',
      reason:
        'Peeled pre-terminal residuals do not show a declining log-linear distribution slope.',
      terminalObservationIds: terminalPhase.selectedIds,
      terminalLineBase,
      terminalLineDisplay,
      distributionLineBase: null,
      distributionLineDisplay: null,
      peeledPoints,
      oneCompInitialBase,
    };
  }

  const alphaBase = -distFit.slope;
  const aBase = Math.exp(distFit.intercept);
  if (!Number.isFinite(aBase) || aBase <= 0 || !Number.isFinite(alphaBase) || alphaBase <= betaBase * 1.05) {
    return {
      status: 'terminal-only',
      reason:
        'Peeled distribution slope is not faster than the Terminal Phase slope (α ≤ β).',
      terminalObservationIds: terminalPhase.selectedIds,
      terminalLineBase,
      terminalLineDisplay,
      distributionLineBase: null,
      distributionLineDisplay: null,
      peeledPoints,
      oneCompInitialBase,
    };
  }

  const lastPeeledTimeBase = peeledPoints[peeledPoints.length - 1]!.timeBase;
  const distributionLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(aBase),
    rateDisplay: displayUnits.rateConstant.fromBase(alphaBase),
    tStartDisplay: 0,
    tEndDisplay: displayUnits.time.fromBase(lastPeeledTimeBase),
  };

  return {
    status: 'valid-2comp',
    reason: null,
    terminalObservationIds: terminalPhase.selectedIds,
    terminalLineBase,
    terminalLineDisplay,
    distributionLineBase: { intercept: aBase, rate: alphaBase },
    distributionLineDisplay,
    peeledPoints,
    oneCompInitialBase,
  };
}

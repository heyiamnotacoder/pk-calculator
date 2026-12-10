import {
  COLLAPSED_RATE_RATIO_THRESHOLD,
  MIN_TWO_COMP_EXTRAVASCULAR_OBSERVATIONS,
} from '../compartmental/compartmentalTypes';
import {
  computeExtravascularFeathering,
  estimateOneCompInitial,
  type ExponentialLineBase,
  type FeatheringLineDisplay,
  type FeatheringResult,
  type PeeledResidualPoint,
} from './feathering';
import { buildFeatheringDerivationTrace } from './featheringDerivationTrace';
import {
  fitLogLinearRegression,
  WINNONLIN_ADJ_R2_TOLERANCE,
  type LogLinearFit,
  type QuantifiablePoint,
  type TerminalPhaseResult,
} from '../nca/terminalPhase';
import { type DerivedDisplayUnits } from '../core/types';

const RESIDUAL_NOISE_FLOOR_FRACTION = 5e-3;
const MIN_DISTRIBUTION_AMPLITUDE_FRACTION = 0.05;
const MIN_DISTRIBUTION_R2 = 0.9;
const MIN_ABSORPTION_TO_ALPHA_RATIO = 1.15;

interface DistributionCandidate {
  readonly startIndex: number;
  readonly fit: LogLinearFit;
  readonly adjustedRSquared: number;
  readonly interceptBase: number;
  readonly rateBase: number;
}

function validateDistributionFit(
  startIndex: number,
  fit: LogLinearFit | null,
  bBase: number,
  betaBase: number,
  requireAdjustedR2: boolean,
): DistributionCandidate | null {
  if (!fit || !fit.validSlope) {
    return null;
  }
  const rateBase = -fit.slope;
  const interceptBase = Math.exp(fit.intercept);
  if (
    !Number.isFinite(rateBase) ||
    !Number.isFinite(interceptBase) ||
    interceptBase <= 0 ||
    rateBase <= betaBase * COLLAPSED_RATE_RATIO_THRESHOLD ||
    interceptBase / (interceptBase + bBase) < MIN_DISTRIBUTION_AMPLITUDE_FRACTION
  ) {
    return null;
  }
  if (requireAdjustedR2 && (fit.rSquared < MIN_DISTRIBUTION_R2 || fit.adjustedRSquared === null)) {
    return null;
  }
  return {
    startIndex,
    fit,
    adjustedRSquared: fit.adjustedRSquared ?? fit.rSquared,
    interceptBase,
    rateBase,
  };
}

function selectDistributionSuffix(
  points: readonly QuantifiablePoint[],
  bBase: number,
  betaBase: number,
): DistributionCandidate | null {
  const m = points.length;
  if (m < 2) {
    return null;
  }

  let best: DistributionCandidate | null = null;
  if (m >= 3) {
    for (let start = 0; start <= m - 3; start += 1) {
      const candidate = validateDistributionFit(
        start,
        fitLogLinearRegression(points.slice(start)),
        bBase,
        betaBase,
        true,
      );
      if (!candidate) {
        continue;
      }
      if (!best) {
        best = candidate;
      } else {
        const diff = candidate.adjustedRSquared - best.adjustedRSquared;
        const currentLen = m - start;
        const bestLen = m - best.startIndex;
        if (
          diff > WINNONLIN_ADJ_R2_TOLERANCE ||
          (Math.abs(diff) <= WINNONLIN_ADJ_R2_TOLERANCE && currentLen > bestLen)
        ) {
          best = candidate;
        }
      }
    }
  }

  if (best) {
    return best;
  }

  // Fallback for sparse distribution windows: try the last 2 positive post-peak residuals
  const tailStart = m - 2;
  return validateDistributionFit(
    tailStart,
    fitLogLinearRegression(points.slice(tailStart)),
    bBase,
    betaBase,
    false,
  );
}

/**
 * Stage 1 Deterministic Double Feathering for 2-Compartment Extravascular profiles:
 * 1. Anchors terminal elimination line B·e^(-βt) on the active Terminal Phase.
 * 2. Peels post-peak, pre-terminal distribution residuals R1(t) = C_obs(t) - B·e^(-βt) -> A·e^(-αt).
 * 3. Peels early absorption residuals R2(t) = A·e^(-αt) + B·e^(-βt) - C_obs(t) -> Ia·e^(-ka·t).
 * Falls back cleanly to single-peel Extravascular Absorption Feathering when phases are monoexponential or overlap.
 */
export function computeExtravascularDoubleFeathering(
  activePoints: readonly QuantifiablePoint[],
  terminalPhase: TerminalPhaseResult,
  tMaxBase: number,
  displayUnits: DerivedDisplayUnits,
  steadyStateIntervalHours?: number | null,
): FeatheringResult {
  const fallback = () =>
    computeExtravascularFeathering(
      activePoints,
      terminalPhase,
      displayUnits,
      steadyStateIntervalHours,
    );

  if (
    activePoints.length < MIN_TWO_COMP_EXTRAVASCULAR_OBSERVATIONS ||
    terminalPhase.status !== 'valid' ||
    terminalPhase.interceptBase === null ||
    terminalPhase.slopeBase === null ||
    terminalPhase.slopeBase >= 0 ||
    terminalPhase.selectedIds.length === 0
  ) {
    return fallback();
  }

  const betaBase = -terminalPhase.slopeBase;
  const bBase = Math.exp(terminalPhase.interceptBase);
  if (!Number.isFinite(betaBase) || betaBase <= 0 || !Number.isFinite(bBase) || bBase <= 0) {
    return fallback();
  }

  const terminalIdSet = new Set(terminalPhase.selectedIds);
  const terminalPoints = activePoints.filter((pt) => terminalIdSet.has(pt.id));
  const terminalStartBase =
    terminalPoints.length > 0 ? terminalPoints[0]!.timeHours : activePoints[0]!.timeHours;

  // Step 2: Peel post-peak, pre-terminal distribution residuals R1(t) = C_obs(t) - B·e^(-βt)
  const rawDistPeeled: PeeledResidualPoint[] = [];
  const rawDistQuant: QuantifiablePoint[] = [];

  for (const pt of activePoints) {
    if (
      pt.timeHours < tMaxBase - 1e-6 ||
      pt.timeHours >= terminalStartBase ||
      terminalIdSet.has(pt.id)
    ) {
      continue;
    }
    const extrapolated = bBase * Math.exp(-betaBase * pt.timeHours);
    const residualBase = pt.concentrationBase - extrapolated;
    if (Number.isFinite(residualBase) && residualBase > RESIDUAL_NOISE_FLOOR_FRACTION * extrapolated) {
      rawDistPeeled.push({
        observationId: pt.id,
        timeBase: pt.timeHours,
        timeDisplay: displayUnits.time.fromBase(pt.timeHours),
        observedBase: pt.concentrationBase,
        extrapolatedTerminalBase: extrapolated,
        residualBase,
        residualDisplay: displayUnits.concentration.fromBase(residualBase),
        phase: 'distribution',
      });
      rawDistQuant.push({
        id: pt.id,
        timeHours: pt.timeHours,
        concentrationBase: residualBase,
        lnConcBase: Math.log(residualBase),
        terminalOverride: null,
      });
    }
  }

  if (rawDistQuant.length < 2) {
    return fallback();
  }

  // Drop points strictly before peak of R1(t) in case absorption still depresses early post-Tmax R1
  let peakR1Index = 0;
  for (let i = 1; i < rawDistQuant.length; i += 1) {
    if (rawDistQuant[i]!.concentrationBase > rawDistQuant[peakR1Index]!.concentrationBase) {
      peakR1Index = i;
    }
  }
  const decayingDistPeeled = rawDistPeeled.slice(peakR1Index);
  const decayingDistQuant = rawDistQuant.slice(peakR1Index);
  const distSelection = selectDistributionSuffix(decayingDistQuant, bBase, betaBase);
  if (!distSelection) {
    return fallback();
  }

  const distPeeledPoints = decayingDistPeeled.slice(distSelection.startIndex);
  const distIdSet = new Set(distPeeledPoints.map((pt) => pt.observationId));
  const distStartBase = distPeeledPoints[0]!.timeBase;
  const distEndBase = distPeeledPoints[distPeeledPoints.length - 1]!.timeBase;
  const aBase = distSelection.interceptBase;
  const alphaBase = distSelection.rateBase;

  // Step 3: Peel early absorption residuals R2(t) = A·e^(-αt) + B·e^(-βt) - C_obs(t)
  const collectAbsorptionPoints = (maxTimeExclusive: number, includeTMax: boolean) => {
    const peeled: PeeledResidualPoint[] = [];
    const quant: QuantifiablePoint[] = [];
    for (const pt of activePoints) {
      if (distIdSet.has(pt.id) || terminalIdSet.has(pt.id)) {
        continue;
      }
      const inWindow = includeTMax
        ? pt.timeHours <= maxTimeExclusive + 1e-6
        : pt.timeHours < maxTimeExclusive - 1e-6;
      if (!inWindow) {
        continue;
      }
      const extrapolatedBiexp =
        aBase * Math.exp(-alphaBase * pt.timeHours) + bBase * Math.exp(-betaBase * pt.timeHours);
      const residualBase = extrapolatedBiexp - pt.concentrationBase;
      if (
        Number.isFinite(residualBase) &&
        residualBase > RESIDUAL_NOISE_FLOOR_FRACTION * extrapolatedBiexp
      ) {
        peeled.push({
          observationId: pt.id,
          timeBase: pt.timeHours,
          timeDisplay: displayUnits.time.fromBase(pt.timeHours),
          observedBase: pt.concentrationBase,
          extrapolatedTerminalBase: extrapolatedBiexp,
          residualBase,
          residualDisplay: displayUnits.concentration.fromBase(residualBase),
          phase: 'absorption',
        });
        quant.push({
          id: pt.id,
          timeHours: pt.timeHours,
          concentrationBase: residualBase,
          lnConcBase: Math.log(residualBase),
          terminalOverride: null,
        });
      }
    }
    return { peeled, quant };
  };

  let absResult = collectAbsorptionPoints(distStartBase, false);
  if (absResult.quant.length < 2) {
    absResult = collectAbsorptionPoints(tMaxBase, true);
  }
  if (absResult.quant.length < 2) {
    return fallback();
  }

  const absFit = fitLogLinearRegression(absResult.quant);
  if (!absFit || !absFit.validSlope) {
    return fallback();
  }
  const kaBase = -absFit.slope;
  const iAbsBase = Math.exp(absFit.intercept);
  if (
    !Number.isFinite(kaBase) ||
    !Number.isFinite(iAbsBase) ||
    iAbsBase <= 0 ||
    kaBase <= alphaBase * MIN_ABSORPTION_TO_ALPHA_RATIO
  ) {
    return fallback();
  }

  const lastTimeBase = activePoints[activePoints.length - 1]!.timeHours;
  const absEndBase = absResult.peeled[absResult.peeled.length - 1]!.timeBase;

  const terminalLineBase: ExponentialLineBase = { intercept: bBase, rate: betaBase };
  const distributionLineBase: ExponentialLineBase = { intercept: aBase, rate: alphaBase };
  const absorptionLineBase: ExponentialLineBase = { intercept: iAbsBase, rate: kaBase };

  const terminalLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(bBase),
    rateDisplay: displayUnits.rateConstant.fromBase(betaBase),
    tStartDisplay: displayUnits.time.fromBase(0),
    tEndDisplay: displayUnits.time.fromBase(lastTimeBase),
  };
  const distributionLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(aBase),
    rateDisplay: displayUnits.rateConstant.fromBase(alphaBase),
    tStartDisplay: displayUnits.time.fromBase(0),
    tEndDisplay: displayUnits.time.fromBase(distEndBase),
  };
  const absorptionLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(iAbsBase),
    rateDisplay: displayUnits.rateConstant.fromBase(kaBase),
    tStartDisplay: displayUnits.time.fromBase(0),
    tEndDisplay: displayUnits.time.fromBase(absEndBase),
  };

  const peeledPoints: readonly PeeledResidualPoint[] = [...absResult.peeled, ...distPeeledPoints];
  const oneCompInitialBase = estimateOneCompInitial(activePoints, terminalPhase);

  return {
    status: 'valid-2comp-absorption',
    reason: null,
    terminalObservationIds: terminalPhase.selectedIds,
    terminalLineBase,
    terminalLineDisplay,
    intermediateLineBase: null,
    intermediateLineDisplay: null,
    distributionLineBase,
    distributionLineDisplay,
    absorptionLineBase,
    absorptionLineDisplay,
    peeledPoints,
    oneCompInitialBase,
    ...(steadyStateIntervalHours !== undefined ? { steadyStateIntervalHours } : {}),
    derivationTrace: buildFeatheringDerivationTrace({
      status: 'valid-2comp-absorption',
      phaseKind: 'double',
      reason: null,
      terminalObservationCount: terminalPhase.selectedIds.length,
      terminalLineDisplay,
      distributionLineDisplay,
      absorptionLineDisplay,
      peeledPoints,
      steadyStateIntervalHours,
      displayUnits,
    }),
  };
}

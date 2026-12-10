import {
  COLLAPSED_RATE_RATIO_THRESHOLD,
  MIN_THREE_COMP_IV_OBSERVATIONS,
} from '../compartmental/compartmentalTypes';
import {
  computeIvBolusFeathering,
  computeIvInfusionFeathering,
  estimateOneCompInitial,
  type ExponentialLineBase,
  type FeatheringLineDisplay,
  type FeatheringResult,
  type PeeledResidualPoint,
} from './feathering';
import { buildFeatheringDerivationTrace } from './featheringDerivationTrace';
import {
  fitLogLinearRegression,
  type QuantifiablePoint,
  type TerminalPhaseResult,
} from '../nca/terminalPhase';
import { type DerivedDisplayUnits } from '../core/types';

const R1_NOISE_FLOOR_FRACTION = 5e-3;
const R2_NOISE_FLOOR_FRACTION = 2e-2;
const MIN_INTERMEDIATE_R2 = 0.94;
const MIN_RAPID_R2 = 0.9;
const MIN_SINGLE_PEEL_CURVATURE_ERR = 0.03;
const MAX_DOUBLE_TO_SINGLE_LOG_SSE_RATIO = 0.35;
const MIN_RAPID_AMPLITUDE_FRACTION = 0.02;
const MIN_INTERMEDIATE_AMPLITUDE_FRACTION = 0.02;

interface TriExponentialSplitCandidate {
  readonly splitIndex: number;
  readonly aBase: number;
  readonly alphaBase: number;
  readonly bBase: number;
  readonly betaBase: number;
  readonly interPeeled: readonly PeeledResidualPoint[];
  readonly rapidPeeled: readonly PeeledResidualPoint[];
  readonly logSse: number;
}

function evaluateMonoexponentialR1Error(
  r1Quant: readonly QuantifiablePoint[],
): { readonly logSse: number; readonly maxRelErr: number } | null {
  const fit = fitLogLinearRegression(r1Quant);
  if (!fit || !fit.validSlope) {
    return null;
  }
  const intercept = Math.exp(fit.intercept);
  const rate = -fit.slope;
  if (!Number.isFinite(intercept) || intercept <= 0 || !Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  let logSse = 0;
  let maxRelErr = 0;
  for (const pt of r1Quant) {
    const pred = intercept * Math.exp(-rate * pt.timeHours);
    if (!(pred > 0) || !Number.isFinite(pred)) {
      return null;
    }
    const diff = pt.lnConcBase - Math.log(pred);
    logSse += diff * diff;
    const relErr = Math.abs(pt.concentrationBase - pred) / pred;
    if (relErr > maxRelErr) {
      maxRelErr = relErr;
    }
  }
  return { logSse, maxRelErr };
}

function runIvDoubleResidualPeeling(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly terminalPhase: TerminalPhaseResult;
  readonly minTimeBase: number;
  readonly lineStartBase: number;
  readonly steadyStateIntervalHours?: number | null;
  readonly displayUnits: DerivedDisplayUnits;
  readonly fallback: () => FeatheringResult;
}): FeatheringResult {
  const {
    activePoints,
    terminalPhase,
    minTimeBase,
    lineStartBase,
    steadyStateIntervalHours,
    displayUnits,
    fallback,
  } = args;

  if (
    activePoints.length < MIN_THREE_COMP_IV_OBSERVATIONS ||
    terminalPhase.status !== 'valid' ||
    terminalPhase.interceptBase === null ||
    terminalPhase.slopeBase === null ||
    terminalPhase.slopeBase >= 0 ||
    terminalPhase.selectedIds.length === 0
  ) {
    return fallback();
  }

  const gammaBase = -terminalPhase.slopeBase;
  const cBase = Math.exp(terminalPhase.interceptBase);
  if (!Number.isFinite(gammaBase) || gammaBase <= 0 || !Number.isFinite(cBase) || cBase <= 0) {
    return fallback();
  }

  const terminalIdSet = new Set(terminalPhase.selectedIds);
  const terminalPoints = activePoints.filter((pt) => terminalIdSet.has(pt.id));
  const terminalStartBase =
    terminalPoints.length > 0 ? terminalPoints[0]!.timeHours : activePoints[0]!.timeHours;

  // Step 1: First peel R1(t) = C_obs(t) - C·e^(-γt) across pre-terminal points
  const r1Peeled: PeeledResidualPoint[] = [];
  const r1Quant: QuantifiablePoint[] = [];
  const r1SourcePoints: QuantifiablePoint[] = [];

  for (const pt of activePoints) {
    if (
      pt.timeHours < minTimeBase - 1e-6 ||
      pt.timeHours >= terminalStartBase ||
      terminalIdSet.has(pt.id)
    ) {
      continue;
    }
    const extrapolatedGamma = cBase * Math.exp(-gammaBase * pt.timeHours);
    const residualBase = pt.concentrationBase - extrapolatedGamma;
    if (Number.isFinite(residualBase) && residualBase > R1_NOISE_FLOOR_FRACTION * extrapolatedGamma) {
      r1Peeled.push({
        observationId: pt.id,
        timeBase: pt.timeHours,
        timeDisplay: displayUnits.time.fromBase(pt.timeHours),
        observedBase: pt.concentrationBase,
        extrapolatedTerminalBase: extrapolatedGamma,
        residualBase,
        residualDisplay: displayUnits.concentration.fromBase(residualBase),
        phase: 'intermediate',
      });
      r1Quant.push({
        id: pt.id,
        timeHours: pt.timeHours,
        concentrationBase: residualBase,
        lnConcBase: Math.log(residualBase),
        terminalOverride: null,
      });
      r1SourcePoints.push(pt);
    }
  }

  // Need at least 2 rapid-phase points and 2 intermediate-phase points
  const m = r1Quant.length;
  if (m < 4) {
    return fallback();
  }

  const singlePeelDiag = evaluateMonoexponentialR1Error(r1Quant);
  if (singlePeelDiag && singlePeelDiag.maxRelErr < MIN_SINGLE_PEEL_CURVATURE_ERR) {
    return fallback();
  }

  // Deterministic scan over candidate split points (rapid: [0..split-1], intermediate: [split..m-1])
  let bestSplit: TriExponentialSplitCandidate | null = null;
  for (let split = 2; split <= m - 2; split += 1) {
    const interSlice = r1Quant.slice(split);
    const interFit = fitLogLinearRegression(interSlice);
    if (!interFit || !interFit.validSlope) {
      continue;
    }
    if (interSlice.length >= 3 && interFit.rSquared < MIN_INTERMEDIATE_R2) {
      continue;
    }

    const betaBase = -interFit.slope;
    const bBase = Math.exp(interFit.intercept);
    if (
      !Number.isFinite(betaBase) ||
      !Number.isFinite(bBase) ||
      bBase <= 0 ||
      betaBase <= gammaBase * COLLAPSED_RATE_RATIO_THRESHOLD
    ) {
      continue;
    }

    // Step 2: Second peel R2(t) = C_obs(t) - B·e^(-βt) - C·e^(-γt) on early points [0..split-1]
    const rapidPeeled: PeeledResidualPoint[] = [];
    const rapidQuant: QuantifiablePoint[] = [];
    for (let i = 0; i < split; i += 1) {
      const src = r1SourcePoints[i]!;
      const extrapBeta = bBase * Math.exp(-betaBase * src.timeHours);
      const extrapGamma = cBase * Math.exp(-gammaBase * src.timeHours);
      const extrapCombined = extrapBeta + extrapGamma;
      const residualBase = src.concentrationBase - extrapCombined;
      if (Number.isFinite(residualBase) && residualBase > R2_NOISE_FLOOR_FRACTION * extrapCombined) {
        rapidPeeled.push({
          observationId: src.id,
          timeBase: src.timeHours,
          timeDisplay: displayUnits.time.fromBase(src.timeHours),
          observedBase: src.concentrationBase,
          extrapolatedTerminalBase: extrapCombined,
          residualBase,
          residualDisplay: displayUnits.concentration.fromBase(residualBase),
          phase: 'distribution',
        });
        rapidQuant.push({
          id: src.id,
          timeHours: src.timeHours,
          concentrationBase: residualBase,
          lnConcBase: Math.log(residualBase),
          terminalOverride: null,
        });
      }
    }

    if (rapidQuant.length < 2) {
      continue;
    }

    const rapidFit = fitLogLinearRegression(rapidQuant);
    if (!rapidFit || !rapidFit.validSlope) {
      continue;
    }
    if (rapidQuant.length >= 3 && rapidFit.rSquared < MIN_RAPID_R2) {
      continue;
    }

    const alphaBase = -rapidFit.slope;
    const aBase = Math.exp(rapidFit.intercept);
    // Evaluate relative phase contributions at lineStartBase (t = 0 for IV Bolus, t = T_inf for IV Infusion)
    // so post-infusion extrapolation back to t = 0 does not inflate e^(α·T_inf) artificially.
    const aAtStart = aBase * Math.exp(-alphaBase * lineStartBase);
    const bAtStart = bBase * Math.exp(-betaBase * lineStartBase);
    const cAtStart = cBase * Math.exp(-gammaBase * lineStartBase);
    const totalAtStart = aAtStart + bAtStart + cAtStart;
    if (
      !Number.isFinite(alphaBase) ||
      !Number.isFinite(aBase) ||
      aBase <= 0 ||
      !(totalAtStart > 0) ||
      alphaBase <= betaBase * COLLAPSED_RATE_RATIO_THRESHOLD ||
      aAtStart / totalAtStart < MIN_RAPID_AMPLITUDE_FRACTION ||
      bAtStart / totalAtStart < MIN_INTERMEDIATE_AMPLITUDE_FRACTION
    ) {
      continue;
    }

    // Score tri-exponential residual fit in log space against R1(t)
    let logSse = 0;
    let validPreds = true;
    for (const pt of r1Quant) {
      const predR1 = aBase * Math.exp(-alphaBase * pt.timeHours) + bBase * Math.exp(-betaBase * pt.timeHours);
      if (!(predR1 > 0) || !Number.isFinite(predR1)) {
        validPreds = false;
        break;
      }
      const err = pt.lnConcBase - Math.log(predR1);
      logSse += err * err;
    }
    if (!validPreds) {
      continue;
    }

    if (singlePeelDiag && logSse >= singlePeelDiag.logSse * MAX_DOUBLE_TO_SINGLE_LOG_SSE_RATIO) {
      continue;
    }

    if (
      !bestSplit ||
      logSse < bestSplit.logSse - 1e-12 ||
      (Math.abs(logSse - bestSplit.logSse) <= 1e-12 && split < bestSplit.splitIndex)
    ) {
      bestSplit = {
        splitIndex: split,
        aBase,
        alphaBase,
        bBase,
        betaBase,
        interPeeled: r1Peeled.slice(split),
        rapidPeeled,
        logSse,
      };
    }
  }

  if (!bestSplit) {
    return fallback();
  }

  const lastTimeBase = activePoints[activePoints.length - 1]!.timeHours;
  const interEndBase = bestSplit.interPeeled[bestSplit.interPeeled.length - 1]!.timeBase;
  const rapidEndBase = bestSplit.rapidPeeled[bestSplit.rapidPeeled.length - 1]!.timeBase;

  const terminalLineBase: ExponentialLineBase = { intercept: cBase, rate: gammaBase };
  const intermediateLineBase: ExponentialLineBase = {
    intercept: bestSplit.bBase,
    rate: bestSplit.betaBase,
  };
  const distributionLineBase: ExponentialLineBase = {
    intercept: bestSplit.aBase,
    rate: bestSplit.alphaBase,
  };

  const terminalLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(cBase),
    rateDisplay: displayUnits.rateConstant.fromBase(gammaBase),
    tStartDisplay: displayUnits.time.fromBase(Math.min(lineStartBase, lastTimeBase)),
    tEndDisplay: displayUnits.time.fromBase(lastTimeBase),
  };
  const intermediateLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(bestSplit.bBase),
    rateDisplay: displayUnits.rateConstant.fromBase(bestSplit.betaBase),
    tStartDisplay: displayUnits.time.fromBase(Math.min(lineStartBase, interEndBase)),
    tEndDisplay: displayUnits.time.fromBase(interEndBase),
  };
  const distributionLineDisplay: FeatheringLineDisplay = {
    interceptDisplay: displayUnits.concentration.fromBase(bestSplit.aBase),
    rateDisplay: displayUnits.rateConstant.fromBase(bestSplit.alphaBase),
    tStartDisplay: displayUnits.time.fromBase(Math.min(lineStartBase, rapidEndBase)),
    tEndDisplay: displayUnits.time.fromBase(rapidEndBase),
  };

  const peeledPoints: readonly PeeledResidualPoint[] = [
    ...bestSplit.rapidPeeled,
    ...bestSplit.interPeeled,
  ];
  const oneCompInitialBase = estimateOneCompInitial(activePoints, terminalPhase);

  return {
    status: 'valid-3comp',
    reason: null,
    terminalObservationIds: terminalPhase.selectedIds,
    terminalLineBase,
    terminalLineDisplay,
    intermediateLineBase,
    intermediateLineDisplay,
    distributionLineBase,
    distributionLineDisplay,
    absorptionLineBase: null,
    absorptionLineDisplay: null,
    peeledPoints,
    oneCompInitialBase,
    ...(steadyStateIntervalHours !== undefined ? { steadyStateIntervalHours } : {}),
    derivationTrace: buildFeatheringDerivationTrace({
      status: 'valid-3comp',
      phaseKind: 'double-iv',
      reason: null,
      terminalObservationCount: terminalPhase.selectedIds.length,
      terminalLineDisplay,
      intermediateLineDisplay,
      distributionLineDisplay,
      peeledPoints,
      steadyStateIntervalHours,
      displayUnits,
    }),
  };
}

/**
 * Stage 1 Deterministic Double Feathering (γ → β → α) for IV Bolus profiles.
 * Falls back cleanly to single-peel 2-Comp IV Bolus Feathering when the profile is mono- or bi-exponential.
 */
export function computeIvBolusDoubleFeathering(
  activePoints: readonly QuantifiablePoint[],
  terminalPhase: TerminalPhaseResult,
  displayUnits: DerivedDisplayUnits,
  steadyStateIntervalHours?: number | null,
): FeatheringResult {
  return runIvDoubleResidualPeeling({
    activePoints,
    terminalPhase,
    minTimeBase: 0,
    lineStartBase: 0,
    steadyStateIntervalHours,
    displayUnits,
    fallback: () =>
      computeIvBolusFeathering(activePoints, terminalPhase, displayUnits, steadyStateIntervalHours),
  });
}

/**
 * Stage 1 Deterministic Double Feathering (γ → β → α) on post-infusion decay (t ≥ T_inf).
 * Falls back cleanly to single-peel 2-Comp IV Infusion Feathering when the post-infusion decay is mono- or bi-exponential.
 */
export function computeIvInfusionDoubleFeathering(
  activePoints: readonly QuantifiablePoint[],
  terminalPhase: TerminalPhaseResult,
  tInfBase: number,
  displayUnits: DerivedDisplayUnits,
  steadyStateIntervalHours?: number | null,
): FeatheringResult {
  if (!(tInfBase > 0)) {
    return computeIvInfusionFeathering(
      activePoints,
      terminalPhase,
      tInfBase,
      displayUnits,
      steadyStateIntervalHours,
    );
  }
  return runIvDoubleResidualPeeling({
    activePoints,
    terminalPhase,
    minTimeBase: tInfBase,
    lineStartBase: tInfBase,
    steadyStateIntervalHours,
    displayUnits,
    fallback: () =>
      computeIvInfusionFeathering(
        activePoints,
        terminalPhase,
        tInfBase,
        displayUnits,
        steadyStateIntervalHours,
      ),
  });
}

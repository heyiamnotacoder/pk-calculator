import { type ModelCandidateResult } from './compartmentalTypes';
import { computeIvBolusFeathering, type FeatheringResult } from './feathering';
import { fitIvBolusOneCompartment } from './ivBolusOneComp';
import { fitIvBolusTwoCompartment } from './ivBolusTwoComp';
import { normalizeProfile } from './profile';
import {
  selectTerminalPhase,
  type QuantifiablePoint,
  type TerminalPhaseResult,
} from './terminalPhase';
import {
  DEFAULT_WEIGHTING_SCHEME,
  type ConcentrationTimeProfile,
  type StructuralModelId,
  type WeightingScheme,
} from './types';

export interface IdentifyLinearIvModelsOptions {
  readonly weightingScheme?: WeightingScheme;
  readonly terminalPhase?: TerminalPhaseResult;
}

export interface ModelIdentificationResult {
  readonly weightingScheme: WeightingScheme;
  readonly observationCount: number;
  readonly terminalPhase: TerminalPhaseResult;
  readonly feathering: FeatheringResult;
  readonly candidates: readonly ModelCandidateResult[];
  readonly recommendedModelId: StructuralModelId | null;
}

function getRankingScore(candidate: ModelCandidateResult): number {
  if (candidate.status !== 'fitted' || !candidate.metrics) {
    return Number.POSITIVE_INFINITY;
  }
  return candidate.metrics.aicc ?? candidate.metrics.aic;
}

function compareCandidates(a: ModelCandidateResult, b: ModelCandidateResult): number {
  if (a.status === 'fitted' && b.status !== 'fitted') {
    return -1;
  }
  if (a.status !== 'fitted' && b.status === 'fitted') {
    return 1;
  }
  if (a.status !== 'fitted' && b.status !== 'fitted') {
    return a.parameterCount - b.parameterCount;
  }

  const aHasAicc = a.metrics?.aicc !== null && a.metrics?.aicc !== undefined;
  const bHasAicc = b.metrics?.aicc !== null && b.metrics?.aicc !== undefined;
  if (aHasAicc !== bHasAicc) {
    return aHasAicc ? -1 : 1;
  }

  const scoreDiff = getRankingScore(a) - getRankingScore(b);
  if (Math.abs(scoreDiff) > 1e-9) {
    return scoreDiff;
  }

  // Parsimony tie-breaker: prefer fewer parameters
  return a.parameterCount - b.parameterCount;
}

/**
 * Pure selector deriving the active fitted Structural Model candidate given an optional manual override.
 * Falls back cleanly to the auto-recommended model if the overridden model was skipped or unavailable.
 */
export function selectActiveModelCandidate(
  modeling: ModelIdentificationResult | null,
  override: StructuralModelId | null,
): ModelCandidateResult | null {
  if (!modeling) {
    return null;
  }
  if (override !== null) {
    const overridden = modeling.candidates.find(
      (c) => c.modelId === override && c.status === 'fitted',
    );
    if (overridden) {
      return overridden;
    }
  }
  if (modeling.recommendedModelId !== null) {
    const recommended = modeling.candidates.find(
      (c) => c.modelId === modeling.recommendedModelId && c.status === 'fitted',
    );
    if (recommended) {
      return recommended;
    }
  }
  return modeling.candidates.find((c) => c.status === 'fitted') ?? null;
}

/**
 * Two-stage deterministic Linear Compartmental Modeling & Model Identification (ADR-0002):
 * Stage 1: Closed-form Feathering anchored on the active Terminal Phase.
 * Stage 2: Deterministic weighted Levenberg–Marquardt (1/C^2 default, 1/C, 1) with Jacobian SE/%CV/95% CI,
 * AICc/BIC ranking, residual runs diagnostics, and identifiability guardrails.
 */
export function identifyLinearIvModels(
  profile: ConcentrationTimeProfile,
  options?: IdentifyLinearIvModelsOptions,
): ModelIdentificationResult {
  const normalized = normalizeProfile(profile);
  const weightingScheme: WeightingScheme =
    options?.weightingScheme ?? profile.weightingScheme ?? DEFAULT_WEIGHTING_SCHEME;
  const { displayUnits } = normalized;
  const primaryDose = normalized.dosingEvents[0]!;
  const bioavailability =
    primaryDose.bioavailability !== undefined &&
    Number.isFinite(primaryDose.bioavailability) &&
    primaryDose.bioavailability > 0
      ? primaryDose.bioavailability
      : 1;
  const effectiveDoseMg = primaryDose.amountMg * bioavailability;

  const activePoints: QuantifiablePoint[] = [];
  for (const obs of normalized.observations) {
    if (
      obs.blqDisposition === 'active' &&
      obs.concentrationBase !== null &&
      Number.isFinite(obs.concentrationBase) &&
      obs.concentrationBase > 0
    ) {
      activePoints.push({
        id: obs.id,
        timeHours: obs.timeHours,
        concentrationBase: obs.concentrationBase,
        lnConcBase: Math.log(obs.concentrationBase),
        terminalOverride: obs.flags.terminalOverride,
      });
    }
  }

  let terminalPhase = options?.terminalPhase;
  if (!terminalPhase) {
    let cMaxBase = activePoints[0]?.concentrationBase ?? 0;
    let tMaxBase = activePoints[0]?.timeHours ?? 0;
    for (const pt of activePoints) {
      if (pt.concentrationBase > cMaxBase) {
        cMaxBase = pt.concentrationBase;
        tMaxBase = pt.timeHours;
      }
    }
    terminalPhase = selectTerminalPhase(activePoints, tMaxBase, displayUnits).terminalPhase;
  }

  const feathering = computeIvBolusFeathering(activePoints, terminalPhase, displayUnits);

  const oneComp = fitIvBolusOneCompartment({
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    displayUnits,
  });

  const twoComp = fitIvBolusTwoCompartment({
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    oneCompBase: oneComp.macroBase,
    displayUnits,
  });

  const sorted = [oneComp, twoComp].sort(compareCandidates);

  // Recommend lowest-AICc identifiable candidate; fall back to lowest-AICc fitted candidate if none pass all guardrails
  const fitted = sorted.filter((c) => c.status === 'fitted');
  const recommendedCandidate =
    fitted.find((c) => c.identifiable) ?? fitted[0] ?? null;
  const recommendedModelId = recommendedCandidate?.modelId ?? null;

  const finiteAiccs = fitted
    .map((c) => c.metrics?.aicc)
    .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
  const bestAicc = finiteAiccs.length > 0 ? Math.min(...finiteAiccs) : null;

  const rankedCandidates: ModelCandidateResult[] = sorted.map((candidate, index) => {
    const isFitted = candidate.status === 'fitted';
    const deltaAicc =
      isFitted &&
      bestAicc !== null &&
      candidate.metrics?.aicc !== null &&
      candidate.metrics?.aicc !== undefined
        ? candidate.metrics.aicc - bestAicc
        : null;

    return {
      ...candidate,
      rank: isFitted ? index + 1 : null,
      recommended: candidate.modelId === recommendedModelId,
      metrics: candidate.metrics ? { ...candidate.metrics, deltaAicc } : null,
    };
  });

  return {
    weightingScheme,
    observationCount: activePoints.length,
    terminalPhase,
    feathering,
    candidates: rankedCandidates,
    recommendedModelId,
  };
}

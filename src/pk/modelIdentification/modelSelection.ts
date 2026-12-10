import { type ModelCandidateResult } from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
import { type ModelIdentificationResult } from './modelIdentification';
import { type DerivationTraceSection } from '../core/derivationTraceTypes';
import { type AdministrationRoute, type StructuralModelId } from '../core/types';
import { type NcaResult } from '../nca/ncaTypes';

function getRankingScore(candidate: ModelCandidateResult): number {
  if (candidate.status !== 'fitted' || !candidate.metrics) {
    return Number.POSITIVE_INFINITY;
  }
  return candidate.metrics.aicc ?? candidate.metrics.aic;
}

export function compareCandidates(a: ModelCandidateResult, b: ModelCandidateResult): number {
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

/** Pure selector: the active candidate's route, else Model Identification's resolved route. */
export function selectResolvedRoute(
  modeling: ModelIdentificationResult | null,
  activeCandidate: ModelCandidateResult | null,
): AdministrationRoute | null {
  return activeCandidate?.route ?? modeling?.routeInference.resolvedRoute ?? null;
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
 * Pure selector deriving whether the user is actively viewing a manual Structural Model override
 * (as opposed to the auto-recommended model).
 */
export function isManualModelOverride(
  modeling: ModelIdentificationResult | null,
  activeCandidate: ModelCandidateResult | null,
  modelOverride: StructuralModelId | null,
): boolean {
  return (
    modelOverride !== null &&
    activeCandidate?.modelId === modelOverride &&
    modelOverride !== modeling?.recommendedModelId
  );
}

/** Pure selector returning the Feathering result corresponding to the active candidate's route. */
export function selectActiveFeathering(
  modeling: ModelIdentificationResult | null,
  activeCandidate: ModelCandidateResult | null,
): FeatheringResult | null {
  if (!modeling) {
    return null;
  }
  if (activeCandidate) {
    return modeling.featheringByRoute[activeCandidate.route] ?? modeling.feathering;
  }
  return modeling.feathering;
}

/**
 * Every Derivation Trace section for one profile analysis, in reading order: NCA, then the
 * active route's Feathering, Structural Model identification, and the active candidate's fit.
 */
export function collectProfileDerivationTraceSections(
  nca: NcaResult,
  { modeling, activeCandidate }: {
    readonly modeling: ModelIdentificationResult | null;
    readonly activeCandidate: ModelCandidateResult | null;
  },
): DerivationTraceSection[] {
  const activeFeathering = selectActiveFeathering(modeling, activeCandidate);
  return [
    ...nca.derivationTrace.sections,
    ...(activeFeathering ? activeFeathering.derivationTrace.sections : []),
    ...(modeling ? modeling.derivationTrace.sections : []),
    ...(activeCandidate ? activeCandidate.derivationTrace.sections : []),
  ];
}

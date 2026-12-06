import { type ModelCandidateResult } from './compartmentalTypes';
import { fitExtravascularOneCompartment } from './extravascularOneComp';
import {
  computeExtravascularFeathering,
  computeIvBolusFeathering,
  computeIvInfusionFeathering,
  type FeatheringResult,
} from './feathering';
import { fitIvBolusOneCompartment } from './ivBolusOneComp';
import { fitIvBolusTwoCompartment } from './ivBolusTwoComp';
import { fitIvInfusionOneCompartment } from './ivInfusionOneComp';
import { fitIvInfusionTwoCompartment } from './ivInfusionTwoComp';
import { normalizeProfile } from './profile';
import {
  buildRouteRationale,
  estimateInfusionDurationBase,
  getCandidateRoutesForProfile,
  summarizeTrajectoryPeak,
  type TrajectoryShape,
} from './routeInference';
import {
  extractQuantifiablePoints,
  selectTerminalPhase,
  type TerminalPhaseResult,
} from './terminalPhase';
import {
  DEFAULT_WEIGHTING_SCHEME,
  type AdministrationRoute,
  type ConcentrationTimeProfile,
  type StructuralModelId,
  type WeightingScheme,
} from './types';

export interface IdentifyModelsOptions {
  readonly weightingScheme?: WeightingScheme;
  readonly terminalPhase?: TerminalPhaseResult;
  readonly routeOverride?: AdministrationRoute;
  readonly infusionDurationHours?: number;
  readonly flipFlop?: boolean;
}

export type IdentifyLinearIvModelsOptions = IdentifyModelsOptions;

export interface RouteInferenceSummary {
  readonly mode: 'auto' | 'manual';
  readonly trajectoryShape: TrajectoryShape;
  readonly tFirstBase: number;
  readonly tFirstDisplay: number;
  readonly tMaxBase: number;
  readonly tMaxDisplay: number;
  readonly candidateRoutes: readonly AdministrationRoute[];
  readonly resolvedRoute: AdministrationRoute;
  readonly rationale: string;
  readonly autoInfusionDurationBase: number | null;
  readonly autoInfusionDurationDisplay: number | null;
  readonly effectiveInfusionDurationBase: number | null;
  readonly effectiveInfusionDurationDisplay: number | null;
  readonly infusionDurationMode: 'auto' | 'manual' | null;
  readonly bioavailability: number | null;
  readonly flipFlopMode: boolean;
}

export interface ModelIdentificationResult {
  readonly weightingScheme: WeightingScheme;
  readonly observationCount: number;
  readonly routeInference: RouteInferenceSummary;
  readonly terminalPhase: TerminalPhaseResult;
  readonly feathering: FeatheringResult;
  readonly featheringByRoute: Readonly<Partial<Record<AdministrationRoute, FeatheringResult>>>;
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
 * Joint Administration Route & Structural Model Identification (ADR-0002):
 * Infers route from curve trajectory (Tmax = t_first -> IV Bolus; Tmax > t_first -> competing
 * IV Infusion & Extravascular), auto-estimates T_inf from the peak/cusp, runs Stage 1 Feathering
 * and Stage 2 deterministic weighted Levenberg–Marquardt, and ranks candidates by AICc.
 */
export function identifyModels(
  profile: ConcentrationTimeProfile,
  options?: IdentifyModelsOptions,
): ModelIdentificationResult {
  const normalized = normalizeProfile(profile);
  const weightingScheme: WeightingScheme =
    options?.weightingScheme ?? profile.weightingScheme ?? DEFAULT_WEIGHTING_SCHEME;
  const { displayUnits } = normalized;
  const primaryDose = normalized.dosingEvents[0]!;
  const activePoints = extractQuantifiablePoints(normalized.observations);
  const peak = summarizeTrajectoryPeak(activePoints);

  const terminalPhase =
    options?.terminalPhase ??
    selectTerminalPhase(activePoints, peak.tMaxBase, displayUnits).terminalPhase;

  const manualRoute = options?.routeOverride ?? primaryDose.route ?? null;
  const rawManualInfusion =
    options?.infusionDurationHours !== undefined
      ? options.infusionDurationHours
      : primaryDose.infusionDurationHours;
  const manualInfusionBase =
    rawManualInfusion !== undefined && Number.isFinite(rawManualInfusion) && rawManualInfusion > 0
      ? rawManualInfusion
      : null;

  const bioavailability =
    primaryDose.bioavailability !== undefined &&
    Number.isFinite(primaryDose.bioavailability) &&
    primaryDose.bioavailability > 0 &&
    primaryDose.bioavailability <= 1
      ? primaryDose.bioavailability
      : null;

  const implicitRouteFromParams: AdministrationRoute | null =
    manualRoute !== null
      ? manualRoute
      : manualInfusionBase !== null
        ? 'iv-infusion'
        : bioavailability !== null
          ? 'extravascular'
          : null;
  const routeMode: 'auto' | 'manual' = manualRoute !== null ? 'manual' : 'auto';
  const candidateRoutes = getCandidateRoutesForProfile(
    peak.trajectoryShape,
    implicitRouteFromParams,
  );

  const flipFlopMode = options?.flipFlop ?? false;

  const evaluatesInfusion = candidateRoutes.includes('iv-infusion');
  const autoInfusionDurationBase = evaluatesInfusion
    ? estimateInfusionDurationBase({
        activePoints,
        peak,
        terminalPhase,
        weightingScheme,
      })
    : null;
  const effectiveInfusionDurationBase = evaluatesInfusion
    ? (manualInfusionBase ?? autoInfusionDurationBase)
    : null;
  const infusionDurationMode: 'auto' | 'manual' | null = evaluatesInfusion
    ? manualInfusionBase !== null
      ? 'manual'
      : 'auto'
    : null;

  const featheringByRoute: Partial<Record<AdministrationRoute, FeatheringResult>> = {};
  const rawCandidates: ModelCandidateResult[] = [];

  if (candidateRoutes.includes('iv-bolus')) {
    const ivBolusFeathering = computeIvBolusFeathering(activePoints, terminalPhase, displayUnits);
    featheringByRoute['iv-bolus'] = ivBolusFeathering;

    const oneComp = fitIvBolusOneCompartment({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      weightingScheme,
      feathering: ivBolusFeathering,
      displayUnits,
    });
    const twoComp = fitIvBolusTwoCompartment({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      weightingScheme,
      feathering: ivBolusFeathering,
      oneCompBase: oneComp.macroBase,
      displayUnits,
    });
    rawCandidates.push(oneComp, twoComp);
  }

  if (evaluatesInfusion && effectiveInfusionDurationBase !== null) {
    const ivInfusionFeathering = computeIvInfusionFeathering(
      activePoints,
      terminalPhase,
      effectiveInfusionDurationBase,
      displayUnits,
    );
    featheringByRoute['iv-infusion'] = ivInfusionFeathering;

    const tInfAutoEstimated = infusionDurationMode === 'auto';
    const oneCompInf = fitIvInfusionOneCompartment({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      tInfBase: effectiveInfusionDurationBase,
      tInfAutoEstimated,
      weightingScheme,
      feathering: ivInfusionFeathering,
      displayUnits,
    });
    const twoCompInf = fitIvInfusionTwoCompartment({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      tInfBase: effectiveInfusionDurationBase,
      tInfAutoEstimated,
      weightingScheme,
      feathering: ivInfusionFeathering,
      oneCompBase: oneCompInf.macroBase,
      displayUnits,
    });
    rawCandidates.push(oneCompInf, twoCompInf);
  }

  if (candidateRoutes.includes('extravascular')) {
    const evFeathering = computeExtravascularFeathering(activePoints, terminalPhase, displayUnits);
    featheringByRoute.extravascular = evFeathering;

    const oneCompEv = fitExtravascularOneCompartment({
      activePoints,
      doseMg: primaryDose.amountMg,
      bioavailability,
      flipFlop: flipFlopMode,
      weightingScheme,
      feathering: evFeathering,
      displayUnits,
    });
    rawCandidates.push(oneCompEv);
  }

  const sorted = [...rawCandidates].sort(compareCandidates);
  const fitted = sorted.filter((c) => c.status === 'fitted');
  const recommendedCandidate = fitted.find((c) => c.identifiable) ?? fitted[0] ?? null;
  const recommendedModelId = recommendedCandidate?.modelId ?? null;

  const resolvedRoute: AdministrationRoute =
    manualRoute ?? recommendedCandidate?.route ?? candidateRoutes[0]!;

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
      metrics: candidate.metrics ? { ...candidate.metrics, deltaAicc } : null,
    };
  });

  const tFirstDisplay = displayUnits.time.fromBase(peak.tFirstBase);
  const tMaxDisplay = displayUnits.time.fromBase(peak.tMaxBase);

  const defaultFeathering =
    featheringByRoute[resolvedRoute] ??
    Object.values(featheringByRoute)[0] ??
    computeIvBolusFeathering(activePoints, terminalPhase, displayUnits);

  return {
    weightingScheme,
    observationCount: activePoints.length,
    routeInference: {
      mode: routeMode,
      trajectoryShape: peak.trajectoryShape,
      tFirstBase: peak.tFirstBase,
      tFirstDisplay,
      tMaxBase: peak.tMaxBase,
      tMaxDisplay,
      candidateRoutes,
      resolvedRoute,
      rationale: buildRouteRationale({
        mode: routeMode,
        trajectoryShape: peak.trajectoryShape,
        resolvedRoute,
        tFirstDisplay,
        tMaxDisplay,
        timeUnit: displayUnits.time.label,
      }),
      autoInfusionDurationBase,
      autoInfusionDurationDisplay:
        autoInfusionDurationBase !== null
          ? displayUnits.time.fromBase(autoInfusionDurationBase)
          : null,
      effectiveInfusionDurationBase,
      effectiveInfusionDurationDisplay:
        effectiveInfusionDurationBase !== null
          ? displayUnits.time.fromBase(effectiveInfusionDurationBase)
          : null,
      infusionDurationMode,
      bioavailability,
      flipFlopMode,
    },
    terminalPhase,
    feathering: defaultFeathering,
    featheringByRoute,
    candidates: rankedCandidates,
    recommendedModelId,
  };
}

/** Backwards-compatible alias for identifyModels. */
export const identifyLinearIvModels = identifyModels;

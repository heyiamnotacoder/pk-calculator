import { getCandidateMacroBase, type ModelCandidateResult } from './compartmentalTypes';
import {
  analyzeSemiLogCurvature,
  type SemiLogCurvatureDiagnostic,
} from './curvatureDiagnostic';
import { type DerivationTrace } from './derivationTraceTypes';
import { evaluateExtravascularCandidates } from './extravascularEvaluation';
import { buildModelIdentificationDerivationTrace } from './modelIdDerivationTrace';
import {
  computeIvBolusFeathering,
  type FeatheringResult,
} from './feathering';
import { fitIvBolusOneCompartment } from './ivBolusOneComp';
import { fitIvBolusThreeCompartment } from './ivBolusThreeComp';
import { fitIvBolusTwoCompartment } from './ivBolusTwoComp';
import {
  computeIvBolusDoubleFeathering,
  computeIvInfusionDoubleFeathering,
} from './ivDoubleFeathering';
import { fitIvInfusionOneCompartment } from './ivInfusionOneComp';
import { fitIvInfusionThreeCompartment } from './ivInfusionThreeComp';
import { fitIvInfusionTwoCompartment } from './ivInfusionTwoComp';
import {
  buildNotApplicableLagSummary,
  type LagTimeEvaluationSummary,
} from './lagTimeDetection';
import {
  fitIvBolusMichaelisMenten,
  fitIvInfusionMichaelisMenten,
} from './michaelisMentenIvFitters';
import {
  compareCandidates,
  isManualModelOverride,
  selectActiveFeathering,
  selectActiveModelCandidate,
} from './modelSelection';

export { isManualModelOverride, selectActiveFeathering, selectActiveModelCandidate };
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
  DEFAULT_LAG_TIME_MODE,
  DEFAULT_WEIGHTING_SCHEME,
  resolveValidBioavailability,
  resolveValidInfusionDuration,
  type AdministrationRoute,
  type ConcentrationTimeProfile,
  type LagTimeMode,
  type StructuralModelId,
  type WeightingScheme,
} from './types';

export interface IdentifyModelsOptions {
  readonly weightingScheme?: WeightingScheme;
  readonly terminalPhase?: TerminalPhaseResult;
  readonly routeOverride?: AdministrationRoute;
  readonly infusionDurationHours?: number;
  readonly flipFlop?: boolean;
  readonly lagTimeMode?: LagTimeMode;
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
  readonly lagTime: LagTimeEvaluationSummary;
  readonly curvature: SemiLogCurvatureDiagnostic;
  readonly terminalPhase: TerminalPhaseResult;
  readonly feathering: FeatheringResult;
  readonly featheringByRoute: Readonly<Partial<Record<AdministrationRoute, FeatheringResult>>>;
  readonly candidates: readonly ModelCandidateResult[];
  readonly recommendedModelId: StructuralModelId | null;
  readonly derivationTrace: DerivationTrace;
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
  const manualInfusionBase = resolveValidInfusionDuration(
    options?.infusionDurationHours !== undefined
      ? options.infusionDurationHours
      : primaryDose.infusionDurationHours,
  );
  const bioavailability = resolveValidBioavailability(primaryDose.bioavailability);

  const routeMode: 'auto' | 'manual' = manualRoute !== null ? 'manual' : 'auto';
  const candidateRoutes = getCandidateRoutesForProfile(peak.trajectoryShape, manualRoute);

  const flipFlopMode = options?.flipFlop ?? false;
  const lagTimeMode: LagTimeMode =
    options?.lagTimeMode ?? profile.lagTimeMode ?? DEFAULT_LAG_TIME_MODE;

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
    const ivBolusFeathering = computeIvBolusDoubleFeathering(
      activePoints,
      terminalPhase,
      displayUnits,
    );
    featheringByRoute['iv-bolus'] = ivBolusFeathering;

    const oneComp = fitIvBolusOneCompartment({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      weightingScheme,
      feathering: ivBolusFeathering,
      displayUnits,
    });
    const oneCompBase = getCandidateMacroBase(oneComp);
    const twoComp = fitIvBolusTwoCompartment({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      weightingScheme,
      feathering: ivBolusFeathering,
      oneCompBase,
      displayUnits,
    });
    const threeComp = fitIvBolusThreeCompartment({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      weightingScheme,
      feathering: ivBolusFeathering,
      oneCompBase,
      twoCompBase: getCandidateMacroBase(twoComp),
      displayUnits,
    });
    const mmBolus = fitIvBolusMichaelisMenten({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      weightingScheme,
      feathering: ivBolusFeathering,
      displayUnits,
    });
    rawCandidates.push(oneComp, twoComp, threeComp, mmBolus);
  }

  if (evaluatesInfusion && effectiveInfusionDurationBase !== null) {
    const ivInfusionFeathering = computeIvInfusionDoubleFeathering(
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
    const oneCompInfBase = getCandidateMacroBase(oneCompInf);
    const twoCompInf = fitIvInfusionTwoCompartment({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      tInfBase: effectiveInfusionDurationBase,
      tInfAutoEstimated,
      weightingScheme,
      feathering: ivInfusionFeathering,
      oneCompBase: oneCompInfBase,
      displayUnits,
    });
    const threeCompInf = fitIvInfusionThreeCompartment({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      tInfBase: effectiveInfusionDurationBase,
      tInfAutoEstimated,
      weightingScheme,
      feathering: ivInfusionFeathering,
      oneCompBase: oneCompInfBase,
      twoCompBase: getCandidateMacroBase(twoCompInf),
      displayUnits,
    });
    const mmInf = fitIvInfusionMichaelisMenten({
      activePoints,
      effectiveDoseMg: primaryDose.amountMg,
      tInfBase: effectiveInfusionDurationBase,
      tInfAutoEstimated,
      weightingScheme,
      feathering: ivInfusionFeathering,
      displayUnits,
    });
    rawCandidates.push(oneCompInf, twoCompInf, threeCompInf, mmInf);
  }

  let lagTime: LagTimeEvaluationSummary = buildNotApplicableLagSummary(lagTimeMode);
  if (candidateRoutes.includes('extravascular')) {
    const evResult = evaluateExtravascularCandidates({
      normalizedObservations: normalized.observations,
      doseTimeHours: primaryDose.timeHours,
      doseMg: primaryDose.amountMg,
      bioavailability,
      flipFlopMode,
      lagTimeMode,
      weightingScheme,
      activePoints,
      peak,
      terminalPhase,
      displayUnits,
    });
    featheringByRoute.extravascular = evResult.feathering;
    lagTime = evResult.lagTime;
    rawCandidates.push(...evResult.candidates);
  }

  const sorted = [...rawCandidates].sort(compareCandidates);
  const fitted = sorted.filter((c) => c.status === 'fitted');
  const recommendedCandidate = fitted.find((c) => c.identifiable) ?? fitted[0] ?? null;
  const recommendedModelId = recommendedCandidate?.modelId ?? null;

  const resolvedRoute: AdministrationRoute =
    manualRoute ?? recommendedCandidate?.route ?? candidateRoutes[0]!;
  const curvature = analyzeSemiLogCurvature({
    activePoints,
    peak,
    resolvedRoute,
    displayUnits,
  });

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

  const routeInference: RouteInferenceSummary = {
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
  };

  const derivationTrace = buildModelIdentificationDerivationTrace({
    weightingScheme,
    observationCount: activePoints.length,
    routeInference,
    lagTime,
    curvature,
    candidates: rankedCandidates,
    recommendedModelId,
    displayUnits,
  });

  return {
    weightingScheme,
    observationCount: activePoints.length,
    routeInference,
    lagTime,
    curvature,
    terminalPhase,
    feathering: defaultFeathering,
    featheringByRoute,
    candidates: rankedCandidates,
    recommendedModelId,
    derivationTrace,
  };
}

/** Backwards-compatible alias for identifyModels. */
export const identifyLinearIvModels = identifyModels;

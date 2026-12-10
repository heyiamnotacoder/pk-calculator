import { getCandidateLagTimeBase, type ModelCandidateResult } from '../compartmental/compartmentalTypes';
import { fitExtravascularOneCompartment } from '../extravascular/extravascularOneComp';
import { fitExtravascularOneCompartmentWithLag } from '../extravascular/extravascularOneCompLag';
import { fitExtravascularTwoCompartment } from '../extravascular/extravascularTwoComp';
import { fitExtravascularTwoCompartmentWithLag } from '../extravascular/extravascularTwoCompLag';
import { type FeatheringResult } from '../feathering/feathering';
import {
  buildMultiDoseSkippedMmCandidate,
  isMichaelisMentenSupportedRegimen,
} from './ivEvaluation';
import { computeLinearStage1 } from '../feathering/linearStage1';
import {
  buildExtravascularLagSummary,
  findLeadingPostDoseBlqInfo,
  hasDelayedRisingOnsetEvidence,
  selectDelayedOnsetProbeBaseline,
  type LagTimeEvaluationSummary,
} from './lagTimeDetection';
import { fitExtravascularMichaelisMenten } from '../michaelisMenten/michaelisMentenExtravascularFitter';
import { fitExtravascularMichaelisMentenWithLag } from '../michaelisMenten/michaelisMentenExtravascularLagFitter';
import { computeObservationWeight } from '../fitting/modelDiagnostics';
import { type PeakSummary } from '../profile/trajectoryPeak';
import { type QuantifiablePoint, type TerminalPhaseResult } from '../nca/terminalPhase';
import {
  getRegimenSteadyStateInterval,
  type LinearDosingRegimen,
} from '../kinetics/dosingRegimen';
import {
  type DerivedDisplayUnits,
  type LagTimeMode,
  type NormalizedObservation,
  type StructuralModelId,
  type WeightingScheme,
} from '../core/types';

export interface EvaluateExtravascularResult {
  readonly feathering: FeatheringResult;
  readonly candidates: readonly ModelCandidateResult[];
  readonly lagTime: LagTimeEvaluationSummary;
}

type LagVariantId =
  | '1comp-extravascular-tlag'
  | '2comp-extravascular-tlag'
  | '1comp-mm-extravascular-tlag';

const BASELINE_TO_LAG_ID: Readonly<Partial<Record<StructuralModelId, LagVariantId>>> = {
  '1comp-extravascular': '1comp-extravascular-tlag',
  '2comp-extravascular': '2comp-extravascular-tlag',
  '1comp-mm-extravascular': '1comp-mm-extravascular-tlag',
};

/**
 * Evaluate baseline (t_lag = 0) Extravascular candidates and conditionally activate
 * +t_lag variants per ADR-0007 (auto onset-delay screening or manual include/exclude override).
 */
export function evaluateExtravascularCandidates(args: {
  readonly normalizedObservations: readonly NormalizedObservation[];
  readonly doseTimeHours: number;
  readonly doseMg: number;
  readonly bioavailability: number | null;
  readonly flipFlopMode: boolean;
  readonly lagTimeMode: LagTimeMode;
  readonly weightingScheme: WeightingScheme;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly peak: PeakSummary;
  readonly terminalPhase: TerminalPhaseResult;
  readonly regimen: LinearDosingRegimen;
  readonly displayUnits: DerivedDisplayUnits;
}): EvaluateExtravascularResult {
  const {
    normalizedObservations,
    doseTimeHours,
    doseMg,
    bioavailability,
    flipFlopMode,
    lagTimeMode,
    weightingScheme,
    activePoints,
    peak,
    terminalPhase,
    regimen,
    displayUnits,
  } = args;

  const steadyStateIntervalHours = getRegimenSteadyStateInterval(regimen);
  const apparentParameters = bioavailability === null;

  const feathering = computeLinearStage1({
    route: 'extravascular',
    regimen,
    activePoints,
    terminalPhase,
    tMaxBase: peak.tMaxBase,
    flipFlop: flipFlopMode,
    weightingScheme,
    displayUnits,
  });

  const oneCompEv = fitExtravascularOneCompartment({
    activePoints,
    doseMg,
    bioavailability,
    flipFlop: flipFlopMode,
    weightingScheme,
    feathering,
    regimen,
    displayUnits,
  });
  const twoCompEv = fitExtravascularTwoCompartment({
    activePoints,
    doseMg,
    bioavailability,
    flipFlop: flipFlopMode,
    weightingScheme,
    feathering,
    regimen,
    displayUnits,
  });
  const mmEv = !isMichaelisMentenSupportedRegimen(regimen)
    ? buildMultiDoseSkippedMmCandidate({
        regimen,
        modelId: '1comp-mm-extravascular',
        route: 'extravascular',
        label: '1-Compartment Michaelis–Menten (Extravascular)',
        shortLabel: '1-Comp MM (Extravascular)',
        parameterCount: 4,
        apparentParameters,
      })
    : fitExtravascularMichaelisMenten({
        activePoints,
        doseMg,
        bioavailability,
        peak,
        weightingScheme,
        feathering,
        displayUnits,
      });

  const baselineCandidates: readonly ModelCandidateResult[] = [oneCompEv, twoCompEv, mmEv];
  const tFirstQuantBase = peak.tFirstBase;
  const leadingBlq = findLeadingPostDoseBlqInfo(
    normalizedObservations,
    doseTimeHours,
    tFirstQuantBase,
  );

  const fitLagCandidate = (
    lagId: LagVariantId,
    lagTimeRationale: string,
    hintTLagBase: number | null,
  ): ModelCandidateResult => {
    const shared = {
      activePoints,
      doseMg,
      bioavailability,
      weightingScheme,
      lastLeadingBlqTimeBase: leadingBlq.lastBlqTimeBase,
      lagTimeRationale,
      displayUnits,
    };
    if (lagId === '1comp-extravascular-tlag') {
      return fitExtravascularOneCompartmentWithLag({
        ...shared,
        regimen,
        flipFlop: flipFlopMode,
        feathering,
      });
    }
    if (lagId === '2comp-extravascular-tlag') {
      return fitExtravascularTwoCompartmentWithLag({
        ...shared,
        regimen,
        flipFlop: flipFlopMode,
        terminalPhase,
        stage1Feathering: feathering,
        hintTLagBase,
      });
    }
    if (!isMichaelisMentenSupportedRegimen(regimen)) {
      return buildMultiDoseSkippedMmCandidate({
        regimen,
        modelId: '1comp-mm-extravascular-tlag',
        route: 'extravascular',
        label: '1-Compartment Michaelis–Menten (Extravascular + t_lag)',
        shortLabel: '1-Comp MM (+t_lag)',
        parameterCount: 5,
        apparentParameters,
      });
    }
    return fitExtravascularMichaelisMentenWithLag({
      ...shared,
      peak,
      feathering,
      hintTLagBase,
    });
  };

  let delayedRisingDetected = false;
  const cachedLagFits = new Map<LagVariantId, ModelCandidateResult>();

  if (lagTimeMode === 'auto' && leadingBlq.count === 0) {
    const sqrtWeights = activePoints.map((pt) =>
      Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
    );
    const probeBaseline = selectDelayedOnsetProbeBaseline({
      activePoints,
      peak,
      sqrtWeights,
      baselineCandidates,
      steadyStateIntervalHours,
    });
    if (probeBaseline) {
      const previewRationale = buildExtravascularLagSummary({
        mode: 'auto',
        leadingBlq,
        delayedRisingDetected: true,
        tFirstQuantBase,
        tMaxBase: peak.tMaxBase,
        steadyStateIntervalHours,
        displayUnits,
      }).rationale;

      const primaryLagId = BASELINE_TO_LAG_ID[probeBaseline.modelId] ?? '1comp-extravascular-tlag';
      const primaryProbe = fitLagCandidate(primaryLagId, previewRationale, null);
      if (
        hasDelayedRisingOnsetEvidence({
          probeCandidate: primaryProbe,
          matchedBaseline: probeBaseline,
          peak,
          steadyStateIntervalHours,
        })
      ) {
        delayedRisingDetected = true;
        cachedLagFits.set(primaryLagId, primaryProbe);
      } else if (primaryLagId !== '1comp-extravascular-tlag') {
        // Fallback to parsimonious 1-Comp +t_lag probe when a higher-order baseline did not trigger
        const fallbackProbe = fitLagCandidate('1comp-extravascular-tlag', previewRationale, null);
        if (
          hasDelayedRisingOnsetEvidence({
            probeCandidate: fallbackProbe,
            matchedBaseline: oneCompEv,
            peak,
            steadyStateIntervalHours,
          })
        ) {
          delayedRisingDetected = true;
          cachedLagFits.set('1comp-extravascular-tlag', fallbackProbe);
        }
      }
    }
  }

  const lagTime = buildExtravascularLagSummary({
    mode: lagTimeMode,
    leadingBlq,
    delayedRisingDetected,
    tFirstQuantBase,
    tMaxBase: peak.tMaxBase,
    steadyStateIntervalHours,
    displayUnits,
  });

  if (!lagTime.candidatesActivated) {
    return {
      feathering,
      candidates: baselineCandidates,
      lagTime,
    };
  }

  const oneCompEvLag =
    cachedLagFits.get('1comp-extravascular-tlag') ??
    fitLagCandidate('1comp-extravascular-tlag', lagTime.rationale, null);

  const hintTLagBase =
    getCandidateLagTimeBase(cachedLagFits.get('2comp-extravascular-tlag') ?? null) ??
    getCandidateLagTimeBase(cachedLagFits.get('1comp-mm-extravascular-tlag') ?? null) ??
    getCandidateLagTimeBase(oneCompEvLag);

  const twoCompEvLag =
    cachedLagFits.get('2comp-extravascular-tlag') ??
    fitLagCandidate('2comp-extravascular-tlag', lagTime.rationale, hintTLagBase);

  const mmEvLag =
    cachedLagFits.get('1comp-mm-extravascular-tlag') ??
    fitLagCandidate('1comp-mm-extravascular-tlag', lagTime.rationale, hintTLagBase);

  return {
    feathering,
    candidates: [...baselineCandidates, oneCompEvLag, twoCompEvLag, mmEvLag],
    lagTime,
  };
}

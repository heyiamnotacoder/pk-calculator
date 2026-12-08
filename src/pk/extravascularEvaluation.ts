import {
  getCandidateLagTimeBase,
  type ModelCandidateResult,
} from './compartmentalTypes';
import { computeExtravascularDoubleFeathering } from './doubleFeathering';
import { fitExtravascularOneCompartment } from './extravascularOneComp';
import { fitExtravascularOneCompartmentWithLag } from './extravascularOneCompLag';
import { fitExtravascularTwoCompartment } from './extravascularTwoComp';
import { fitExtravascularTwoCompartmentWithLag } from './extravascularTwoCompLag';
import { type FeatheringResult } from './feathering';
import {
  buildExtravascularLagSummary,
  findLeadingPostDoseBlqInfo,
  hasDelayedRisingOnsetEvidence,
  selectDelayedOnsetProbeBaseline,
  type LagTimeEvaluationSummary,
} from './lagTimeDetection';
import { fitExtravascularMichaelisMenten } from './michaelisMentenExtravascularFitter';
import { fitExtravascularMichaelisMentenWithLag } from './michaelisMentenExtravascularLagFitter';
import { computeObservationWeight } from './modelDiagnostics';
import { type PeakSummary } from './routeInference';
import { type QuantifiablePoint, type TerminalPhaseResult } from './terminalPhase';
import {
  type DerivedDisplayUnits,
  type LagTimeMode,
  type NormalizedObservation,
  type WeightingScheme,
} from './types';

export interface EvaluateExtravascularResult {
  readonly feathering: FeatheringResult;
  readonly candidates: readonly ModelCandidateResult[];
  readonly lagTime: LagTimeEvaluationSummary;
}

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
    displayUnits,
  } = args;

  const feathering = computeExtravascularDoubleFeathering(
    activePoints,
    terminalPhase,
    peak.tMaxBase,
    displayUnits,
  );

  const oneCompEv = fitExtravascularOneCompartment({
    activePoints,
    doseMg,
    bioavailability,
    flipFlop: flipFlopMode,
    weightingScheme,
    feathering,
    displayUnits,
  });
  const twoCompEv = fitExtravascularTwoCompartment({
    activePoints,
    doseMg,
    bioavailability,
    flipFlop: flipFlopMode,
    weightingScheme,
    feathering,
    displayUnits,
  });
  const mmEv = fitExtravascularMichaelisMenten({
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

  let delayedRisingDetected = false;
  let reusableOneCompLag: ModelCandidateResult | null = null;
  let reusableTwoCompLag: ModelCandidateResult | null = null;
  let reusableMmLag: ModelCandidateResult | null = null;

  if (lagTimeMode === 'auto' && leadingBlq.count === 0) {
    const sqrtWeights = activePoints.map((pt) =>
      Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
    );
    const probeBaseline = selectDelayedOnsetProbeBaseline({
      activePoints,
      peak,
      sqrtWeights,
      baselineCandidates,
    });
    if (probeBaseline) {
      const delayedSummaryPreview = buildExtravascularLagSummary({
        mode: 'auto',
        leadingBlq,
        delayedRisingDetected: true,
        tFirstQuantBase,
        displayUnits,
      });

      let probe: ModelCandidateResult;
      if (probeBaseline.modelId === '2comp-extravascular') {
        probe = fitExtravascularTwoCompartmentWithLag({
          activePoints,
          doseMg,
          bioavailability,
          flipFlop: flipFlopMode,
          weightingScheme,
          terminalPhase,
          lastLeadingBlqTimeBase: null,
          hintTLagBase: null,
          lagTimeRationale: delayedSummaryPreview.rationale,
          displayUnits,
        });
      } else if (probeBaseline.modelId === '1comp-mm-extravascular') {
        probe = fitExtravascularMichaelisMentenWithLag({
          activePoints,
          doseMg,
          bioavailability,
          peak,
          weightingScheme,
          feathering,
          lastLeadingBlqTimeBase: null,
          hintTLagBase: null,
          lagTimeRationale: delayedSummaryPreview.rationale,
          displayUnits,
        });
      } else {
        probe = fitExtravascularOneCompartmentWithLag({
          activePoints,
          doseMg,
          bioavailability,
          flipFlop: flipFlopMode,
          weightingScheme,
          feathering,
          lastLeadingBlqTimeBase: null,
          lagTimeRationale: delayedSummaryPreview.rationale,
          displayUnits,
        });
      }

      // If higher-order +t_lag was skipped due to n < k+1, fall back to probing 1-Comp +t_lag
      let matchedBaseline = probeBaseline;
      if (probe.status !== 'fitted' && probeBaseline.modelId !== '1comp-extravascular') {
        matchedBaseline = oneCompEv;
        probe = fitExtravascularOneCompartmentWithLag({
          activePoints,
          doseMg,
          bioavailability,
          flipFlop: flipFlopMode,
          weightingScheme,
          feathering,
          lastLeadingBlqTimeBase: null,
          lagTimeRationale: delayedSummaryPreview.rationale,
          displayUnits,
        });
      }

      if (hasDelayedRisingOnsetEvidence({ probeCandidate: probe, matchedBaseline, peak })) {
        delayedRisingDetected = true;
        if (probe.modelId === '1comp-extravascular-tlag') {
          reusableOneCompLag = probe;
        } else if (probe.modelId === '2comp-extravascular-tlag') {
          reusableTwoCompLag = probe;
        } else if (probe.modelId === '1comp-mm-extravascular-tlag') {
          reusableMmLag = probe;
        }
      }
    }
  }

  const lagTime = buildExtravascularLagSummary({
    mode: lagTimeMode,
    leadingBlq,
    delayedRisingDetected,
    tFirstQuantBase,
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
    reusableOneCompLag ??
    fitExtravascularOneCompartmentWithLag({
      activePoints,
      doseMg,
      bioavailability,
      flipFlop: flipFlopMode,
      weightingScheme,
      feathering,
      lastLeadingBlqTimeBase: leadingBlq.lastBlqTimeBase,
      lagTimeRationale: lagTime.rationale,
      displayUnits,
    });

  const hintTLagBase =
    getCandidateLagTimeBase(reusableTwoCompLag) ??
    getCandidateLagTimeBase(reusableMmLag) ??
    getCandidateLagTimeBase(oneCompEvLag);

  const twoCompEvLag =
    reusableTwoCompLag ??
    fitExtravascularTwoCompartmentWithLag({
      activePoints,
      doseMg,
      bioavailability,
      flipFlop: flipFlopMode,
      weightingScheme,
      terminalPhase,
      lastLeadingBlqTimeBase: leadingBlq.lastBlqTimeBase,
      hintTLagBase,
      lagTimeRationale: lagTime.rationale,
      displayUnits,
    });

  const mmEvLag =
    reusableMmLag ??
    fitExtravascularMichaelisMentenWithLag({
      activePoints,
      doseMg,
      bioavailability,
      peak,
      weightingScheme,
      feathering,
      lastLeadingBlqTimeBase: leadingBlq.lastBlqTimeBase,
      hintTLagBase,
      lagTimeRationale: lagTime.rationale,
      displayUnits,
    });

  return {
    feathering,
    candidates: [...baselineCandidates, oneCompEvLag, twoCompEvLag, mmEvLag],
    lagTime,
  };
}

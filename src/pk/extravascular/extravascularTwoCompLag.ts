import {
  buildSkippedCandidate,
  MIN_TWO_COMP_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  type ModelCandidateResult,
} from '../compartmental/compartmentalTypes';
import { computeExtravascularDoubleFeathering } from '../feathering/doubleFeathering';
import {
  assembleExtravascularTwoCompCandidate,
  evaluateMicroNaturalDerivatives,
} from './extravascularTwoComp';
import {
  buildExtravascularTwoCompSeeds,
  canonicalizeTwoCompExtravascularBranch,
  type TwoCompExtravascularMicroSeed,
} from './extravascularTwoCompSeeds';
import {
  buildRegimenLagTimeSeeds,
  detectLagTimeBoundaryWarning,
  getLagTimeUpperBound,
  resolveLagTimeWindow,
  shiftPointsByLag,
  shiftTerminalPhaseByLag,
  wrapPointsWithWeightsBySteadyStateLag,
} from '../compartmental/lagTimeBounds';
import {
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from '../fitting/levenbergMarquardt';
import { computeObservationWeight } from '../fitting/modelDiagnostics';
import { summarizeTrajectoryPeak } from '../profile/trajectoryPeak';
import {
  evaluateRegimenTwoCompExtravascularTimeDerivative,
  evaluateRegimenTwoCompExtravascularUnit,
  getRegimenSteadyStateInterval,
  SINGLE_DOSE_REGIMEN,
  type LinearDosingRegimen,
} from '../kinetics/dosingRegimen';
import {
  selectTerminalPhase,
  type QuantifiablePoint,
  type TerminalPhaseResult,
} from '../nca/terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from '../core/types';

type TwoCompLagSeed = readonly [number, number, number, number, number, number];

/**
 * Move a lagged profile onto an unlagged time origin for Stage 1 re-Feathering at a candidate
 * t_lag: single dose shifts left by t_lag; a Steady-State Interval wraps (t - t_lag) mod tau.
 */
function alignPointsForLagSeeding(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
  readonly terminalPhase: TerminalPhaseResult;
  readonly tLag: number;
  readonly regimen: LinearDosingRegimen;
  readonly displayUnits: DerivedDisplayUnits;
}): {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
  readonly terminalPhase: TerminalPhaseResult;
} {
  const { activePoints, sqrtWeights, terminalPhase, tLag, regimen, displayUnits } = args;
  switch (regimen.kind) {
    case 'single':
      return {
        activePoints: shiftPointsByLag(activePoints, tLag),
        sqrtWeights,
        terminalPhase: shiftTerminalPhaseByLag(terminalPhase, tLag, displayUnits),
      };
    case 'steady-state': {
      const wrapped = wrapPointsWithWeightsBySteadyStateLag(
        activePoints,
        sqrtWeights,
        tLag,
        regimen.tau,
      );
      const wrappedPeak = summarizeTrajectoryPeak(wrapped.activePoints);
      return {
        ...wrapped,
        terminalPhase: selectTerminalPhase(wrapped.activePoints, wrappedPeak.tMaxBase, displayUnits)
          .terminalPhase,
      };
    }
  }
}

function buildTwoCompLagSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly terminalPhase: TerminalPhaseResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly hintTLagBase: number | null;
  readonly regimen: LinearDosingRegimen;
  readonly displayUnits: DerivedDisplayUnits;
}): readonly TwoCompLagSeed[] {
  const {
    activePoints,
    terminalPhase,
    sqrtWeights,
    flipFlop,
    lastLeadingBlqTimeBase,
    hintTLagBase,
    regimen,
    displayUnits,
  } = args;

  const lagSeeds = buildRegimenLagTimeSeeds({
    activePoints,
    regimen,
    lastLeadingBlqTimeBase,
    hintTLagBase,
    maxSeeds: 3,
  });
  const seeds: TwoCompLagSeed[] = [];

  for (let i = 0; i < lagSeeds.length; i += 1) {
    const tLag = lagSeeds[i]!;
    const aligned = alignPointsForLagSeeding({
      activePoints,
      sqrtWeights,
      terminalPhase,
      tLag,
      regimen,
      displayUnits,
    });
    const shifted = aligned.activePoints;
    const shiftedFeathering = computeExtravascularDoubleFeathering(
      shifted,
      aligned.terminalPhase,
      summarizeTrajectoryPeak(shifted).tMaxBase,
      displayUnits,
      getRegimenSteadyStateInterval(regimen),
    );
    const microSeeds = buildExtravascularTwoCompSeeds({
      activePoints: shifted,
      feathering: shiftedFeathering,
      sqrtWeights: aligned.sqrtWeights,
      flipFlop,
      regimen,
    });
    const cap = i === 0 ? microSeeds.length : Math.min(4, microSeeds.length);
    for (let j = 0; j < cap; j += 1) {
      const [s0, k10, k12, k21, ka] = microSeeds[j]!;
      seeds.push([s0, k10, k12, k21, ka, tLag]);
    }
  }

  return seeds;
}

function runTwoCompLagLm(
  seed: TwoCompLagSeed,
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
  tLagUpper: number,
  regimen: LinearDosingRegimen,
): LevenbergMarquardtResult {
  return solveLevenbergMarquardt({
    initialParams: [
      Math.log(Math.max(seed[0], 1e-10)),
      Math.log(Math.max(seed[1], 1e-10)),
      Math.log(Math.max(seed[2], 1e-10)),
      Math.log(Math.max(seed[3], 1e-10)),
      Math.log(Math.max(seed[4], 1e-10)),
      seed[5],
    ],
    lowerBounds: [-30, -15, -15, -15, -15, 0],
    upperBounds: [30, 10, 10, 10, 10, tLagUpper],
    maxIterations: 280,
    evaluateResiduals: ([lnS0, lnK10, lnK12, lnK21, lnKa, tLag]) => {
      const s0 = Math.exp(lnS0!);
      const k10 = Math.exp(lnK10!);
      const k12 = Math.exp(lnK12!);
      const k21 = Math.exp(lnK21!);
      const ka = Math.exp(lnKa!);
      const lag = tLag!;
      return activePoints.map((pt, i) => {
        const unit = evaluateRegimenTwoCompExtravascularUnit(
          k10,
          k12,
          k21,
          ka,
          pt.timeHours,
          regimen,
          lag,
        );
        return sqrtWeights[i]! * (pt.concentrationBase - s0 * unit);
      });
    },
    evaluateJacobian: ([lnS0, lnK10, lnK12, lnK21, lnKa, tLag]) => {
      const s0 = Math.exp(lnS0!);
      const k10 = Math.exp(lnK10!);
      const k12 = Math.exp(lnK12!);
      const k21 = Math.exp(lnK21!);
      const ka = Math.exp(lnKa!);
      const lag = tLag!;
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const [dS0, dK10, dK12, dK21, dKa] = evaluateMicroNaturalDerivatives(
          s0,
          k10,
          k12,
          k21,
          ka,
          pt.timeHours,
          regimen,
          lag,
        );
        const dTLag =
          -s0 *
          evaluateRegimenTwoCompExtravascularTimeDerivative(
            k10,
            k12,
            k21,
            ka,
            pt.timeHours,
            regimen,
            lag,
          );
        return [
          -sw * s0 * dS0,
          -sw * k10 * dK10,
          -sw * k12 * dK12,
          -sw * k21 * dK21,
          -sw * ka * dKa,
          -sw * dTLag,
        ];
      });
    },
  });
}

export function fitExtravascularTwoCompartmentWithLag(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly doseMg: number;
  readonly bioavailability: number | null;
  readonly flipFlop: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly terminalPhase: TerminalPhaseResult;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly hintTLagBase: number | null;
  readonly regimen?: LinearDosingRegimen;
  readonly lagTimeRationale?: string;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    doseMg,
    bioavailability,
    flipFlop,
    weightingScheme,
    terminalPhase,
    lastLeadingBlqTimeBase,
    hintTLagBase,
    regimen = SINGLE_DOSE_REGIMEN,
    lagTimeRationale,
    displayUnits,
  } = args;

  const label = '2-Compartment Linear (Extravascular + t_lag)';
  const shortLabel = '2-Comp Extravascular (+t_lag)';
  const apparentParameters = bioavailability === null;

  if (activePoints.length < MIN_TWO_COMP_EXTRAVASCULAR_TLAG_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '2comp-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 6,
      apparentParameters,
      skipReason: `2-Compartment Extravascular (+t_lag) model skipped: requires at least ${MIN_TWO_COMP_EXTRAVASCULAR_TLAG_OBSERVATIONS} positive Observations (n ≥ k + 1, k = 6); only ${activePoints.length} available.`,
    });
  }

  const lagWindow = resolveLagTimeWindow(activePoints, regimen);
  const tLagUpper = getLagTimeUpperBound(lagWindow.boundRefBase);
  if (!(tLagUpper > 0)) {
    return buildSkippedCandidate({
      modelId: '2comp-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 6,
      apparentParameters,
      skipReason: `2-Compartment Extravascular (+t_lag) model skipped: Absorption Lag Time requires ${lagWindow.missingRequirement}.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildTwoCompLagSeeds({
    activePoints,
    terminalPhase,
    sqrtWeights,
    flipFlop,
    lastLeadingBlqTimeBase,
    hintTLagBase,
    regimen,
    displayUnits,
  });

  let bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runTwoCompLagLm(seed, activePoints, sqrtWeights, tLagUpper, regimen),
  );

  const rawMicro: TwoCompExtravascularMicroSeed = [
    Math.exp(bestLm.params[0]!),
    Math.exp(bestLm.params[1]!),
    Math.exp(bestLm.params[2]!),
    Math.exp(bestLm.params[3]!),
    Math.exp(bestLm.params[4]!),
  ];
  let tLag = Math.min(tLagUpper, Math.max(0, bestLm.params[5]!));

  const canonical = canonicalizeTwoCompExtravascularBranch(rawMicro, flipFlop);
  let [doseOverVc, k10, k12, k21, ka] = canonical.params;
  if (canonical.swapped) {
    const polished = runTwoCompLagLm(
      [...canonical.params, tLag],
      activePoints,
      sqrtWeights,
      tLagUpper,
      regimen,
    );
    if (polished.sse <= bestLm.sse * (1 + 1e-6)) {
      bestLm = polished;
      doseOverVc = Math.exp(polished.params[0]!);
      k10 = Math.exp(polished.params[1]!);
      k12 = Math.exp(polished.params[2]!);
      k21 = Math.exp(polished.params[3]!);
      ka = Math.exp(polished.params[4]!);
      tLag = Math.min(tLagUpper, Math.max(0, polished.params[5]!));
    }
  }

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    const [dS0, dK10, dK12, dK21, dKa] = evaluateMicroNaturalDerivatives(
      doseOverVc,
      k10,
      k12,
      k21,
      ka,
      pt.timeHours,
      regimen,
      tLag,
    );
    const dTLag =
      -doseOverVc *
      evaluateRegimenTwoCompExtravascularTimeDerivative(
        k10,
        k12,
        k21,
        ka,
        pt.timeHours,
        regimen,
        tLag,
      );
    return [sw * dS0, sw * dK10, sw * dK12, sw * dK21, sw * dKa, sw * dTLag];
  });

  const lagWarning = detectLagTimeBoundaryWarning(
    tLag,
    lagWindow.boundRefBase,
    displayUnits,
    lagWindow.boundLabel,
  );

  return assembleExtravascularTwoCompCandidate({
    modelId: '2comp-extravascular-tlag',
    label,
    shortLabel,
    parameterCount: 6,
    activePoints,
    doseMg,
    bioavailability,
    weightingScheme,
    doseOverVc,
    k10,
    k12,
    k21,
    ka,
    tLag,
    regimen,
    lm: bestLm,
    weightedNaturalJacobian,
    extraWarnings: lagWarning ? [lagWarning] : [],
    lagTimeRationale,
    displayUnits,
  });
}

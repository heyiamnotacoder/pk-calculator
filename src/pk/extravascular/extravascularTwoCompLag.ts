import {
  buildSkippedCandidate,
  evaluateTwoCompExtravascularTimeDerivative,
  evaluateTwoCompExtravascularUnit,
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
  buildLagTimeSeeds,
  buildSteadyStateLagTimeSeeds,
  detectLagTimeBoundaryWarning,
  getLagTimeUpperBound,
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
import { summarizeTrajectoryPeak } from '../modelIdentification/routeInference';
import {
  evaluateSteadyStateTwoCompExtravascularTimeDerivative,
  evaluateSteadyStateTwoCompExtravascularUnit,
} from '../kinetics/steadyStateMath';
import {
  selectTerminalPhase,
  type QuantifiablePoint,
  type TerminalPhaseResult,
} from '../nca/terminalPhase';
import {
  resolveValidSteadyStateInterval,
  type DerivedDisplayUnits,
  type WeightingScheme,
} from '../core/types';

type TwoCompLagSeed = readonly [number, number, number, number, number, number];

function buildTwoCompLagSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly terminalPhase: TerminalPhaseResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly hintTLagBase: number | null;
  readonly tau: number | null;
  readonly displayUnits: DerivedDisplayUnits;
}): readonly TwoCompLagSeed[] {
  const {
    activePoints,
    terminalPhase,
    sqrtWeights,
    flipFlop,
    lastLeadingBlqTimeBase,
    hintTLagBase,
    tau,
    displayUnits,
  } = args;

  const { tMaxBase } = summarizeTrajectoryPeak(activePoints);
  const tFirst = activePoints[0]!.timeHours;
  const lagSeeds =
    tau !== null
      ? buildSteadyStateLagTimeSeeds({
          activePoints,
          tMaxBase,
          tauBase: tau,
          hintTLagBase,
          maxSeeds: 3,
        })
      : buildLagTimeSeeds({
          tFirstQuantBase: tFirst,
          lastLeadingBlqTimeBase,
          hintTLagBase,
          maxSeeds: 3,
        });
  const seeds: TwoCompLagSeed[] = [];

  for (let i = 0; i < lagSeeds.length; i += 1) {
    const tLag = lagSeeds[i]!;
    const wrapped =
      tau !== null
        ? wrapPointsWithWeightsBySteadyStateLag(activePoints, sqrtWeights, tLag, tau)
        : { activePoints: shiftPointsByLag(activePoints, tLag), sqrtWeights };
    const shifted = wrapped.activePoints;
    const shiftedPeak = summarizeTrajectoryPeak(shifted);
    const shiftedTerminal =
      tau !== null
        ? selectTerminalPhase(shifted, shiftedPeak.tMaxBase, displayUnits).terminalPhase
        : shiftTerminalPhaseByLag(terminalPhase, tLag, displayUnits);
    const shiftedFeathering = computeExtravascularDoubleFeathering(
      shifted,
      shiftedTerminal,
      shiftedPeak.tMaxBase,
      displayUnits,
      tau,
    );
    const microSeeds = buildExtravascularTwoCompSeeds({
      activePoints: shifted,
      feathering: shiftedFeathering,
      sqrtWeights: wrapped.sqrtWeights,
      flipFlop,
      steadyStateIntervalHours: tau,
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
  tau: number | null,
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
        const unit =
          tau !== null
            ? evaluateSteadyStateTwoCompExtravascularUnit(k10, k12, k21, ka, pt.timeHours, tau, lag)
            : evaluateTwoCompExtravascularUnit(k10, k12, k21, ka, pt.timeHours - lag);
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
          tau,
          lag,
        );
        const dTLag =
          -s0 *
          (tau !== null
            ? evaluateSteadyStateTwoCompExtravascularTimeDerivative(
                k10,
                k12,
                k21,
                ka,
                pt.timeHours,
                tau,
                lag,
              )
            : evaluateTwoCompExtravascularTimeDerivative(k10, k12, k21, ka, pt.timeHours - lag));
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
  readonly steadyStateIntervalHours?: number | null;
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
    steadyStateIntervalHours = null,
    lagTimeRationale,
    displayUnits,
  } = args;

  const label = '2-Compartment Linear (Extravascular + t_lag)';
  const shortLabel = '2-Comp Extravascular (+t_lag)';
  const apparentParameters = bioavailability === null;
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);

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

  const { tMaxBase } = summarizeTrajectoryPeak(activePoints);
  const tBoundRef = tau !== null ? Math.min(tMaxBase, tau) : activePoints[0]!.timeHours;
  const tLagUpper = getLagTimeUpperBound(tBoundRef);
  if (!(tLagUpper > 0)) {
    return buildSkippedCandidate({
      modelId: '2comp-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 6,
      apparentParameters,
      skipReason:
        tau !== null
          ? '2-Compartment Extravascular (+t_lag) model skipped: Absorption Lag Time requires a positive post-dose peak at t > 0.'
          : '2-Compartment Extravascular (+t_lag) model skipped: Absorption Lag Time requires first quantifiable Observation at t > 0.',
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
    tau,
    displayUnits,
  });

  let bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runTwoCompLagLm(seed, activePoints, sqrtWeights, tLagUpper, tau),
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
      tau,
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
      tau,
      tLag,
    );
    const dTLag =
      -doseOverVc *
      (tau !== null
        ? evaluateSteadyStateTwoCompExtravascularTimeDerivative(
            k10,
            k12,
            k21,
            ka,
            pt.timeHours,
            tau,
            tLag,
          )
        : evaluateTwoCompExtravascularTimeDerivative(k10, k12, k21, ka, pt.timeHours - tLag));
    return [sw * dS0, sw * dK10, sw * dK12, sw * dK21, sw * dKa, sw * dTLag];
  });

  const lagWarning = detectLagTimeBoundaryWarning(
    tLag,
    tBoundRef,
    displayUnits,
    tau !== null ? 'Tmax' : 't_first,quant',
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
    steadyStateIntervalHours: tau,
    lm: bestLm,
    weightedNaturalJacobian,
    extraWarnings: lagWarning ? [lagWarning] : [],
    lagTimeRationale,
    displayUnits,
  });
}

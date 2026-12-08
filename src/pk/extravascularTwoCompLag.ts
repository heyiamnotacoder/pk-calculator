import { buildCompartmentalDerivationTrace } from './compartmentalDerivationTrace';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  deriveTwoCompExtravascularMacro,
  evaluateCurveParameters,
  evaluateTwoCompExtravascularTimeDerivative,
  evaluateTwoCompExtravascularUnit,
  MIN_TWO_COMP_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type ModelWarning,
} from './compartmentalTypes';
import { computeExtravascularDoubleFeathering } from './doubleFeathering';
import { evaluateMicroNaturalDerivatives } from './extravascularTwoComp';
import {
  buildExtravascularTwoCompParameterList,
  detectTwoCompExtravascularCollapsedPhase,
} from './extravascularTwoCompParams';
import {
  buildExtravascularTwoCompSeeds,
  canonicalizeTwoCompExtravascularBranch,
  type TwoCompExtravascularMicroSeed,
} from './extravascularTwoCompSeeds';
import {
  buildLagTimeSeeds,
  detectLagTimeBoundaryWarning,
  getLagTimeUpperBound,
  shiftPointsByLag,
} from './lagTimeBounds';
import {
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from './levenbergMarquardt';
import {
  buildResiduals,
  computeFitMetrics,
  computeObservationWeight,
  computeRunsTest,
} from './modelDiagnostics';
import { computeParameterCovariance, toParameterMap } from './parameterUncertainty';
import { summarizeTrajectoryPeak } from './routeInference';
import { type QuantifiablePoint, type TerminalPhaseResult } from './terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

type TwoCompLagSeed = readonly [number, number, number, number, number, number];

function buildTwoCompLagSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly terminalPhase: TerminalPhaseResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
  readonly lastLeadingBlqTimeBase: number | null;
  readonly hintTLagBase: number | null;
  readonly displayUnits: DerivedDisplayUnits;
}): readonly TwoCompLagSeed[] {
  const {
    activePoints,
    terminalPhase,
    sqrtWeights,
    flipFlop,
    lastLeadingBlqTimeBase,
    hintTLagBase,
    displayUnits,
  } = args;

  const tFirst = activePoints[0]!.timeHours;
  const lagSeeds = buildLagTimeSeeds({
    tFirstQuantBase: tFirst,
    lastLeadingBlqTimeBase,
    hintTLagBase,
    maxSeeds: 3,
  });
  const seeds: TwoCompLagSeed[] = [];

  for (let i = 0; i < lagSeeds.length; i += 1) {
    const tLag = lagSeeds[i]!;
    const shifted = shiftPointsByLag(activePoints, tLag);
    const shiftedPeak = summarizeTrajectoryPeak(shifted);
    const shiftedFeathering = computeExtravascularDoubleFeathering(
      shifted,
      terminalPhase,
      shiftedPeak.tMaxBase,
      displayUnits,
    );
    const microSeeds = buildExtravascularTwoCompSeeds({
      activePoints: shifted,
      feathering: shiftedFeathering,
      sqrtWeights,
      flipFlop,
    });
    // Use full micro-seed set for the primary lag seed, and top 4 for alternate lag seeds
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
        const pred = s0 * evaluateTwoCompExtravascularUnit(k10, k12, k21, ka, pt.timeHours - lag);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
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
        const tau = pt.timeHours - lag;
        const [dS0, dK10, dK12, dK21, dKa] = evaluateMicroNaturalDerivatives(
          s0,
          k10,
          k12,
          k21,
          ka,
          tau,
        );
        const dTLag = -s0 * evaluateTwoCompExtravascularTimeDerivative(k10, k12, k21, ka, tau);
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
    lagTimeRationale,
    displayUnits,
  } = args;

  const label = '2-Compartment Linear (Extravascular + t_lag)';
  const shortLabel = '2-Comp Extravascular (+t_lag)';
  const apparentParameters = bioavailability === null;
  const effectiveDoseMg = doseMg * (bioavailability ?? 1);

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

  const tFirstQuant = activePoints[0]!.timeHours;
  const tLagUpper = getLagTimeUpperBound(tFirstQuant);
  if (!(tLagUpper > 0)) {
    return buildSkippedCandidate({
      modelId: '2comp-extravascular-tlag',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 6,
      apparentParameters,
      skipReason:
        '2-Compartment Extravascular (+t_lag) model skipped: Absorption Lag Time requires first quantifiable Observation at t > 0.',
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
    displayUnits,
  });

  let bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runTwoCompLagLm(seed, activePoints, sqrtWeights, tLagUpper),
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

  const curveBase: ModelCurveParameters = {
    kind: 'extravascular-2comp',
    doseOverVc,
    k10,
    k12,
    k21,
    ka,
    tLag,
  };
  const curveDisplay: ModelCurveParameters = {
    kind: 'extravascular-2comp',
    doseOverVc: displayUnits.concentration.fromBase(doseOverVc),
    k10: displayUnits.rateConstant.fromBase(k10),
    k12: displayUnits.rateConstant.fromBase(k12),
    k21: displayUnits.rateConstant.fromBase(k21),
    ka: displayUnits.rateConstant.fromBase(ka),
    tLag: displayUnits.time.fromBase(tLag),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 6, bestLm.iterations, bestLm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    const tau = pt.timeHours - tLag;
    const [dS0, dK10, dK12, dK21, dKa] = evaluateMicroNaturalDerivatives(
      doseOverVc,
      k10,
      k12,
      k21,
      ka,
      tau,
    );
    const dTLag = -doseOverVc * evaluateTwoCompExtravascularTimeDerivative(k10, k12, k21, ka, tau);
    return [sw * dS0, sw * dK10, sw * dK12, sw * dK21, sw * dKa, sw * dTLag];
  });
  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const parameterList = buildExtravascularTwoCompParameterList({
    doseOverVc,
    k10,
    k12,
    k21,
    ka,
    tLag,
    effectiveDoseMg,
    apparentParameters,
    displayUnits,
    covAnalysis,
  });

  const macro = deriveTwoCompExtravascularMacro({ doseOverVc, k10, k12, k21, ka });
  const extraWarnings: ModelWarning[] = [];
  if (ka < macro.beta) {
    const kaDisp = displayUnits.rateConstant.fromBase(ka);
    const betaDisp = displayUnits.rateConstant.fromBase(macro.beta);
    extraWarnings.push({
      code: 'FLIP_FLOP_KINETICS',
      severity: 'warning',
      message: `Flip-flop kinetics warning (ka = ${kaDisp.toPrecision(3)} < β = ${betaDisp.toPrecision(3)} ${displayUnits.rateConstant.label}): the Terminal Phase slope reflects slow absorption (ka) rather than systemic elimination (β).`,
    });
  }
  const lagWarning = detectLagTimeBoundaryWarning(tLag, tFirstQuant, displayUnits);
  if (lagWarning) {
    extraWarnings.push(lagWarning);
  }

  const collapsedPhaseReason = detectTwoCompExtravascularCollapsedPhase({
    doseOverVc,
    k10,
    k12,
    k21,
    ka,
  });

  const { warnings, identifiable } = buildDiagnosticWarnings(
    parameterList,
    covAnalysis.singularJacobian,
    collapsedPhaseReason,
    metrics,
    runsTest,
    extraWarnings,
  );

  const parameters = toParameterMap(parameterList);
  const derivationTrace = buildCompartmentalDerivationTrace({
    modelId: '2comp-extravascular-tlag',
    label,
    apparentParameters,
    rawDoseMg: doseMg,
    effectiveDoseMg,
    bioavailability,
    lagTimeRationale,
    weightingScheme,
    curveDisplay,
    parameters,
    metrics,
    displayUnits,
  });

  return {
    modelId: '2comp-extravascular-tlag',
    route: 'extravascular',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: 6,
    rank: null,
    identifiable,
    apparentParameters,
    curveBase,
    curveDisplay,
    parameters,
    metrics,
    residuals,
    runsTest,
    warnings,
    derivationTrace,
  };
}

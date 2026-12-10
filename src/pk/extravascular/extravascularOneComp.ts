import { buildCompartmentalDerivationTrace } from '../compartmental/compartmentalDerivationTrace';
import { buildExtravascularOneCompSteps } from './extravascularOneCompTrace';
import { buildExtravascularOneCompParameterList } from '../compartmental/compartmentalParams';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD,
  evaluateBatemanFactor,
  evaluateCurveParameters,
  MIN_EXTRAVASCULAR_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type ModelWarning,
} from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
import {
  estimateWeightedLinearScale,
  runMultiSeedLevenbergMarquardt,
  solveLevenbergMarquardt,
  type LevenbergMarquardtResult,
} from '../fitting/levenbergMarquardt';
import {
  buildResiduals,
  computeFitMetrics,
  computeObservationWeight,
  computeRunsTest,
} from '../fitting/modelDiagnostics';
import { computeParameterCovariance, toParameterMap } from '../fitting/parameterUncertainty';
import { summarizeTrajectoryPeak } from '../profile/trajectoryPeak';
import {
  evaluateSteadyStateBatemanDerivatives,
  evaluateSteadyStateBatemanFactor,
} from '../kinetics/steadyStateMath';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
  resolveValidSteadyStateInterval,
  type DerivedDisplayUnits,
  type StructuralModelId,
  type WeightingScheme,
} from '../core/types';

export interface AssembleOneCompEvCandidateArgs {
  readonly modelId: Extract<StructuralModelId, '1comp-extravascular' | '1comp-extravascular-tlag'>;
  readonly label: string;
  readonly shortLabel: string;
  readonly parameterCount: number;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly doseMg: number;
  readonly bioavailability: number | null;
  readonly weightingScheme: WeightingScheme;
  readonly doseOverVd: number;
  readonly ka: number;
  readonly ke: number;
  readonly tLag?: number;
  readonly steadyStateIntervalHours?: number | null;
  readonly lm: LevenbergMarquardtResult;
  readonly weightedNaturalJacobian: readonly (readonly number[])[];
  readonly extraWarnings?: readonly ModelWarning[];
  readonly lagTimeRationale?: string;
  readonly displayUnits: DerivedDisplayUnits;
}

/** Shared post-LM candidate assembly for 1-Comp Extravascular (baseline & +t_lag). */
export function assembleExtravascularOneCompCandidate(
  args: AssembleOneCompEvCandidateArgs,
): ModelCandidateResult {
  const {
    modelId,
    label,
    shortLabel,
    parameterCount,
    activePoints,
    doseMg,
    bioavailability,
    weightingScheme,
    doseOverVd,
    ka,
    ke,
    tLag,
    steadyStateIntervalHours = null,
    lm,
    weightedNaturalJacobian,
    extraWarnings = [],
    lagTimeRationale,
    displayUnits,
  } = args;

  const apparentParameters = bioavailability === null;
  const effectiveDoseMg = doseMg * (bioavailability ?? 1);
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);

  const curveBase: ModelCurveParameters = {
    kind: 'extravascular-1comp',
    doseOverVd,
    ka,
    ke,
    ...(tLag !== undefined ? { tLag } : {}),
    ...(tau !== null ? { steadyStateInterval: tau } : {}),
  };
  const curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'extravascular-1comp' }> = {
    kind: 'extravascular-1comp',
    doseOverVd: displayUnits.concentration.fromBase(doseOverVd),
    ka: displayUnits.rateConstant.fromBase(ka),
    ke: displayUnits.rateConstant.fromBase(ke),
    ...(tLag !== undefined ? { tLag: displayUnits.time.fromBase(tLag) } : {}),
    ...(tau !== null ? { steadyStateInterval: displayUnits.time.fromBase(tau) } : {}),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, parameterCount, lm.iterations, lm.converged);

  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const parameterList = buildExtravascularOneCompParameterList({
    doseOverVd,
    ka,
    ke,
    tLag,
    effectiveDoseMg,
    apparentParameters,
    displayUnits,
    covAnalysis,
  });

  const combinedWarnings: ModelWarning[] = [...extraWarnings];
  if (ka < ke) {
    const kaDisp = displayUnits.rateConstant.fromBase(ka);
    const keDisp = displayUnits.rateConstant.fromBase(ke);
    combinedWarnings.push({
      code: 'FLIP_FLOP_KINETICS',
      severity: 'warning',
      message: `Flip-flop kinetics warning (ka = ${kaDisp.toPrecision(3)} < ke = ${keDisp.toPrecision(3)} ${displayUnits.rateConstant.label}): the Terminal Phase slope reflects slow absorption (ka) rather than systemic elimination (ke).`,
    });
  }

  const rateRatio = Math.max(ka, ke) / Math.min(ka, ke);
  const collapsedPhaseReason =
    rateRatio < COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD
      ? `Absorption and elimination rate constants are nearly identical (ratio = ${rateRatio.toFixed(2)} < ${COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD}); ka and ke are weakly separable.`
      : null;

  const { warnings, identifiable } = buildDiagnosticWarnings(
    parameterList,
    covAnalysis.singularJacobian,
    collapsedPhaseReason,
    metrics,
    runsTest,
    combinedWarnings,
  );

  const parameters = toParameterMap(parameterList);
  const derivationTrace = buildCompartmentalDerivationTrace({
    modelId,
    label,
    apparentParameters,
    rawDoseMg: doseMg,
    effectiveDoseMg,
    bioavailability,
    weightingScheme,
    curveDisplay,
    parameters,
    metrics,
    displayUnits,
    buildModelSteps: (scale) =>
      buildExtravascularOneCompSteps({
        curveDisplay,
        parameters,
        apparentParameters,
        bioavailability,
        lagTimeRationale,
        ...scale,
        displayUnits,
      }),
  });

  return {
    modelId,
    route: 'extravascular',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount,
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

export function evaluateBatemanDerivatives(
  doseOverVd: number,
  ka: number,
  ke: number,
  time: number,
): readonly [number, number, number] {
  if (time <= 0) {
    return [0, 0, 0];
  }
  const factor = evaluateBatemanFactor(ka, ke, time);
  const delta = ka - ke;
  const maxRate = Math.max(ka, ke);

  if (Math.abs(delta) > 1e-5 * maxRate) {
    const expKe = Math.exp(-ke * time);
    const expKa = Math.exp(-ka * time);
    const diff = expKe - expKa;
    const invDelta = 1 / delta;
    const invDelta2 = invDelta * invDelta;

    const dCdKa = doseOverVd * (-ke * diff * invDelta2 + ka * time * expKa * invDelta);
    const dCdKe = doseOverVd * ka * (diff * invDelta2 - time * expKe * invDelta);
    return [factor, dCdKa, dCdKe];
  }

  const hKa = 1e-6 * Math.max(ka, 1e-4);
  const hKe = 1e-6 * Math.max(ke, 1e-4);
  const dCdKa =
    (doseOverVd *
      (evaluateBatemanFactor(ka + hKa, ke, time) - evaluateBatemanFactor(ka - hKa, ke, time))) /
    (2 * hKa);
  const dCdKe =
    (doseOverVd *
      (evaluateBatemanFactor(ka, ke + hKe, time) - evaluateBatemanFactor(ka, ke - hKe, time))) /
    (2 * hKe);
  return [factor, dCdKa, dCdKe];
}

function buildExtravascularSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
  readonly tau: number | null;
}): readonly (readonly [number, number, number])[] {
  const { activePoints, feathering, sqrtWeights, flipFlop, tau } = args;
  const seeds: Array<readonly [number, number, number]> = [];

  const addSeed = (ka: number, ke: number) => {
    const clampedKa = Math.max(ka, 1e-4);
    const clampedKe = Math.max(ke, 1e-4);
    const scale = estimateWeightedLinearScale(
      activePoints,
      (t) =>
        tau !== null
          ? evaluateSteadyStateBatemanFactor(clampedKa, clampedKe, t, tau)
          : evaluateBatemanFactor(clampedKa, clampedKe, t),
      sqrtWeights,
    );
    seeds.push([scale, clampedKa, clampedKe]);
  };

  if (
    (feathering.status === 'valid-absorption' || feathering.status === 'valid-2comp-absorption') &&
    feathering.absorptionLineBase &&
    feathering.terminalLineBase
  ) {
    const rFast = feathering.absorptionLineBase.rate;
    const rSlow = feathering.terminalLineBase.rate;
    addSeed(flipFlop ? rSlow : rFast, flipFlop ? rFast : rSlow);
  }

  const baseSlow = feathering.terminalLineBase?.rate ?? feathering.oneCompInitialBase?.alpha ?? 0.1;
  const { tMaxBase } = summarizeTrajectoryPeak(activePoints);
  const approxFast = tMaxBase > 0 ? Math.max(baseSlow * 2.5, 1.5 / tMaxBase) : baseSlow * 5;

  if (flipFlop) {
    addSeed(baseSlow, approxFast);
    addSeed(baseSlow, baseSlow * 6);
  } else {
    addSeed(approxFast, baseSlow);
    addSeed(baseSlow * 6, baseSlow);
  }

  return seeds;
}

function runExtravascularLm(
  seed: readonly [number, number, number],
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
  tau: number | null,
): LevenbergMarquardtResult {
  return solveLevenbergMarquardt({
    initialParams: seed.map((v) => Math.log(Math.max(v, 1e-10))),
    lowerBounds: [-30, -15, -15],
    upperBounds: [30, 10, 10],
    evaluateResiduals: ([lnScale, lnKa, lnKe]) => {
      const scale = Math.exp(lnScale!);
      const ka = Math.exp(lnKa!);
      const ke = Math.exp(lnKe!);
      return activePoints.map((pt, i) => {
        const pred =
          scale *
          (tau !== null
            ? evaluateSteadyStateBatemanFactor(ka, ke, pt.timeHours, tau)
            : evaluateBatemanFactor(ka, ke, pt.timeHours));
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnScale, lnKa, lnKe]) => {
      const scale = Math.exp(lnScale!);
      const ka = Math.exp(lnKa!);
      const ke = Math.exp(lnKe!);
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const [dScale, dKa, dKe] =
          tau !== null
            ? evaluateSteadyStateBatemanDerivatives(scale, ka, ke, pt.timeHours, tau)
            : evaluateBatemanDerivatives(scale, ka, ke, pt.timeHours);
        return [-sw * scale * dScale, -sw * ka * dKa, -sw * ke * dKe];
      });
    },
  });
}

export function fitExtravascularOneCompartment(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly doseMg: number;
  readonly bioavailability: number | null;
  readonly flipFlop: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly feathering: FeatheringResult;
  readonly steadyStateIntervalHours?: number | null;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    doseMg,
    bioavailability,
    flipFlop,
    weightingScheme,
    feathering,
    steadyStateIntervalHours = null,
    displayUnits,
  } = args;

  const label = '1-Compartment Linear (Extravascular)';
  const shortLabel = '1-Comp Extravascular';
  const apparentParameters = bioavailability === null;
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);

  if (activePoints.length < MIN_EXTRAVASCULAR_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '1comp-extravascular',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 3,
      apparentParameters,
      skipReason: `1-Compartment Extravascular model skipped: requires at least ${MIN_EXTRAVASCULAR_OBSERVATIONS} positive Observations (n > p, p = 3); only ${activePoints.length} available.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildExtravascularSeeds({
    activePoints,
    feathering,
    sqrtWeights,
    flipFlop,
    tau,
  });

  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runExtravascularLm(seed, activePoints, sqrtWeights, tau),
  );

  let doseOverVd = Math.exp(bestLm.params[0]!);
  let ka = Math.exp(bestLm.params[1]!);
  let ke = Math.exp(bestLm.params[2]!);

  // Enforce exact branch consistency when flipFlop is requested (using Bateman symmetry)
  if (flipFlop && ka > ke) {
    doseOverVd = (doseOverVd * ka) / ke;
    [ka, ke] = [ke, ka];
  }

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    const [dScale, dKa, dKe] =
      tau !== null
        ? evaluateSteadyStateBatemanDerivatives(doseOverVd, ka, ke, pt.timeHours, tau)
        : evaluateBatemanDerivatives(doseOverVd, ka, ke, pt.timeHours);
    return [sw * dScale, sw * dKa, sw * dKe];
  });

  return assembleExtravascularOneCompCandidate({
    modelId: '1comp-extravascular',
    label,
    shortLabel,
    parameterCount: 3,
    activePoints,
    doseMg,
    bioavailability,
    weightingScheme,
    doseOverVd,
    ka,
    ke,
    steadyStateIntervalHours: tau,
    lm: bestLm,
    weightedNaturalJacobian,
    displayUnits,
  });
}

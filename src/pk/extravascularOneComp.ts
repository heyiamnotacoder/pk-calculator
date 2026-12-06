import { buildExtravascularOneCompParameterList } from './compartmentalParams';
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
} from './compartmentalTypes';
import { type FeatheringResult } from './feathering';
import { solveLevenbergMarquardt, type LevenbergMarquardtResult } from './levenbergMarquardt';
import {
  buildResiduals,
  computeFitMetrics,
  computeObservationWeight,
  computeRunsTest,
} from './modelDiagnostics';
import { computeParameterCovariance, toParameterMap } from './parameterUncertainty';
import { type QuantifiablePoint } from './terminalPhase';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

function evaluateBatemanDerivatives(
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

function estimateDoseOverVdSeed(
  activePoints: readonly QuantifiablePoint[],
  ka: number,
  ke: number,
  sqrtWeights: readonly number[],
): number {
  let num = 0;
  let den = 0;
  for (let i = 0; i < activePoints.length; i += 1) {
    const pt = activePoints[i]!;
    const w = sqrtWeights[i]! * sqrtWeights[i]!;
    const f = evaluateBatemanFactor(ka, ke, pt.timeHours);
    num += w * pt.concentrationBase * f;
    den += w * f * f;
  }
  if (den > 0 && Number.isFinite(num / den) && num / den > 0) {
    return num / den;
  }
  return Math.max(activePoints[0]?.concentrationBase ?? 1, 1e-3);
}

function buildExtravascularSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
}): readonly (readonly [number, number, number])[] {
  const { activePoints, feathering, sqrtWeights, flipFlop } = args;
  const seeds: Array<readonly [number, number, number]> = [];

  const addSeed = (ka: number, ke: number) => {
    const clampedKa = Math.max(ka, 1e-4);
    const clampedKe = Math.max(ke, 1e-4);
    const scale = estimateDoseOverVdSeed(activePoints, clampedKa, clampedKe, sqrtWeights);
    seeds.push([scale, clampedKa, clampedKe]);
  };

  if (
    feathering.status === 'valid-absorption' &&
    feathering.absorptionLineBase &&
    feathering.terminalLineBase
  ) {
    const rFast = feathering.absorptionLineBase.rate;
    const rSlow = feathering.terminalLineBase.rate;
    addSeed(flipFlop ? rSlow : rFast, flipFlop ? rFast : rSlow);
  }

  const baseSlow = feathering.terminalLineBase?.rate ?? feathering.oneCompInitialBase?.alpha ?? 0.1;
  let tMax = activePoints[0]!.timeHours;
  let cMax = activePoints[0]!.concentrationBase;
  for (const pt of activePoints) {
    if (pt.concentrationBase > cMax) {
      cMax = pt.concentrationBase;
      tMax = pt.timeHours;
    }
  }
  const approxFast = tMax > 0 ? Math.max(baseSlow * 2.5, 1.5 / tMax) : baseSlow * 5;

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
        const pred = scale * evaluateBatemanFactor(ka, ke, pt.timeHours);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnScale, lnKa, lnKe]) => {
      const scale = Math.exp(lnScale!);
      const ka = Math.exp(lnKa!);
      const ke = Math.exp(lnKe!);
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const [dScale, dKa, dKe] = evaluateBatemanDerivatives(scale, ka, ke, pt.timeHours);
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
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    doseMg,
    bioavailability,
    flipFlop,
    weightingScheme,
    feathering,
    displayUnits,
  } = args;

  const label = '1-Compartment Linear (Extravascular)';
  const shortLabel = '1-Comp Extravascular';
  const apparentParameters = bioavailability === null;
  const effectiveDoseMg = doseMg * (bioavailability ?? 1);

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
  });

  let bestLm = runExtravascularLm(seeds[0]!, activePoints, sqrtWeights);
  for (let s = 1; s < seeds.length; s += 1) {
    const candidateLm = runExtravascularLm(seeds[s]!, activePoints, sqrtWeights);
    if (Number.isFinite(candidateLm.sse) && candidateLm.sse < bestLm.sse) {
      bestLm = candidateLm;
    }
  }

  let doseOverVd = Math.exp(bestLm.params[0]!);
  let ka = Math.exp(bestLm.params[1]!);
  let ke = Math.exp(bestLm.params[2]!);

  // Enforce exact branch consistency when flipFlop is requested (using Bateman symmetry)
  if (flipFlop && ka > ke) {
    doseOverVd = (doseOverVd * ka) / ke;
    [ka, ke] = [ke, ka];
  }

  const curveBase: ModelCurveParameters = {
    kind: 'extravascular-1comp',
    doseOverVd,
    ka,
    ke,
  };
  const curveDisplay: ModelCurveParameters = {
    kind: 'extravascular-1comp',
    doseOverVd: displayUnits.concentration.fromBase(doseOverVd),
    ka: displayUnits.rateConstant.fromBase(ka),
    ke: displayUnits.rateConstant.fromBase(ke),
  };

  const predictionsBase = activePoints.map((pt) => evaluateCurveParameters(curveBase, pt.timeHours));
  const residuals = buildResiduals(activePoints, predictionsBase, weightingScheme, displayUnits);
  const runsTest = computeRunsTest(residuals);
  const metrics = computeFitMetrics(residuals, 3, bestLm.iterations, bestLm.converged);

  const weightedNaturalJacobian = activePoints.map((pt, i) => {
    const sw = sqrtWeights[i]!;
    const [dScale, dKa, dKe] = evaluateBatemanDerivatives(doseOverVd, ka, ke, pt.timeHours);
    return [sw * dScale, sw * dKa, sw * dKe];
  });
  const covAnalysis = computeParameterCovariance(
    weightedNaturalJacobian,
    metrics.weightedSse,
    metrics.degreesOfFreedom,
  );

  const parameterList = buildExtravascularOneCompParameterList({
    doseOverVd,
    ka,
    ke,
    effectiveDoseMg,
    apparentParameters,
    displayUnits,
    covAnalysis,
  });

  const flipFlopDetected = ka < ke;
  const extraWarnings: ModelWarning[] = [];
  if (flipFlopDetected) {
    const kaDisp = displayUnits.rateConstant.fromBase(ka);
    const keDisp = displayUnits.rateConstant.fromBase(ke);
    extraWarnings.push({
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
    extraWarnings,
  );

  return {
    modelId: '1comp-extravascular',
    route: 'extravascular',
    label,
    shortLabel,
    status: 'fitted',
    skipReason: null,
    parameterCount: 3,
    rank: null,
    identifiable,
    apparentParameters,
    infusionDurationBase: null,
    infusionDurationDisplay: null,
    flipFlopDetected,
    curveBase,
    curveDisplay,
    macroBase: null,
    macroDisplay: null,
    parameters: toParameterMap(parameterList),
    metrics,
    residuals,
    runsTest,
    warnings,
  };
}

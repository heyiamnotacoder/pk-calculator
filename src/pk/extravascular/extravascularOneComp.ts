import { buildCompartmentalDerivationTrace } from '../compartmental/compartmentalDerivationTrace';
import { buildExtravascularOneCompSteps } from './extravascularOneCompTrace';
import { buildExtravascularOneCompParameterList } from '../compartmental/compartmentalParams';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  COLLAPSED_EXTRAVASCULAR_RATIO_THRESHOLD,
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
  convertRegimenTime,
  evaluateRegimenBatemanDerivatives,
  evaluateRegimenBatemanFactor,
  SINGLE_DOSE_REGIMEN,
  type LinearDosingRegimen,
} from '../kinetics/dosingRegimen';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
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
  readonly regimen?: LinearDosingRegimen;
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
    regimen = SINGLE_DOSE_REGIMEN,
    lm,
    weightedNaturalJacobian,
    extraWarnings = [],
    lagTimeRationale,
    displayUnits,
  } = args;

  const apparentParameters = bioavailability === null;
  const effectiveDoseMg = doseMg * (bioavailability ?? 1);

  const curveBase: ModelCurveParameters = {
    kind: 'extravascular-1comp',
    doseOverVd,
    ka,
    ke,
    ...(tLag !== undefined ? { tLag } : {}),
    regimen,
  };
  const curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'extravascular-1comp' }> = {
    kind: 'extravascular-1comp',
    doseOverVd: displayUnits.concentration.fromBase(doseOverVd),
    ka: displayUnits.rateConstant.fromBase(ka),
    ke: displayUnits.rateConstant.fromBase(ke),
    ...(tLag !== undefined ? { tLag: displayUnits.time.fromBase(tLag) } : {}),
    regimen: convertRegimenTime(regimen, displayUnits.time.fromBase),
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

function buildExtravascularSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly sqrtWeights: readonly number[];
  readonly flipFlop: boolean;
  readonly regimen: LinearDosingRegimen;
}): readonly (readonly [number, number, number])[] {
  const { activePoints, feathering, sqrtWeights, flipFlop, regimen } = args;
  const seeds: Array<readonly [number, number, number]> = [];

  const addSeed = (ka: number, ke: number) => {
    const clampedKa = Math.max(ka, 1e-4);
    const clampedKe = Math.max(ke, 1e-4);
    const scale = estimateWeightedLinearScale(
      activePoints,
      (t) => evaluateRegimenBatemanFactor(clampedKa, clampedKe, t, regimen),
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
  regimen: LinearDosingRegimen,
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
        const pred = scale * evaluateRegimenBatemanFactor(ka, ke, pt.timeHours, regimen);
        return sqrtWeights[i]! * (pt.concentrationBase - pred);
      });
    },
    evaluateJacobian: ([lnScale, lnKa, lnKe]) => {
      const scale = Math.exp(lnScale!);
      const ka = Math.exp(lnKa!);
      const ke = Math.exp(lnKe!);
      return activePoints.map((pt, i) => {
        const sw = sqrtWeights[i]!;
        const [dScale, dKa, dKe] = evaluateRegimenBatemanDerivatives(
          scale,
          ka,
          ke,
          pt.timeHours,
          regimen,
        );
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
  readonly regimen?: LinearDosingRegimen;
  readonly displayUnits: DerivedDisplayUnits;
}): ModelCandidateResult {
  const {
    activePoints,
    doseMg,
    bioavailability,
    flipFlop,
    weightingScheme,
    feathering,
    regimen = SINGLE_DOSE_REGIMEN,
    displayUnits,
  } = args;

  const label = '1-Compartment Linear (Extravascular)';
  const shortLabel = '1-Comp Extravascular';
  const apparentParameters = bioavailability === null;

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
    regimen,
  });

  const bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runExtravascularLm(seed, activePoints, sqrtWeights, regimen),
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
    const [dScale, dKa, dKe] = evaluateRegimenBatemanDerivatives(
      doseOverVd,
      ka,
      ke,
      pt.timeHours,
      regimen,
    );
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
    regimen,
    lm: bestLm,
    weightedNaturalJacobian,
    displayUnits,
  });
}

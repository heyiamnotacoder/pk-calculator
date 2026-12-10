import { buildCompartmentalDerivationTrace } from '../compartmental/compartmentalDerivationTrace';
import { buildExtravascularTwoCompSteps } from './extravascularTwoCompTrace';
import {
  buildDiagnosticWarnings,
  buildSkippedCandidate,
  deriveTwoCompExtravascularMacro,
  evaluateCurveParameters,
  evaluateTwoCompExtravascularUnit,
  MIN_TWO_COMP_EXTRAVASCULAR_OBSERVATIONS,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type ModelWarning,
} from '../compartmental/compartmentalTypes';
import {
  buildExtravascularTwoCompParameterList,
  detectTwoCompExtravascularCollapsedPhase,
} from './extravascularTwoCompParams';
import {
  buildExtravascularTwoCompSeeds,
  canonicalizeTwoCompExtravascularBranch,
  type TwoCompExtravascularMicroSeed,
} from './extravascularTwoCompSeeds';
import { type FeatheringResult } from '../feathering/feathering';
import {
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
import { evaluateSteadyStateTwoCompExtravascularUnit } from '../kinetics/steadyStateMath';
import { type QuantifiablePoint } from '../nca/terminalPhase';
import {
  resolveValidSteadyStateInterval,
  type DerivedDisplayUnits,
  type StructuralModelId,
  type WeightingScheme,
} from '../core/types';

export interface AssembleTwoCompEvCandidateArgs {
  readonly modelId: Extract<StructuralModelId, '2comp-extravascular' | '2comp-extravascular-tlag'>;
  readonly label: string;
  readonly shortLabel: string;
  readonly parameterCount: number;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly doseMg: number;
  readonly bioavailability: number | null;
  readonly weightingScheme: WeightingScheme;
  readonly doseOverVc: number;
  readonly k10: number;
  readonly k12: number;
  readonly k21: number;
  readonly ka: number;
  readonly tLag?: number;
  readonly steadyStateIntervalHours?: number | null;
  readonly lm: LevenbergMarquardtResult;
  readonly weightedNaturalJacobian: readonly (readonly number[])[];
  readonly extraWarnings?: readonly ModelWarning[];
  readonly lagTimeRationale?: string;
  readonly displayUnits: DerivedDisplayUnits;
}

/** Shared post-LM candidate assembly for 2-Comp Extravascular (baseline & +t_lag). */
export function assembleExtravascularTwoCompCandidate(
  args: AssembleTwoCompEvCandidateArgs,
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
    doseOverVc,
    k10,
    k12,
    k21,
    ka,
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
    kind: 'extravascular-2comp',
    doseOverVc,
    k10,
    k12,
    k21,
    ka,
    ...(tLag !== undefined ? { tLag } : {}),
    ...(tau !== null ? { steadyStateInterval: tau } : {}),
  };
  const curveDisplay: Extract<ModelCurveParameters, { readonly kind: 'extravascular-2comp' }> = {
    kind: 'extravascular-2comp',
    doseOverVc: displayUnits.concentration.fromBase(doseOverVc),
    k10: displayUnits.rateConstant.fromBase(k10),
    k12: displayUnits.rateConstant.fromBase(k12),
    k21: displayUnits.rateConstant.fromBase(k21),
    ka: displayUnits.rateConstant.fromBase(ka),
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
  const combinedWarnings: ModelWarning[] = [...extraWarnings];
  if (ka < macro.beta) {
    const kaDisp = displayUnits.rateConstant.fromBase(ka);
    const betaDisp = displayUnits.rateConstant.fromBase(macro.beta);
    combinedWarnings.push({
      code: 'FLIP_FLOP_KINETICS',
      severity: 'warning',
      message: `Flip-flop kinetics warning (ka = ${kaDisp.toPrecision(3)} < β = ${betaDisp.toPrecision(3)} ${displayUnits.rateConstant.label}): the Terminal Phase slope reflects slow absorption (ka) rather than systemic elimination (β).`,
    });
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
      buildExtravascularTwoCompSteps({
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

export function evaluateMicroNaturalDerivatives(
  s0: number,
  k10: number,
  k12: number,
  k21: number,
  ka: number,
  time: number,
  tau: number | null = null,
  tLag = 0,
): readonly [number, number, number, number, number] {
  const evalUnit = (pK10: number, pK12: number, pK21: number, pKa: number) =>
    tau !== null
      ? evaluateSteadyStateTwoCompExtravascularUnit(pK10, pK12, pK21, pKa, time, tau, tLag)
      : evaluateTwoCompExtravascularUnit(pK10, pK12, pK21, pKa, time - tLag);

  if (tau === null && time - tLag <= 0) {
    return [0, 0, 0, 0, 0];
  }
  const unit = evalUnit(k10, k12, k21, ka);
  const hK10 = 1e-6 * Math.max(k10, 1e-4);
  const hK12 = 1e-6 * Math.max(k12, 1e-4);
  const hK21 = 1e-6 * Math.max(k21, 1e-4);
  const hKa = 1e-6 * Math.max(ka, 1e-4);

  const dK10 = (s0 * (evalUnit(k10 + hK10, k12, k21, ka) - evalUnit(k10 - hK10, k12, k21, ka))) / (2 * hK10);
  const dK12 = (s0 * (evalUnit(k10, k12 + hK12, k21, ka) - evalUnit(k10, k12 - hK12, k21, ka))) / (2 * hK12);
  const dK21 = (s0 * (evalUnit(k10, k12, k21 + hK21, ka) - evalUnit(k10, k12, k21 - hK21, ka))) / (2 * hK21);
  const dKa = (s0 * (evalUnit(k10, k12, k21, ka + hKa) - evalUnit(k10, k12, k21, ka - hKa))) / (2 * hKa);

  return [unit, dK10, dK12, dK21, dKa];
}

function runExtravascularTwoCompLm(
  seed: TwoCompExtravascularMicroSeed,
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
  tau: number | null,
): LevenbergMarquardtResult {
  return solveLevenbergMarquardt({
    initialParams: seed.map((v) => Math.log(Math.max(v, 1e-10))),
    lowerBounds: [-30, -15, -15, -15, -15],
    upperBounds: [30, 10, 10, 10, 10],
    maxIterations: 250,
    evaluateResiduals: ([lnS0, lnK10, lnK12, lnK21, lnKa]) => {
      const s0 = Math.exp(lnS0!);
      const k10 = Math.exp(lnK10!);
      const k12 = Math.exp(lnK12!);
      const k21 = Math.exp(lnK21!);
      const ka = Math.exp(lnKa!);
      return activePoints.map((pt, i) => {
        const unit =
          tau !== null
            ? evaluateSteadyStateTwoCompExtravascularUnit(k10, k12, k21, ka, pt.timeHours, tau)
            : evaluateTwoCompExtravascularUnit(k10, k12, k21, ka, pt.timeHours);
        return sqrtWeights[i]! * (pt.concentrationBase - s0 * unit);
      });
    },
    evaluateJacobian: ([lnS0, lnK10, lnK12, lnK21, lnKa]) => {
      const s0 = Math.exp(lnS0!);
      const k10 = Math.exp(lnK10!);
      const k12 = Math.exp(lnK12!);
      const k21 = Math.exp(lnK21!);
      const ka = Math.exp(lnKa!);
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
        );
        return [
          -sw * s0 * dS0,
          -sw * k10 * dK10,
          -sw * k12 * dK12,
          -sw * k21 * dK21,
          -sw * ka * dKa,
        ];
      });
    },
  });
}

export function fitExtravascularTwoCompartment(args: {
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

  const label = '2-Compartment Linear (Extravascular)';
  const shortLabel = '2-Comp Extravascular';
  const apparentParameters = bioavailability === null;
  const tau = resolveValidSteadyStateInterval(steadyStateIntervalHours);

  if (activePoints.length < MIN_TWO_COMP_EXTRAVASCULAR_OBSERVATIONS) {
    return buildSkippedCandidate({
      modelId: '2comp-extravascular',
      route: 'extravascular',
      label,
      shortLabel,
      parameterCount: 5,
      apparentParameters,
      skipReason: `2-Compartment Extravascular model skipped: requires at least ${MIN_TWO_COMP_EXTRAVASCULAR_OBSERVATIONS} positive Observations (n > p, p = 5); only ${activePoints.length} available.`,
    });
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const seeds = buildExtravascularTwoCompSeeds({
    activePoints,
    feathering,
    sqrtWeights,
    flipFlop,
    steadyStateIntervalHours: tau,
  });

  let bestLm = runMultiSeedLevenbergMarquardt(seeds, (seed) =>
    runExtravascularTwoCompLm(seed, activePoints, sqrtWeights, tau),
  );

  const rawParams: TwoCompExtravascularMicroSeed = [
    Math.exp(bestLm.params[0]!),
    Math.exp(bestLm.params[1]!),
    Math.exp(bestLm.params[2]!),
    Math.exp(bestLm.params[3]!),
    Math.exp(bestLm.params[4]!),
  ];

  const canonical = canonicalizeTwoCompExtravascularBranch(rawParams, flipFlop);
  let [doseOverVc, k10, k12, k21, ka] = canonical.params;
  if (canonical.swapped) {
    const polished = runExtravascularTwoCompLm(canonical.params, activePoints, sqrtWeights, tau);
    if (polished.sse <= bestLm.sse * (1 + 1e-6)) {
      bestLm = polished;
      doseOverVc = Math.exp(polished.params[0]!);
      k10 = Math.exp(polished.params[1]!);
      k12 = Math.exp(polished.params[2]!);
      k21 = Math.exp(polished.params[3]!);
      ka = Math.exp(polished.params[4]!);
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
    );
    return [sw * dS0, sw * dK10, sw * dK12, sw * dK21, sw * dKa];
  });

  return assembleExtravascularTwoCompCandidate({
    modelId: '2comp-extravascular',
    label,
    shortLabel,
    parameterCount: 5,
    activePoints,
    doseMg,
    bioavailability,
    weightingScheme,
    doseOverVc,
    k10,
    k12,
    k21,
    ka,
    steadyStateIntervalHours: tau,
    lm: bestLm,
    weightedNaturalJacobian,
    displayUnits,
  });
}

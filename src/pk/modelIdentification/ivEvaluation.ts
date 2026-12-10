import {
  buildSkippedCandidate,
  getCandidateMacroBase,
  type ModelCandidateResult,
} from '../compartmental/compartmentalTypes';
import { areTimesEqual } from '../profile/dosingHistory';
import { type FeatheringResult } from '../feathering/feathering';
import { fitIvBolusOneCompartment } from '../iv/ivBolusOneComp';
import { fitIvBolusThreeCompartment } from '../iv/ivBolusThreeComp';
import { fitIvBolusTwoCompartment } from '../iv/ivBolusTwoComp';
import {
  computeIvBolusDoubleFeathering,
  computeIvInfusionDoubleFeathering,
} from '../feathering/ivDoubleFeathering';
import { fitIvInfusionOneCompartment } from '../iv/ivInfusionOneComp';
import { fitIvInfusionThreeCompartment } from '../iv/ivInfusionThreeComp';
import { fitIvInfusionTwoCompartment } from '../iv/ivInfusionTwoComp';
import {
  fitIvBolusMichaelisMenten,
  fitIvInfusionMichaelisMenten,
} from '../michaelisMenten/michaelisMentenIvFitters';
import { type QuantifiablePoint, type TerminalPhaseResult } from '../nca/terminalPhase';
import {
  getRegimenSteadyStateInterval,
  type LinearDosingRegimen,
} from '../kinetics/dosingRegimen';
import {
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type StructuralModelId,
  type WeightingScheme,
} from '../core/types';

export const STEADY_STATE_MM_SKIP_REASON =
  'Steady-State Interval Non-Linear Elimination (Michaelis–Menten periodic shooting) is not yet enabled; evaluating exact linear steady-state models.';

/** Shared helper for skipping non-linear Michaelis–Menten candidates on Steady-State Interval profiles (until V2.9). */
export function buildSteadyStateSkippedMmCandidate(args: {
  readonly modelId: StructuralModelId;
  readonly route: AdministrationRoute;
  readonly label: string;
  readonly shortLabel: string;
  readonly parameterCount: number;
  readonly apparentParameters?: boolean;
}): ModelCandidateResult {
  return buildSkippedCandidate({
    ...args,
    skipReason: STEADY_STATE_MM_SKIP_REASON,
  });
}

export function evaluateIvBolusCandidates(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly weightingScheme: WeightingScheme;
  readonly terminalPhase: TerminalPhaseResult;
  readonly regimen: LinearDosingRegimen;
  readonly displayUnits: DerivedDisplayUnits;
}): { readonly feathering: FeatheringResult; readonly candidates: readonly ModelCandidateResult[] } {
  const {
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    terminalPhase,
    regimen,
    displayUnits,
  } = args;
  const steadyStateIntervalHours = getRegimenSteadyStateInterval(regimen);

  const bolusFeatheringPoints =
    steadyStateIntervalHours !== null
      ? activePoints.filter((pt) => !areTimesEqual(pt.timeHours, 0))
      : activePoints;

  const feathering = computeIvBolusDoubleFeathering(
    bolusFeatheringPoints,
    terminalPhase,
    displayUnits,
    steadyStateIntervalHours,
  );

  const oneComp = fitIvBolusOneCompartment({
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    regimen,
    displayUnits,
  });
  const oneCompBase = getCandidateMacroBase(oneComp);
  const twoComp = fitIvBolusTwoCompartment({
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    oneCompBase,
    regimen,
    displayUnits,
  });
  const threeComp = fitIvBolusThreeCompartment({
    activePoints,
    effectiveDoseMg,
    weightingScheme,
    feathering,
    oneCompBase,
    twoCompBase: getCandidateMacroBase(twoComp),
    regimen,
    displayUnits,
  });
  const mmBolus =
    regimen.kind !== 'single'
      ? buildSteadyStateSkippedMmCandidate({
          modelId: '1comp-mm-iv-bolus',
          route: 'iv-bolus',
          label: '1-Compartment Michaelis–Menten (IV Bolus)',
          shortLabel: '1-Comp MM (IV Bolus)',
          parameterCount: 3,
        })
      : fitIvBolusMichaelisMenten({
          activePoints,
          effectiveDoseMg,
          weightingScheme,
          feathering,
          displayUnits,
        });

  return {
    feathering,
    candidates: [oneComp, twoComp, threeComp, mmBolus],
  };
}

export function evaluateIvInfusionCandidates(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly effectiveDoseMg: number;
  readonly tInfBase: number;
  readonly tInfAutoEstimated: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly terminalPhase: TerminalPhaseResult;
  readonly regimen: LinearDosingRegimen;
  readonly displayUnits: DerivedDisplayUnits;
}): { readonly feathering: FeatheringResult; readonly candidates: readonly ModelCandidateResult[] } {
  const {
    activePoints,
    effectiveDoseMg,
    tInfBase,
    tInfAutoEstimated,
    weightingScheme,
    terminalPhase,
    regimen,
    displayUnits,
  } = args;
  const steadyStateIntervalHours = getRegimenSteadyStateInterval(regimen);

  const feathering = computeIvInfusionDoubleFeathering(
    activePoints,
    terminalPhase,
    tInfBase,
    displayUnits,
    steadyStateIntervalHours,
  );

  const oneCompInf = fitIvInfusionOneCompartment({
    activePoints,
    effectiveDoseMg,
    tInfBase,
    tInfAutoEstimated,
    weightingScheme,
    feathering,
    regimen,
    displayUnits,
  });
  const oneCompInfBase = getCandidateMacroBase(oneCompInf);
  const twoCompInf = fitIvInfusionTwoCompartment({
    activePoints,
    effectiveDoseMg,
    tInfBase,
    tInfAutoEstimated,
    weightingScheme,
    feathering,
    oneCompBase: oneCompInfBase,
    regimen,
    displayUnits,
  });
  const threeCompInf = fitIvInfusionThreeCompartment({
    activePoints,
    effectiveDoseMg,
    tInfBase,
    tInfAutoEstimated,
    weightingScheme,
    feathering,
    oneCompBase: oneCompInfBase,
    twoCompBase: getCandidateMacroBase(twoCompInf),
    regimen,
    displayUnits,
  });
  const mmInf =
    regimen.kind !== 'single'
      ? buildSteadyStateSkippedMmCandidate({
          modelId: '1comp-mm-iv-infusion',
          route: 'iv-infusion',
          label: '1-Compartment Michaelis–Menten (IV Infusion)',
          shortLabel: '1-Comp MM (IV Infusion)',
          parameterCount: tInfAutoEstimated ? 4 : 3,
        })
      : fitIvInfusionMichaelisMenten({
          activePoints,
          effectiveDoseMg,
          tInfBase,
          tInfAutoEstimated,
          weightingScheme,
          feathering,
          displayUnits,
        });

  return {
    feathering,
    candidates: [oneCompInf, twoCompInf, threeCompInf, mmInf],
  };
}

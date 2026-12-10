import {
  buildSkippedCandidate,
  getCandidateMacroBase,
  type ModelCandidateResult,
} from '../compartmental/compartmentalTypes';
import { type FeatheringResult } from '../feathering/feathering';
import { computeLinearStage1 } from '../feathering/linearStage1';
import { fitIvBolusOneCompartment } from '../iv/ivBolusOneComp';
import { fitIvBolusThreeCompartment } from '../iv/ivBolusThreeComp';
import { fitIvBolusTwoCompartment } from '../iv/ivBolusTwoComp';
import { fitIvInfusionOneCompartment } from '../iv/ivInfusionOneComp';
import { fitIvInfusionThreeCompartment } from '../iv/ivInfusionThreeComp';
import { fitIvInfusionTwoCompartment } from '../iv/ivInfusionTwoComp';
import {
  fitIvBolusMichaelisMenten,
  fitIvInfusionMichaelisMenten,
} from '../michaelisMenten/michaelisMentenIvFitters';
import { type QuantifiablePoint, type TerminalPhaseResult } from '../nca/terminalPhase';
import { type LinearDosingRegimen } from '../kinetics/dosingRegimen';
import {
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type StructuralModelId,
  type WeightingScheme,
} from '../core/types';

const MULTI_DOSE_MM_SKIP_REASONS: Readonly<
  Record<Exclude<LinearDosingRegimen['kind'], 'single'>, string>
> = {
  'steady-state':
    'Steady-State Interval Non-Linear Elimination (Michaelis–Menten periodic shooting) is not yet enabled; evaluating exact linear steady-state models.',
  history:
    'Dosing History Non-Linear Elimination (piecewise RK4 Michaelis–Menten) is not yet enabled; evaluating exact linear superposition models.',
};

/**
 * Michaelis–Menten candidates run only on single-dose profiles until multi-dose Non-Linear
 * Elimination lands (#46): any other regimen yields a skipped candidate saying why.
 */
export function isMichaelisMentenSupportedRegimen(
  regimen: LinearDosingRegimen,
): regimen is Extract<LinearDosingRegimen, { readonly kind: 'single' }> {
  return regimen.kind === 'single';
}

/** Skipped Michaelis–Menten candidate for a multi-dose regimen (until #46). */
export function buildMultiDoseSkippedMmCandidate(args: {
  readonly regimen: Exclude<LinearDosingRegimen, { readonly kind: 'single' }>;
  readonly modelId: StructuralModelId;
  readonly route: AdministrationRoute;
  readonly label: string;
  readonly shortLabel: string;
  readonly parameterCount: number;
  readonly apparentParameters?: boolean;
}): ModelCandidateResult {
  return buildSkippedCandidate({
    ...args,
    skipReason: MULTI_DOSE_MM_SKIP_REASONS[args.regimen.kind],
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

  const feathering = computeLinearStage1({
    route: 'iv-bolus',
    regimen,
    activePoints,
    terminalPhase,
    weightingScheme,
    displayUnits,
  });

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
    !isMichaelisMentenSupportedRegimen(regimen)
      ? buildMultiDoseSkippedMmCandidate({
          regimen,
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

  const feathering = computeLinearStage1({
    route: 'iv-infusion',
    regimen,
    activePoints,
    terminalPhase,
    tInfBase,
    weightingScheme,
    displayUnits,
  });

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
    !isMichaelisMentenSupportedRegimen(regimen)
      ? buildMultiDoseSkippedMmCandidate({
          regimen,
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

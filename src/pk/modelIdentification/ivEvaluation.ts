import { getCandidateMacroBase, type ModelCandidateResult } from '../compartmental/compartmentalTypes';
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
import { fitMichaelisMentenRegimen } from '../michaelisMenten/michaelisMentenRegimenFitter';
import { getMmLinearSeed } from '../michaelisMenten/michaelisMentenRegimenSeeds';
import { type QuantifiablePoint, type TerminalPhaseResult } from '../nca/terminalPhase';
import { type LinearDosingRegimen } from '../kinetics/dosingRegimen';
import { type DerivedDisplayUnits, type WeightingScheme } from '../core/types';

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
    regimen.kind === 'single'
      ? fitIvBolusMichaelisMenten({
          activePoints,
          effectiveDoseMg,
          weightingScheme,
          feathering,
          displayUnits,
        })
      : fitMichaelisMentenRegimen({
          modelId: '1comp-mm-iv-bolus',
          regimen,
          activePoints,
          weightingScheme,
          displayUnits,
          doseMg: effectiveDoseMg,
          linearSeed: getMmLinearSeed(oneComp),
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
    regimen.kind === 'single'
      ? fitIvInfusionMichaelisMenten({
          activePoints,
          effectiveDoseMg,
          tInfBase,
          tInfAutoEstimated,
          weightingScheme,
          feathering,
          displayUnits,
        })
      : fitMichaelisMentenRegimen({
          modelId: '1comp-mm-iv-infusion',
          regimen,
          activePoints,
          weightingScheme,
          displayUnits,
          doseMg: effectiveDoseMg,
          infusion: { tInfBase, tInfAutoEstimated },
          linearSeed: getMmLinearSeed(oneCompInf),
        });

  return {
    feathering,
    candidates: [oneCompInf, twoCompInf, threeCompInf, mmInf],
  };
}

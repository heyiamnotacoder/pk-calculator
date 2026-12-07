import {
  estimateMichaelisMentenTwoPoint,
  isPositiveFinite,
  resolveStandaloneManualMmParameters,
  resolveValidSaltFactor,
  SALT_FACTOR_ERROR_MESSAGE,
  simulateMichaelisMentenRegimen,
  solveMichaelisMentenTargetDose,
  type DosingRegimenStyle,
  type DosingSourceKind,
  type LinkedMmExtractionResult,
  type MmParameterResolutionResult,
  type MmTargetDoseSolution,
  type RegimenSimulationResult,
  type ResolvedMmPkParameters,
} from '../../pk';
import { type ClinicalDosingState } from './clinicalDosingReducer';
import { parseStrictOptionalNumber } from './clinicalDosingViewSelector';

export function selectEffectiveMmSourceMode(
  state: ClinicalDosingState,
  linkedExtraction: LinkedMmExtractionResult,
): DosingSourceKind {
  if (state.mmSourcePreference !== null) {
    return state.mmSourcePreference;
  }
  return linkedExtraction.status === 'ready' ? 'linked' : 'standalone';
}

export interface ActiveMmClinicalDosingView {
  readonly effectiveSource: DosingSourceKind;
  readonly linkedExtraction: LinkedMmExtractionResult;
  readonly standaloneResolution: MmParameterResolutionResult | null;
  readonly activeParams: ResolvedMmPkParameters | null;
  readonly linkedSaltError: string | null;
  readonly effectiveRegimenStyle: DosingRegimenStyle;
  readonly solution: MmTargetDoseSolution | null;
  readonly simulation: RegimenSimulationResult | null;
  readonly hasResults: boolean;
}

export function selectHasMmDosingResults(
  state: ClinicalDosingState,
  solution: MmTargetDoseSolution | null,
): boolean {
  if (!solution) return false;
  return solution.status === 'ok' || (state.mmTargetCssInput.trim() !== '' && solution.errors.length > 0);
}

export function selectActiveMmClinicalDosingView(
  state: ClinicalDosingState,
  linkedExtraction: LinkedMmExtractionResult,
): ActiveMmClinicalDosingView {
  const effectiveSource = selectEffectiveMmSourceMode(state, linkedExtraction);
  const parsedSalt = parseStrictOptionalNumber(state.mmSaltFactorInput);

  let standaloneResolution: MmParameterResolutionResult | null = null;
  let activeParams: ResolvedMmPkParameters | null = null;
  let linkedSaltError: string | null = null;

  if (effectiveSource === 'linked') {
    if (linkedExtraction.params) {
      if (parsedSalt !== null && resolveValidSaltFactor(parsedSalt) === null) {
        linkedSaltError = SALT_FACTOR_ERROR_MESSAGE;
      } else {
        activeParams = {
          ...linkedExtraction.params,
          saltFactor: parsedSalt ?? 1,
        };
      }
    }
  } else if (state.mmStandaloneMode === 'two-point') {
    standaloneResolution = estimateMichaelisMentenTwoPoint({
      route: state.mmRoute,
      units: state.mmUnits,
      bodyWeightKg: parseStrictOptionalNumber(state.mmBodyWeightInput),
      dailyDose1Display: parseStrictOptionalNumber(state.mmDose1Input),
      css1Display: parseStrictOptionalNumber(state.mmCss1Input),
      dailyDose2Display: parseStrictOptionalNumber(state.mmDose2Input),
      css2Display: parseStrictOptionalNumber(state.mmCss2Input),
      saltFactor: parsedSalt,
      bioavailability: parseStrictOptionalNumber(state.mmBioavailabilityInput),
      vdDisplay: parseStrictOptionalNumber(state.mmVdInput),
      kaDisplay: parseStrictOptionalNumber(state.mmKaInput),
      infusionDurationDisplay: parseStrictOptionalNumber(state.mmInfusionDurationInput),
    });
    activeParams = standaloneResolution.params;
  } else {
    standaloneResolution = resolveStandaloneManualMmParameters({
      route: state.mmRoute,
      units: state.mmUnits,
      bodyWeightKg: parseStrictOptionalNumber(state.mmBodyWeightInput),
      vmaxPeriod: state.mmVmaxPeriod,
      vmaxDisplay: parseStrictOptionalNumber(state.mmVmaxInput),
      kmDisplay: parseStrictOptionalNumber(state.mmKmInput),
      vdDisplay: parseStrictOptionalNumber(state.mmVdInput),
      saltFactor: parsedSalt,
      bioavailability: parseStrictOptionalNumber(state.mmBioavailabilityInput),
      kaDisplay: parseStrictOptionalNumber(state.mmKaInput),
      infusionDurationDisplay: parseStrictOptionalNumber(state.mmInfusionDurationInput),
    });
    activeParams = standaloneResolution.params;
  }

  const isExtravascular = activeParams?.route === 'extravascular';
  const effectiveRegimenStyle: DosingRegimenStyle = isExtravascular
    ? 'intermittent'
    : state.mmRegimenStyle;

  let solution: MmTargetDoseSolution | null = null;
  let simulation: RegimenSimulationResult | null = null;

  if (activeParams) {
    solution = solveMichaelisMentenTargetDose(activeParams, {
      targetCssDisplay: parseStrictOptionalNumber(state.mmTargetCssInput),
      regimenStyle: effectiveRegimenStyle,
      intervalDisplay: parseStrictOptionalNumber(state.mmIntervalInput),
      currentDailyDoseDisplay: parseStrictOptionalNumber(state.mmCurrentDailyDoseInput),
      currentCssDisplay: parseStrictOptionalNumber(state.mmCurrentCssInput),
      targetBandLowDisplay: parseStrictOptionalNumber(state.mmBandLowInput),
      targetBandHighDisplay: parseStrictOptionalNumber(state.mmBandHighInput),
      includeLoadingDose: state.mmIncludeLoadingDose,
    });

    if (solution.status === 'ok' && solution.targetCss && isPositiveFinite(activeParams.vdBase)) {
      const doseOrRateBase =
        solution.regimenStyle === 'continuous-infusion'
          ? solution.requiredPrescribedRate!.base
          : solution.maintenanceDosePerInterval!.base;

      simulation = simulateMichaelisMentenRegimen({
        params: activeParams,
        regimenStyle: solution.regimenStyle,
        maintenanceDoseOrRateBase: doseOrRateBase,
        intervalHours: solution.interval?.base,
        infusionDurationHours: activeParams.infusionDurationBase,
        loadingDoseBase: solution.loadingDose?.base ?? null,
        useLoadingDose: state.mmIncludeLoadingDose && solution.loadingDose !== null,
        initialConcentrationBase: solution.currentCss?.base ?? 0,
        timeTo90SteadyStateHours: solution.timeTo90PercentSteadyState?.base ?? null,
        targetOverlay: {
          kind: 'single-target',
          targetDisplay: solution.targetCss.display,
          observedDisplay: solution.currentCss?.display,
          bandLowDisplay: solution.targetBandLowDisplay ?? undefined,
          bandHighDisplay: solution.targetBandHighDisplay ?? undefined,
          bandLabel: solution.targetBandIsDefault ? '±20% Target Band' : 'Target Band',
        },
      });
    }
  }

  return {
    effectiveSource,
    linkedExtraction,
    standaloneResolution,
    activeParams,
    linkedSaltError,
    effectiveRegimenStyle,
    solution,
    simulation,
    hasResults: selectHasMmDosingResults(state, solution),
  };
}

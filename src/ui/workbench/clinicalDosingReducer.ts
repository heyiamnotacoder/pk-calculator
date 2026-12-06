import {
  resolveStandaloneLinearParameters,
  simulateLinearRegimen,
  solveLinearDoseAdjustment,
  solveTargetCssAvg,
  solveTargetPeakTrough,
  type AdministrationRoute,
  type DoseAdjustmentSolution,
  type DosingRegimenStyle,
  type DosingSourceKind,
  type LinearDosingMode,
  type LinearRegimenSimulationResult,
  type LinkedLinearExtractionResult,
  type ProfileUnits,
  type ResolvedLinearPkParameters,
  type StandaloneParamMode,
  type StandaloneParameterResolutionResult,
  type TargetCssSolution,
  type TargetPeakTroughSolution,
} from '../../pk';
import { parseOptionalFiniteNumber } from './workbenchState';

export interface ClinicalDosingState {
  readonly sourcePreference: DosingSourceKind | null;
  readonly mode: LinearDosingMode;
  readonly standaloneParamMode: StandaloneParamMode;
  readonly standaloneRoute: AdministrationRoute;
  readonly standaloneUnits: ProfileUnits;
  readonly standaloneBodyWeightInput: string;
  readonly standaloneClInput: string;
  readonly standaloneVdInput: string;
  readonly standaloneKeInput: string;
  readonly standaloneTHalfInput: string;
  readonly standaloneBioavailabilityInput: string;
  readonly standaloneInfusionDurationInput: string;
  readonly standaloneKaInput: string;
  readonly targetCssInput: string;
  readonly cssRegimenStyle: DosingRegimenStyle;
  readonly cssIntervalInput: string;
  readonly cssInfusionDurationInput: string;
  readonly includeLoadingDose: boolean;
  readonly targetPeakInput: string;
  readonly targetTroughInput: string;
  readonly peakTroughIntervalInput: string;
  readonly peakTroughInfusionDurationInput: string;
  readonly adjustmentRegimenStyle: DosingRegimenStyle;
  readonly currentDoseInput: string;
  readonly currentIntervalInput: string;
  readonly targetIntervalInput: string;
  readonly observedCssInput: string;
  readonly adjustTargetCssInput: string;
  readonly includeLoadingBoost: boolean;
}

export type ClinicalDosingTextField =
  | 'standaloneBodyWeightInput'
  | 'standaloneClInput'
  | 'standaloneVdInput'
  | 'standaloneKeInput'
  | 'standaloneTHalfInput'
  | 'standaloneBioavailabilityInput'
  | 'standaloneInfusionDurationInput'
  | 'standaloneKaInput'
  | 'targetCssInput'
  | 'cssIntervalInput'
  | 'cssInfusionDurationInput'
  | 'targetPeakInput'
  | 'targetTroughInput'
  | 'peakTroughIntervalInput'
  | 'peakTroughInfusionDurationInput'
  | 'currentDoseInput'
  | 'currentIntervalInput'
  | 'targetIntervalInput'
  | 'observedCssInput'
  | 'adjustTargetCssInput';

export type ClinicalDosingAction =
  | { readonly type: 'SET_SOURCE_PREFERENCE'; readonly source: DosingSourceKind | null }
  | { readonly type: 'SET_MODE'; readonly mode: LinearDosingMode }
  | { readonly type: 'SET_STANDALONE_PARAM_MODE'; readonly paramMode: StandaloneParamMode }
  | { readonly type: 'SET_STANDALONE_ROUTE'; readonly route: AdministrationRoute }
  | { readonly type: 'UPDATE_STANDALONE_UNITS'; readonly patch: Partial<ProfileUnits> }
  | { readonly type: 'SET_CSS_REGIMEN_STYLE'; readonly style: DosingRegimenStyle }
  | { readonly type: 'SET_ADJUSTMENT_REGIMEN_STYLE'; readonly style: DosingRegimenStyle }
  | { readonly type: 'TOGGLE_INCLUDE_LOADING_DOSE' }
  | { readonly type: 'TOGGLE_INCLUDE_LOADING_BOOST' }
  | {
      readonly type: 'SET_FIELD';
      readonly field: ClinicalDosingTextField;
      readonly value: string;
    }
  | { readonly type: 'RESET_CLINICAL_DOSING' };

export function createInitialClinicalDosingState(): ClinicalDosingState {
  return {
    sourcePreference: null,
    mode: 'target-css',
    standaloneParamMode: 'cl-vd',
    standaloneRoute: 'iv-bolus',
    standaloneUnits: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    standaloneBodyWeightInput: '',
    standaloneClInput: '',
    standaloneVdInput: '',
    standaloneKeInput: '',
    standaloneTHalfInput: '',
    standaloneBioavailabilityInput: '1',
    standaloneInfusionDurationInput: '',
    standaloneKaInput: '',
    targetCssInput: '',
    cssRegimenStyle: 'intermittent',
    cssIntervalInput: '12',
    cssInfusionDurationInput: '',
    includeLoadingDose: true,
    targetPeakInput: '',
    targetTroughInput: '',
    peakTroughIntervalInput: '',
    peakTroughInfusionDurationInput: '',
    adjustmentRegimenStyle: 'intermittent',
    currentDoseInput: '',
    currentIntervalInput: '12',
    targetIntervalInput: '',
    observedCssInput: '',
    adjustTargetCssInput: '',
    includeLoadingBoost: false,
  };
}

export function clinicalDosingReducer(
  state: ClinicalDosingState,
  action: ClinicalDosingAction,
): ClinicalDosingState {
  switch (action.type) {
    case 'SET_SOURCE_PREFERENCE':
      return { ...state, sourcePreference: action.source };
    case 'SET_MODE':
      return { ...state, mode: action.mode };
    case 'SET_STANDALONE_PARAM_MODE':
      return { ...state, standaloneParamMode: action.paramMode };
    case 'SET_STANDALONE_ROUTE':
      return {
        ...state,
        standaloneRoute: action.route,
        cssRegimenStyle:
          action.route === 'extravascular' ? 'intermittent' : state.cssRegimenStyle,
      };
    case 'UPDATE_STANDALONE_UNITS':
      return {
        ...state,
        standaloneUnits: { ...state.standaloneUnits, ...action.patch },
      };
    case 'SET_CSS_REGIMEN_STYLE':
      return { ...state, cssRegimenStyle: action.style };
    case 'SET_ADJUSTMENT_REGIMEN_STYLE':
      return { ...state, adjustmentRegimenStyle: action.style };
    case 'TOGGLE_INCLUDE_LOADING_DOSE':
      return { ...state, includeLoadingDose: !state.includeLoadingDose };
    case 'TOGGLE_INCLUDE_LOADING_BOOST':
      return { ...state, includeLoadingBoost: !state.includeLoadingBoost };
    case 'SET_FIELD':
      return { ...state, [action.field]: action.value };
    case 'RESET_CLINICAL_DOSING':
      return createInitialClinicalDosingState();
  }
}

export function selectEffectiveSourceMode(
  state: ClinicalDosingState,
  linkedExtraction: LinkedLinearExtractionResult,
): DosingSourceKind {
  if (state.sourcePreference !== null) {
    return state.sourcePreference;
  }
  if (linkedExtraction.status === 'ready' || linkedExtraction.status === 'non-linear-profile') {
    return 'linked';
  }
  return 'standalone';
}

export interface ActiveClinicalDosingView {
  readonly effectiveSource: DosingSourceKind;
  readonly linkedExtraction: LinkedLinearExtractionResult;
  readonly standaloneResolution: StandaloneParameterResolutionResult | null;
  readonly activeParams: ResolvedLinearPkParameters | null;
  readonly effectiveCssRegimenStyle: DosingRegimenStyle;
  readonly cssSolution: TargetCssSolution | null;
  readonly peakTroughSolution: TargetPeakTroughSolution | null;
  readonly adjustmentSolution: DoseAdjustmentSolution | null;
  readonly simulation: LinearRegimenSimulationResult | null;
}

export function selectActiveClinicalDosingView(
  state: ClinicalDosingState,
  linkedExtraction: LinkedLinearExtractionResult,
): ActiveClinicalDosingView {
  const effectiveSource = selectEffectiveSourceMode(state, linkedExtraction);

  let standaloneResolution: StandaloneParameterResolutionResult | null = null;
  let activeParams: ResolvedLinearPkParameters | null = null;

  if (effectiveSource === 'linked') {
    activeParams = linkedExtraction.params;
  } else {
    standaloneResolution = resolveStandaloneLinearParameters({
      paramMode: state.standaloneParamMode,
      route: state.standaloneRoute,
      units: state.standaloneUnits,
      bodyWeightKg: parseOptionalFiniteNumber(state.standaloneBodyWeightInput),
      clDisplay: parseOptionalFiniteNumber(state.standaloneClInput),
      vdDisplay: parseOptionalFiniteNumber(state.standaloneVdInput),
      keDisplay: parseOptionalFiniteNumber(state.standaloneKeInput),
      tHalfDisplay: parseOptionalFiniteNumber(state.standaloneTHalfInput),
      bioavailability: parseOptionalFiniteNumber(state.standaloneBioavailabilityInput),
      infusionDurationDisplay: parseOptionalFiniteNumber(state.standaloneInfusionDurationInput),
      kaDisplay: parseOptionalFiniteNumber(state.standaloneKaInput),
    });
    activeParams = standaloneResolution.params;
  }

  const effectiveCssRegimenStyle: DosingRegimenStyle =
    activeParams?.route === 'extravascular' ? 'intermittent' : state.cssRegimenStyle;

  let cssSolution: TargetCssSolution | null = null;
  let peakTroughSolution: TargetPeakTroughSolution | null = null;
  let adjustmentSolution: DoseAdjustmentSolution | null = null;
  let simulation: LinearRegimenSimulationResult | null = null;

  if (state.mode === 'target-css' && activeParams) {
    cssSolution = solveTargetCssAvg(activeParams, {
      targetCssDisplay: parseOptionalFiniteNumber(state.targetCssInput),
      regimenStyle: effectiveCssRegimenStyle,
      intervalDisplay: parseOptionalFiniteNumber(state.cssIntervalInput),
      infusionDurationDisplay: parseOptionalFiniteNumber(state.cssInfusionDurationInput),
      includeLoadingDose: state.includeLoadingDose,
    });

    if (cssSolution.status === 'ok' && cssSolution.targetCss) {
      const doseOrRateBase =
        cssSolution.regimenStyle === 'continuous-infusion'
          ? cssSolution.infusionRate!.base
          : cssSolution.maintenanceDose!.base;
      simulation = simulateLinearRegimen({
        params: activeParams,
        regimenStyle: cssSolution.regimenStyle,
        maintenanceDoseOrRateBase: doseOrRateBase,
        intervalHours: cssSolution.interval?.base,
        infusionDurationHours: cssSolution.infusionDuration?.base ?? null,
        loadingDoseBase: cssSolution.loadingDose?.base ?? null,
        useLoadingDose: state.includeLoadingDose,
        targetOverlay: {
          kind: 'single-target',
          targetDisplay: cssSolution.targetCss.display,
        },
      });
    }
  } else if (state.mode === 'peak-trough' && activeParams) {
    peakTroughSolution = solveTargetPeakTrough(activeParams, {
      targetPeakDisplay: parseOptionalFiniteNumber(state.targetPeakInput),
      targetTroughDisplay: parseOptionalFiniteNumber(state.targetTroughInput),
      intervalDisplay: parseOptionalFiniteNumber(state.peakTroughIntervalInput),
      infusionDurationDisplay: parseOptionalFiniteNumber(state.peakTroughInfusionDurationInput),
      includeLoadingDose: state.includeLoadingDose,
    });

    if (
      peakTroughSolution.status === 'ok' &&
      peakTroughSolution.maintenanceDose &&
      peakTroughSolution.selectedInterval &&
      peakTroughSolution.targetPeak &&
      peakTroughSolution.targetTrough
    ) {
      simulation = simulateLinearRegimen({
        params: activeParams,
        regimenStyle: 'intermittent',
        maintenanceDoseOrRateBase: peakTroughSolution.maintenanceDose.base,
        intervalHours: peakTroughSolution.selectedInterval.base,
        infusionDurationHours: peakTroughSolution.infusionDuration?.base ?? null,
        loadingDoseBase: peakTroughSolution.loadingDose?.base ?? null,
        useLoadingDose: state.includeLoadingDose,
        targetOverlay: {
          kind: 'window',
          peakTargetDisplay: peakTroughSolution.targetPeak.display,
          troughTargetDisplay: peakTroughSolution.targetTrough.display,
        },
      });
    }
  } else if (state.mode === 'dose-adjustment') {
    // Allow dose adjustment in standalone even if full PK params aren't entered; in linked mode, block only if linked profile is Non-Linear
    const blockedByNonLinear =
      effectiveSource === 'linked' && linkedExtraction.status === 'non-linear-profile';
    if (!blockedByNonLinear) {
      adjustmentSolution = solveLinearDoseAdjustment(activeParams, {
        regimenStyle: state.adjustmentRegimenStyle,
        currentDoseOrRateDisplay: parseOptionalFiniteNumber(state.currentDoseInput),
        currentIntervalDisplay: parseOptionalFiniteNumber(state.currentIntervalInput),
        targetIntervalDisplay: parseOptionalFiniteNumber(state.targetIntervalInput),
        observedCssDisplay: parseOptionalFiniteNumber(state.observedCssInput),
        targetCssDisplay: parseOptionalFiniteNumber(state.adjustTargetCssInput),
        includeLoadingBoost: state.includeLoadingBoost,
        fallbackUnits: state.standaloneUnits,
        fallbackBodyWeightKg: parseOptionalFiniteNumber(state.standaloneBodyWeightInput),
      });

      if (
        adjustmentSolution.status === 'ok' &&
        activeParams &&
        adjustmentSolution.impliedClearance &&
        adjustmentSolution.newDoseOrRate &&
        adjustmentSolution.observedCss &&
        adjustmentSolution.targetCss
      ) {
        const impliedClBase = adjustmentSolution.impliedClearance.base;
        const impliedKeBase = impliedClBase / activeParams.vdBase;
        const impliedParams: ResolvedLinearPkParameters = {
          ...activeParams,
          clBase: impliedClBase,
          keBase: impliedKeBase,
          tHalfBase: Math.LN2 / impliedKeBase,
        };
        simulation = simulateLinearRegimen({
          params: impliedParams,
          regimenStyle: adjustmentSolution.regimenStyle,
          maintenanceDoseOrRateBase: adjustmentSolution.newDoseOrRate.base,
          intervalHours: adjustmentSolution.targetInterval?.base,
          infusionDurationHours: activeParams.infusionDurationBase,
          loadingDoseBase: adjustmentSolution.catchUpLoadingBoost?.base ?? null,
          useLoadingDose:
            state.includeLoadingBoost && adjustmentSolution.catchUpLoadingBoost !== null,
          initialConcentrationBase: adjustmentSolution.observedCss.base,
          targetOverlay: {
            kind: 'single-target',
            targetDisplay: adjustmentSolution.targetCss.display,
            observedDisplay: adjustmentSolution.observedCss.display,
          },
        });
      }
    }
  }

  return {
    effectiveSource,
    linkedExtraction,
    standaloneResolution,
    activeParams,
    effectiveCssRegimenStyle,
    cssSolution,
    peakTroughSolution,
    adjustmentSolution,
    simulation,
  };
}

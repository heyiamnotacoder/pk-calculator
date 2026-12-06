import {
  getDerivedDisplayUnits,
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type DosingRegimenStyle,
  type DosingSourceKind,
  type LinearDosingMode,
  type ProfileUnits,
  type StandaloneParamMode,
} from '../../pk';
import { parseOptionalPositiveNumber } from './workbenchState';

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

/**
 * Shared display-unit resolver for standalone Clinical Dosing forms, reusing parseOptionalPositiveNumber
 * so invalid or negative body weight text never silently coerces into a negative weight.
 */
export function getStandaloneDisplayUnits(state: ClinicalDosingState): DerivedDisplayUnits {
  const validWeight = parseOptionalPositiveNumber(state.standaloneBodyWeightInput);
  return getDerivedDisplayUnits(state.standaloneUnits, {
    bodyWeightKg: validWeight ?? 70,
  });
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
        adjustmentRegimenStyle:
          action.route === 'extravascular' ? 'intermittent' : state.adjustmentRegimenStyle,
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

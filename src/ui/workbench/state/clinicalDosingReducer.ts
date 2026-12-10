import {
  getDerivedDisplayUnits,
  type AdministrationRoute,
  type ClinicalDosingMode,
  type DerivedDisplayUnits,
  type DosingRegimenStyle,
  type DosingSourceKind,
  type MmStandaloneParamMode,
  type MmVmaxInputPeriod,
  type ProfileUnits,
  type StandaloneParamMode,
} from '../../../pk';
import { parseOptionalPositiveNumber } from './workbenchState';

export interface ClinicalDosingState {
  readonly sourcePreference: DosingSourceKind | null;
  readonly mode: ClinicalDosingMode;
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
  // Michaelis–Menten (Non-Linear Elimination) Clinical Dosing inputs
  readonly mmSourcePreference: DosingSourceKind | null;
  readonly mmStandaloneMode: MmStandaloneParamMode;
  readonly mmRoute: AdministrationRoute;
  readonly mmUnits: ProfileUnits;
  readonly mmBodyWeightInput: string;
  readonly mmVmaxPeriod: MmVmaxInputPeriod;
  readonly mmVmaxInput: string;
  readonly mmKmInput: string;
  readonly mmVdInput: string;
  readonly mmSaltFactorInput: string;
  readonly mmBioavailabilityInput: string;
  readonly mmKaInput: string;
  readonly mmInfusionDurationInput: string;
  readonly mmDose1Input: string;
  readonly mmCss1Input: string;
  readonly mmDose2Input: string;
  readonly mmCss2Input: string;
  readonly mmTargetCssInput: string;
  readonly mmRegimenStyle: DosingRegimenStyle;
  readonly mmIntervalInput: string;
  readonly mmCurrentDailyDoseInput: string;
  readonly mmCurrentCssInput: string;
  readonly mmBandLowInput: string;
  readonly mmBandHighInput: string;
  readonly mmIncludeLoadingDose: boolean;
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
  | 'adjustTargetCssInput'
  | 'mmBodyWeightInput'
  | 'mmVmaxInput'
  | 'mmKmInput'
  | 'mmVdInput'
  | 'mmSaltFactorInput'
  | 'mmBioavailabilityInput'
  | 'mmKaInput'
  | 'mmInfusionDurationInput'
  | 'mmDose1Input'
  | 'mmCss1Input'
  | 'mmDose2Input'
  | 'mmCss2Input'
  | 'mmTargetCssInput'
  | 'mmIntervalInput'
  | 'mmCurrentDailyDoseInput'
  | 'mmCurrentCssInput'
  | 'mmBandLowInput'
  | 'mmBandHighInput';

export type ClinicalDosingAction =
  | { readonly type: 'SET_SOURCE_PREFERENCE'; readonly source: DosingSourceKind | null }
  | { readonly type: 'SET_MODE'; readonly mode: ClinicalDosingMode }
  | { readonly type: 'SET_STANDALONE_PARAM_MODE'; readonly paramMode: StandaloneParamMode }
  | { readonly type: 'SET_STANDALONE_ROUTE'; readonly route: AdministrationRoute }
  | { readonly type: 'UPDATE_STANDALONE_UNITS'; readonly patch: Partial<ProfileUnits> }
  | { readonly type: 'SET_CSS_REGIMEN_STYLE'; readonly style: DosingRegimenStyle }
  | { readonly type: 'SET_ADJUSTMENT_REGIMEN_STYLE'; readonly style: DosingRegimenStyle }
  | { readonly type: 'TOGGLE_INCLUDE_LOADING_DOSE' }
  | { readonly type: 'TOGGLE_INCLUDE_LOADING_BOOST' }
  | { readonly type: 'SET_MM_SOURCE_PREFERENCE'; readonly source: DosingSourceKind | null }
  | { readonly type: 'SET_MM_STANDALONE_MODE'; readonly mode: MmStandaloneParamMode }
  | { readonly type: 'SET_MM_ROUTE'; readonly route: AdministrationRoute }
  | { readonly type: 'UPDATE_MM_UNITS'; readonly patch: Partial<ProfileUnits> }
  | { readonly type: 'SET_MM_VMAX_PERIOD'; readonly period: MmVmaxInputPeriod }
  | { readonly type: 'SET_MM_REGIMEN_STYLE'; readonly style: DosingRegimenStyle }
  | { readonly type: 'TOGGLE_MM_LOADING_DOSE' }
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
    mmSourcePreference: null,
    mmStandaloneMode: 'two-point',
    mmRoute: 'extravascular',
    mmUnits: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    mmBodyWeightInput: '',
    mmVmaxPeriod: 'day',
    mmVmaxInput: '',
    mmKmInput: '',
    mmVdInput: '',
    mmSaltFactorInput: '1',
    mmBioavailabilityInput: '1',
    mmKaInput: '',
    mmInfusionDurationInput: '',
    mmDose1Input: '',
    mmCss1Input: '',
    mmDose2Input: '',
    mmCss2Input: '',
    mmTargetCssInput: '',
    mmRegimenStyle: 'intermittent',
    mmIntervalInput: '24',
    mmCurrentDailyDoseInput: '',
    mmCurrentCssInput: '',
    mmBandLowInput: '',
    mmBandHighInput: '',
    mmIncludeLoadingDose: false,
  };
}

function resolveFormDisplayUnits(
  units: ProfileUnits,
  bodyWeightInput: string,
): DerivedDisplayUnits {
  const validWeight = parseOptionalPositiveNumber(bodyWeightInput);
  return getDerivedDisplayUnits(units, {
    bodyWeightKg: validWeight ?? 70,
  });
}

/**
 * Shared display-unit resolver for standalone Clinical Dosing forms, reusing parseOptionalPositiveNumber
 * so invalid or negative body weight text never silently coerces into a negative weight.
 */
export function getStandaloneDisplayUnits(state: ClinicalDosingState): DerivedDisplayUnits {
  return resolveFormDisplayUnits(state.standaloneUnits, state.standaloneBodyWeightInput);
}

export function getMmStandaloneDisplayUnits(state: ClinicalDosingState): DerivedDisplayUnits {
  return resolveFormDisplayUnits(state.mmUnits, state.mmBodyWeightInput);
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
    case 'SET_MM_SOURCE_PREFERENCE':
      return { ...state, mmSourcePreference: action.source };
    case 'SET_MM_STANDALONE_MODE':
      return { ...state, mmStandaloneMode: action.mode };
    case 'SET_MM_ROUTE':
      return {
        ...state,
        mmRoute: action.route,
        mmRegimenStyle:
          action.route === 'extravascular' ? 'intermittent' : state.mmRegimenStyle,
      };
    case 'UPDATE_MM_UNITS':
      return {
        ...state,
        mmUnits: { ...state.mmUnits, ...action.patch },
      };
    case 'SET_MM_VMAX_PERIOD':
      return { ...state, mmVmaxPeriod: action.period };
    case 'SET_MM_REGIMEN_STYLE':
      return { ...state, mmRegimenStyle: action.style };
    case 'TOGGLE_MM_LOADING_DOSE':
      return { ...state, mmIncludeLoadingDose: !state.mmIncludeLoadingDose };
    case 'SET_FIELD':
      return { ...state, [action.field]: action.value };
    case 'RESET_CLINICAL_DOSING':
      return createInitialClinicalDosingState();
  }
}

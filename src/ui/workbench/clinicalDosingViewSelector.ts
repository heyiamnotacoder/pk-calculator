import {
  resolveStandaloneLinearParameters,
  simulateLinearRegimen,
  solveLinearDoseAdjustment,
  solveTargetCssAvg,
  solveTargetPeakTrough,
  type DoseAdjustmentSolution,
  type DosingRegimenStyle,
  type DosingSourceKind,
  type LinearRegimenSimulationResult,
  type LinkedLinearExtractionResult,
  type ResolvedLinearPkParameters,
  type StandaloneParameterResolutionResult,
  type TargetCssSolution,
  type TargetPeakTroughSolution,
} from '../../pk';
import { type ClinicalDosingState } from './clinicalDosingReducer';
import { parseOptionalFiniteNumber } from './workbenchState';

/**
 * Parse an optional numeric field strictly: empty string returns null (truly omitted),
 * while malformed non-empty text (e.g., "abc") returns NaN so solvers report a validation error
 * instead of silently falling back to defaults.
 */
export function parseStrictOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = parseOptionalFiniteNumber(trimmed);
  return parsed !== null ? parsed : Number.NaN;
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
  readonly effectiveAdjustmentRegimenStyle: DosingRegimenStyle;
  readonly cssSolution: TargetCssSolution | null;
  readonly peakTroughSolution: TargetPeakTroughSolution | null;
  readonly adjustmentSolution: DoseAdjustmentSolution | null;
  readonly simulation: LinearRegimenSimulationResult | null;
  readonly hasResults: boolean;
}

export function selectHasLinearDosingResults(
  state: ClinicalDosingState,
  solutions: Pick<
    ActiveClinicalDosingView,
    'cssSolution' | 'peakTroughSolution' | 'adjustmentSolution'
  >,
): boolean {
  if (state.mode === 'target-css') {
    const sol = solutions.cssSolution;
    if (!sol) return false;
    return sol.status === 'ok' || (state.targetCssInput.trim() !== '' && sol.errors.length > 0);
  }
  if (state.mode === 'peak-trough') {
    const sol = solutions.peakTroughSolution;
    if (!sol) return false;
    return (
      sol.status === 'ok' ||
      sol.status === 'infeasible' ||
      (state.targetPeakInput.trim() !== '' &&
        state.targetTroughInput.trim() !== '' &&
        sol.errors.length > 0)
    );
  }
  if (state.mode === 'dose-adjustment') {
    const sol = solutions.adjustmentSolution;
    if (!sol) return false;
    return (
      sol.status === 'ok' ||
      (state.currentDoseInput.trim() !== '' &&
        state.observedCssInput.trim() !== '' &&
        state.adjustTargetCssInput.trim() !== '' &&
        sol.errors.length > 0)
    );
  }
  return false;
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
      bodyWeightKg: parseStrictOptionalNumber(state.standaloneBodyWeightInput),
      clDisplay: parseStrictOptionalNumber(state.standaloneClInput),
      vdDisplay: parseStrictOptionalNumber(state.standaloneVdInput),
      keDisplay: parseStrictOptionalNumber(state.standaloneKeInput),
      tHalfDisplay: parseStrictOptionalNumber(state.standaloneTHalfInput),
      bioavailability: parseStrictOptionalNumber(state.standaloneBioavailabilityInput),
      infusionDurationDisplay: parseStrictOptionalNumber(state.standaloneInfusionDurationInput),
      kaDisplay: parseStrictOptionalNumber(state.standaloneKaInput),
    });
    activeParams = standaloneResolution.params;
  }

  const isExtravascular = activeParams?.route === 'extravascular';
  const effectiveCssRegimenStyle: DosingRegimenStyle = isExtravascular
    ? 'intermittent'
    : state.cssRegimenStyle;
  const effectiveAdjustmentRegimenStyle: DosingRegimenStyle = isExtravascular
    ? 'intermittent'
    : state.adjustmentRegimenStyle;

  let cssSolution: TargetCssSolution | null = null;
  let peakTroughSolution: TargetPeakTroughSolution | null = null;
  let adjustmentSolution: DoseAdjustmentSolution | null = null;
  let simulation: LinearRegimenSimulationResult | null = null;

  if (state.mode === 'target-css' && activeParams) {
    cssSolution = solveTargetCssAvg(activeParams, {
      targetCssDisplay: parseStrictOptionalNumber(state.targetCssInput),
      regimenStyle: effectiveCssRegimenStyle,
      intervalDisplay: parseStrictOptionalNumber(state.cssIntervalInput),
      infusionDurationDisplay: parseStrictOptionalNumber(state.cssInfusionDurationInput),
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
      targetPeakDisplay: parseStrictOptionalNumber(state.targetPeakInput),
      targetTroughDisplay: parseStrictOptionalNumber(state.targetTroughInput),
      intervalDisplay: parseStrictOptionalNumber(state.peakTroughIntervalInput),
      infusionDurationDisplay: parseStrictOptionalNumber(state.peakTroughInfusionDurationInput),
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
    const blockedByNonLinear =
      effectiveSource === 'linked' && linkedExtraction.status === 'non-linear-profile';
    if (!blockedByNonLinear) {
      adjustmentSolution = solveLinearDoseAdjustment(activeParams, {
        regimenStyle: effectiveAdjustmentRegimenStyle,
        currentDoseOrRateDisplay: parseStrictOptionalNumber(state.currentDoseInput),
        currentIntervalDisplay: parseStrictOptionalNumber(state.currentIntervalInput),
        targetIntervalDisplay: parseStrictOptionalNumber(state.targetIntervalInput),
        observedCssDisplay: parseStrictOptionalNumber(state.observedCssInput),
        targetCssDisplay: parseStrictOptionalNumber(state.adjustTargetCssInput),
        includeLoadingBoost: state.includeLoadingBoost,
        fallbackUnits: state.standaloneUnits,
        fallbackBodyWeightKg: parseStrictOptionalNumber(state.standaloneBodyWeightInput),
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

  const hasResults = selectHasLinearDosingResults(state, {
    cssSolution,
    peakTroughSolution,
    adjustmentSolution,
  });

  return {
    effectiveSource,
    linkedExtraction,
    standaloneResolution,
    activeParams,
    effectiveCssRegimenStyle,
    effectiveAdjustmentRegimenStyle,
    cssSolution,
    peakTroughSolution,
    adjustmentSolution,
    simulation,
    hasResults,
  };
}

import {
  createBlankProfile,
  DEFAULT_BLQ_POLICY,
  DEFAULT_DOSING_MODE,
  DEFAULT_LAG_TIME_MODE,
  DEFAULT_TRAPEZOIDAL_RULE,
  DEFAULT_WEIGHTING_SCHEME,
  PROFILE_SCHEMA_VERSION,
  resolveProfileSharedBioavailability,
  resolveProfileSharedRoute,
  type ConcentrationTimeProfile,
  type DosingEvent,
} from '../../../pk';
import { type WorkspaceSnapshot } from '../../../export/workspaceSnapshot';
import { createInitialClinicalDosingState } from './clinicalDosingReducer';
import {
  createDefaultQuickRepeatDraft,
  dosingDraftsToEvents,
  dosingEventsToDrafts,
  hasPopulatedDosingDrafts,
} from './dosingDrafts';
import {
  createStarterDrafts,
  draftsToObservations,
  hasPopulatedDrafts,
  observationsToDrafts,
} from './observationDrafts';
import {
  DEFAULT_NCA_UI_STATE,
  parseOptionalBioavailability,
  parseOptionalFiniteNumber,
  parseOptionalPositiveNumber,
  type ProfileMetaState,
  type WorkbenchState,
} from './workbenchState';

export function profileToMeta(profile: ConcentrationTimeProfile): ProfileMetaState {
  const sharedRoute = resolveProfileSharedRoute(profile.dosingEvents);
  const primaryTime = profile.dosingEvents[0]?.time;
  return {
    id: profile.id,
    subjectId: profile.subjectId,
    ...(profile.label !== undefined ? { label: profile.label } : {}),
    units: { ...profile.units },
    blqPolicy: profile.blqPolicy ?? DEFAULT_BLQ_POLICY,
    trapezoidalRule: profile.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE,
    weightingScheme: profile.weightingScheme ?? DEFAULT_WEIGHTING_SCHEME,
    lagTimeMode: profile.lagTimeMode ?? DEFAULT_LAG_TIME_MODE,
    dosingMode: profile.dosingMode ?? DEFAULT_DOSING_MODE,
    ...(sharedRoute !== undefined ? { sharedRoute } : {}),
    primaryDoseTime: primaryTime !== undefined && Number.isFinite(primaryTime) ? primaryTime : 0,
    ...(profile.molecularWeightGPerMol !== undefined
      ? { molecularWeightGPerMol: profile.molecularWeightGPerMol }
      : {}),
    covariates: profile.covariates,
  };
}

export function hydrateInputsFromProfile(profile: ConcentrationTimeProfile) {
  const primaryDose = profile.dosingEvents[0];
  const primaryAmount = primaryDose?.amount ?? null;
  const sharedBioavailability = resolveProfileSharedBioavailability(profile.dosingEvents);
  const doseInput = primaryAmount !== null ? String(primaryAmount) : '';
  const steadyStateIntervalInput =
    profile.steadyStateInterval !== undefined &&
    profile.steadyStateInterval !== null &&
    Number.isFinite(profile.steadyStateInterval)
      ? String(profile.steadyStateInterval)
      : '';
  return {
    meta: profileToMeta(profile),
    doseInput,
    steadyStateIntervalInput,
    dosingDrafts: dosingEventsToDrafts(profile.dosingEvents),
    quickRepeat: createDefaultQuickRepeatDraft(doseInput, steadyStateIntervalInput),
    bodyWeightInput: profile.bodyWeightKg !== null ? String(profile.bodyWeightKg) : '',
    infusionDurationInput:
      profile.dosingMode !== 'dosing-history' && primaryDose?.infusionDuration !== undefined
        ? String(primaryDose.infusionDuration)
        : '',
    bioavailabilityInput:
      sharedBioavailability !== undefined ? String(sharedBioavailability) : '',
    drafts: observationsToDrafts(profile.observations),
  };
}

export function createInitialWorkbenchState(
  persisted: ConcentrationTimeProfile | null,
  options?: { readonly showLanding?: boolean },
): WorkbenchState {
  if (persisted) {
    return {
      showLanding: false,
      activeStage: 'input-dose',
      observationInputMode: 'manual',
      ...hydrateInputsFromProfile(persisted),
      flipFlopMode: false,
      activePresetId: null,
      presetFillRevision: 0,
      activeImport: null,
      selectedModelOverride: null,
      showFeatheringOverlay: false,
      ...DEFAULT_NCA_UI_STATE,
      clinicalDosing: createInitialClinicalDosingState(),
      printReportOpen: false,
      snapshotFeedback: null,
    };
  }

  return {
    showLanding: options?.showLanding ?? true,
    activeStage: 'input-dose',
    observationInputMode: 'manual',
    meta: profileToMeta(createBlankProfile()),
    doseInput: '',
    steadyStateIntervalInput: '',
    dosingDrafts: dosingEventsToDrafts([{ id: 'dose-1', time: 0, amount: null }]),
    quickRepeat: createDefaultQuickRepeatDraft(),
    bodyWeightInput: '',
    infusionDurationInput: '',
    bioavailabilityInput: '',
    flipFlopMode: false,
    drafts: createStarterDrafts(1),
    activePresetId: null,
    presetFillRevision: 0,
    activeImport: null,
    selectedModelOverride: null,
    showFeatheringOverlay: false,
    ...DEFAULT_NCA_UI_STATE,
    clinicalDosing: createInitialClinicalDosingState(),
    printReportOpen: false,
    snapshotFeedback: null,
  };
}

export function createWorkbenchStateFromSnapshot(snapshot: WorkspaceSnapshot): WorkbenchState {
  const { profile, overrides, clinicalDosing } = snapshot;
  return {
    showLanding: false,
    activeStage: overrides.activeStage,
    observationInputMode: 'manual',
    ...hydrateInputsFromProfile(profile),
    flipFlopMode: overrides.flipFlopMode,
    activePresetId: overrides.activePresetId,
    presetFillRevision: 0,
    activeImport: null,
    selectedModelOverride: overrides.selectedModelOverride,
    showFeatheringOverlay: overrides.showFeatheringOverlay,
    selectedNcaIntervalIndex: overrides.selectedNcaIntervalIndex,
    confirmNcaSteadyState: overrides.confirmNcaSteadyState,
    clinicalDosing,
    printReportOpen: false,
    snapshotFeedback: {
      kind: 'info',
      message: `Restored deterministic snapshot for ${profile.subjectId} (${profile.observations.length} Observations).`,
    },
  };
}

/**
 * Pure selector reporting whether the user has entered or loaded any profile or dosing data.
 * Prevents offering "Export JSON" on a completely empty blank workspace.
 */
export function selectHasWorkspaceData(state: WorkbenchState): boolean {
  const hasModeDoseData =
    state.meta.dosingMode === 'dosing-history'
      ? hasPopulatedDosingDrafts(state.dosingDrafts)
      : state.doseInput.trim() !== '' || state.steadyStateIntervalInput.trim() !== '';

  if (
    state.activePresetId !== null ||
    state.activeImport !== null ||
    state.meta.dosingMode !== 'single' ||
    hasModeDoseData ||
    state.bodyWeightInput.trim() !== '' ||
    state.meta.subjectId.trim() !== 'SUBJ-01'
  ) {
    return true;
  }
  return hasPopulatedDrafts(state.drafts);
}

export type ActiveProfileInputs = Pick<
  WorkbenchState,
  | 'meta'
  | 'doseInput'
  | 'steadyStateIntervalInput'
  | 'dosingDrafts'
  | 'bodyWeightInput'
  | 'infusionDurationInput'
  | 'bioavailabilityInput'
  | 'drafts'
>;

/**
 * Pure selector deriving the single authoritative ConcentrationTimeProfile from WorkbenchState.
 * Each fact (dose text, steady-state tau, dosing drafts, body weight, observation drafts, metadata)
 * lives in exactly one place.
 */
export function selectActiveProfile(state: ActiveProfileInputs): ConcentrationTimeProfile {
  const parsedInfusionDuration = parseOptionalPositiveNumber(state.infusionDurationInput);
  const parsedBioavailability = parseOptionalBioavailability(state.bioavailabilityInput);
  const { dosingMode, sharedRoute, primaryDoseTime } = state.meta;

  let dosingEvents: readonly DosingEvent[];
  let steadyStateInterval: number | null | undefined;

  if (dosingMode === 'dosing-history') {
    dosingEvents = dosingDraftsToEvents(
      state.dosingDrafts,
      sharedRoute,
      parsedBioavailability,
      parsedInfusionDuration,
    );
  } else {
    const primaryAmount = parseOptionalFiniteNumber(state.doseInput);
    dosingEvents = [
      {
        id: 'dose-1',
        time: dosingMode === 'steady-state-interval' ? 0 : primaryDoseTime,
        amount: primaryAmount,
        ...(sharedRoute !== undefined ? { route: sharedRoute } : {}),
        ...(parsedInfusionDuration !== null ? { infusionDuration: parsedInfusionDuration } : {}),
        ...(parsedBioavailability !== null ? { bioavailability: parsedBioavailability } : {}),
      },
    ];
    if (dosingMode === 'steady-state-interval') {
      steadyStateInterval = parseOptionalFiniteNumber(state.steadyStateIntervalInput);
    }
  }

  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    id: state.meta.id,
    subjectId: state.meta.subjectId,
    ...(state.meta.label !== undefined ? { label: state.meta.label } : {}),
    units: state.meta.units,
    blqPolicy: state.meta.blqPolicy,
    trapezoidalRule: state.meta.trapezoidalRule,
    weightingScheme: state.meta.weightingScheme,
    lagTimeMode: state.meta.lagTimeMode,
    dosingMode,
    ...(steadyStateInterval !== undefined ? { steadyStateInterval } : {}),
    dosingEvents,
    bodyWeightKg: parseOptionalFiniteNumber(state.bodyWeightInput),
    ...(state.meta.molecularWeightGPerMol !== undefined
      ? { molecularWeightGPerMol: state.meta.molecularWeightGPerMol }
      : {}),
    observations: draftsToObservations(state.drafts),
    covariates: state.meta.covariates,
  };
}

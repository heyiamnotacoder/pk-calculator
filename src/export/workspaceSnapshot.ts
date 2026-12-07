import {
  isAdministrationRoute,
  isConcentrationUnit,
  isDoseUnit,
  isPresetId,
  isStructuralModelId,
  isTimeUnit,
  type AdministrationRoute,
  type ConcentrationTimeProfile,
  type PresetId,
  type ProfileUnits,
  type StructuralModelId,
} from '../pk';
import { parseProfilePayload } from '../storage/profileStorage';
import {
  createInitialClinicalDosingState,
  type ClinicalDosingState,
  type ClinicalDosingTextField,
} from '../ui/workbench/clinicalDosingReducer';
import { type WorkbenchStageId } from '../ui/workbench/WorkbenchShell';
import { selectActiveProfile, type WorkbenchState } from '../ui/workbench/workbenchState';

export const SNAPSHOT_FORMAT_ID = 'pk-calculator-workspace-snapshot' as const;
export const SNAPSHOT_SCHEMA_VERSION = 1 as const;

const WORKBENCH_STAGE_IDS: readonly WorkbenchStageId[] = [
  'input-dose',
  'plot-model-id',
  'parameters-proof',
  'clinical-dosing',
];

export interface SnapshotAnalyticalSummary {
  readonly activeModelId: StructuralModelId | null;
  readonly activeRoute: AdministrationRoute | null;
  readonly ncaAucInfDisplay: number | null;
  readonly ncaClDisplay: number | null;
}

export interface WorkspaceSnapshotOverrides {
  readonly activeStage: WorkbenchStageId;
  readonly activePresetId: PresetId | null;
  readonly selectedModelOverride: StructuralModelId | null;
  readonly flipFlopMode: boolean;
  readonly showFeatheringOverlay: boolean;
}

export interface WorkspaceSnapshot {
  readonly format: typeof SNAPSHOT_FORMAT_ID;
  readonly schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  readonly profile: ConcentrationTimeProfile;
  readonly overrides: WorkspaceSnapshotOverrides;
  readonly clinicalDosing: ClinicalDosingState;
  readonly resultsSummary?: SnapshotAnalyticalSummary;
}

export type ParseWorkspaceSnapshotResult =
  | { readonly ok: true; readonly snapshot: WorkspaceSnapshot }
  | { readonly ok: false; readonly error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWorkbenchStageId(value: unknown): value is WorkbenchStageId {
  return (
    typeof value === 'string' && (WORKBENCH_STAGE_IDS as readonly string[]).includes(value)
  );
}

function parseUnits(raw: unknown, fallback: ProfileUnits): ProfileUnits {
  if (
    isRecord(raw) &&
    isTimeUnit(raw.time) &&
    isConcentrationUnit(raw.concentration) &&
    isDoseUnit(raw.dose)
  ) {
    return {
      time: raw.time,
      concentration: raw.concentration,
      dose: raw.dose,
    };
  }
  return fallback;
}

function parseClinicalDosingState(raw: unknown): ClinicalDosingState {
  const defaults = createInitialClinicalDosingState();
  if (!isRecord(raw)) {
    return defaults;
  }

  const pickString = (key: ClinicalDosingTextField): string =>
    typeof raw[key] === 'string' ? raw[key] : defaults[key];
  const pickBoolean = (
    key: 'includeLoadingDose' | 'includeLoadingBoost' | 'mmIncludeLoadingDose',
  ): boolean => (typeof raw[key] === 'boolean' ? raw[key] : defaults[key]);
  const pickSource = (val: unknown): ClinicalDosingState['sourcePreference'] =>
    val === 'linked' || val === 'standalone' || val === null ? val : null;
  const pickMode = (val: unknown): ClinicalDosingState['mode'] =>
    val === 'target-css' ||
    val === 'peak-trough' ||
    val === 'dose-adjustment' ||
    val === 'michaelis-menten'
      ? val
      : defaults.mode;
  const pickParamMode = (val: unknown): ClinicalDosingState['standaloneParamMode'] =>
    val === 'cl-vd' || val === 'ke-vd' || val === 'thalf-vd' ? val : defaults.standaloneParamMode;
  const pickStyle = (val: unknown): ClinicalDosingState['cssRegimenStyle'] =>
    val === 'intermittent' || val === 'continuous-infusion' ? val : 'intermittent';
  const pickMmMode = (val: unknown): ClinicalDosingState['mmStandaloneMode'] =>
    val === 'two-point' || val === 'manual-vmax-km' ? val : defaults.mmStandaloneMode;
  const pickVmaxPeriod = (val: unknown): ClinicalDosingState['mmVmaxPeriod'] =>
    val === 'day' || val === 'time-unit' ? val : defaults.mmVmaxPeriod;

  return {
    sourcePreference: pickSource(raw.sourcePreference),
    mode: pickMode(raw.mode),
    standaloneParamMode: pickParamMode(raw.standaloneParamMode),
    standaloneRoute: isAdministrationRoute(raw.standaloneRoute)
      ? raw.standaloneRoute
      : defaults.standaloneRoute,
    standaloneUnits: parseUnits(raw.standaloneUnits, defaults.standaloneUnits),
    standaloneBodyWeightInput: pickString('standaloneBodyWeightInput'),
    standaloneClInput: pickString('standaloneClInput'),
    standaloneVdInput: pickString('standaloneVdInput'),
    standaloneKeInput: pickString('standaloneKeInput'),
    standaloneTHalfInput: pickString('standaloneTHalfInput'),
    standaloneBioavailabilityInput: pickString('standaloneBioavailabilityInput'),
    standaloneInfusionDurationInput: pickString('standaloneInfusionDurationInput'),
    standaloneKaInput: pickString('standaloneKaInput'),
    targetCssInput: pickString('targetCssInput'),
    cssRegimenStyle: pickStyle(raw.cssRegimenStyle),
    cssIntervalInput: pickString('cssIntervalInput'),
    cssInfusionDurationInput: pickString('cssInfusionDurationInput'),
    includeLoadingDose: pickBoolean('includeLoadingDose'),
    targetPeakInput: pickString('targetPeakInput'),
    targetTroughInput: pickString('targetTroughInput'),
    peakTroughIntervalInput: pickString('peakTroughIntervalInput'),
    peakTroughInfusionDurationInput: pickString('peakTroughInfusionDurationInput'),
    adjustmentRegimenStyle: pickStyle(raw.adjustmentRegimenStyle),
    currentDoseInput: pickString('currentDoseInput'),
    currentIntervalInput: pickString('currentIntervalInput'),
    targetIntervalInput: pickString('targetIntervalInput'),
    observedCssInput: pickString('observedCssInput'),
    adjustTargetCssInput: pickString('adjustTargetCssInput'),
    includeLoadingBoost: pickBoolean('includeLoadingBoost'),
    mmSourcePreference: pickSource(raw.mmSourcePreference),
    mmStandaloneMode: pickMmMode(raw.mmStandaloneMode),
    mmRoute: isAdministrationRoute(raw.mmRoute) ? raw.mmRoute : defaults.mmRoute,
    mmUnits: parseUnits(raw.mmUnits, defaults.mmUnits),
    mmBodyWeightInput: pickString('mmBodyWeightInput'),
    mmVmaxPeriod: pickVmaxPeriod(raw.mmVmaxPeriod),
    mmVmaxInput: pickString('mmVmaxInput'),
    mmKmInput: pickString('mmKmInput'),
    mmVdInput: pickString('mmVdInput'),
    mmSaltFactorInput: pickString('mmSaltFactorInput'),
    mmBioavailabilityInput: pickString('mmBioavailabilityInput'),
    mmKaInput: pickString('mmKaInput'),
    mmInfusionDurationInput: pickString('mmInfusionDurationInput'),
    mmDose1Input: pickString('mmDose1Input'),
    mmCss1Input: pickString('mmCss1Input'),
    mmDose2Input: pickString('mmDose2Input'),
    mmCss2Input: pickString('mmCss2Input'),
    mmTargetCssInput: pickString('mmTargetCssInput'),
    mmRegimenStyle: pickStyle(raw.mmRegimenStyle),
    mmIntervalInput: pickString('mmIntervalInput'),
    mmCurrentDailyDoseInput: pickString('mmCurrentDailyDoseInput'),
    mmCurrentCssInput: pickString('mmCurrentCssInput'),
    mmBandLowInput: pickString('mmBandLowInput'),
    mmBandHighInput: pickString('mmBandHighInput'),
    mmIncludeLoadingDose: pickBoolean('mmIncludeLoadingDose'),
  };
}

function parseResultsSummary(raw: unknown): SnapshotAnalyticalSummary | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const activeModelId = isStructuralModelId(raw.activeModelId) ? raw.activeModelId : null;
  const activeRoute = isAdministrationRoute(raw.activeRoute) ? raw.activeRoute : null;
  const ncaAucInfDisplay =
    typeof raw.ncaAucInfDisplay === 'number' && Number.isFinite(raw.ncaAucInfDisplay)
      ? raw.ncaAucInfDisplay
      : null;
  const ncaClDisplay =
    typeof raw.ncaClDisplay === 'number' && Number.isFinite(raw.ncaClDisplay)
      ? raw.ncaClDisplay
      : null;

  return {
    activeModelId,
    activeRoute,
    ncaAucInfDisplay,
    ncaClDisplay,
  };
}

export function createWorkspaceSnapshot(
  state: WorkbenchState,
  resultsSummary?: SnapshotAnalyticalSummary,
): WorkspaceSnapshot {
  const activeProfile = selectActiveProfile(state);
  const serializableProfile: ConcentrationTimeProfile = {
    ...activeProfile,
    observations: activeProfile.observations.filter((obs) => Number.isFinite(obs.time)),
  };

  return {
    format: SNAPSHOT_FORMAT_ID,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    profile: serializableProfile,
    overrides: {
      activeStage: state.activeStage,
      activePresetId: state.activePresetId,
      selectedModelOverride: state.selectedModelOverride,
      flipFlopMode: state.flipFlopMode,
      showFeatheringOverlay: state.showFeatheringOverlay,
    },
    clinicalDosing: state.clinicalDosing,
    ...(resultsSummary !== undefined ? { resultsSummary } : {}),
  };
}

/**
 * Deterministically serializes the workspace state to formatted JSON with zero
 * non-deterministic timestamps or random identifiers.
 */
export function serializeWorkspaceSnapshot(
  state: WorkbenchState,
  resultsSummary?: SnapshotAnalyticalSummary,
): string {
  const snapshot = createWorkspaceSnapshot(state, resultsSummary);
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

export function parseWorkspaceSnapshot(rawJson: string): ParseWorkspaceSnapshotResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      error: 'Snapshot file is not valid JSON.',
    };
  }

  if (!isRecord(parsed)) {
    return {
      ok: false,
      error: 'Snapshot root must be a JSON object.',
    };
  }

  if (parsed.format !== SNAPSHOT_FORMAT_ID) {
    return {
      ok: false,
      error: `Unsupported snapshot format. Expected "${SNAPSHOT_FORMAT_ID}".`,
    };
  }

  if (parsed.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported snapshot schemaVersion (${String(parsed.schemaVersion)}). Expected ${SNAPSHOT_SCHEMA_VERSION}.`,
    };
  }

  const profile = parseProfilePayload(parsed.profile);
  if (!profile) {
    return {
      ok: false,
      error: 'Snapshot contains an invalid or incomplete Concentration–Time Profile payload.',
    };
  }

  const rawOverrides = isRecord(parsed.overrides) ? parsed.overrides : {};
  const overrides: WorkspaceSnapshotOverrides = {
    activeStage: isWorkbenchStageId(rawOverrides.activeStage)
      ? rawOverrides.activeStage
      : 'input-dose',
    activePresetId: isPresetId(rawOverrides.activePresetId) ? rawOverrides.activePresetId : null,
    selectedModelOverride: isStructuralModelId(rawOverrides.selectedModelOverride)
      ? rawOverrides.selectedModelOverride
      : null,
    flipFlopMode: typeof rawOverrides.flipFlopMode === 'boolean' ? rawOverrides.flipFlopMode : false,
    showFeatheringOverlay:
      typeof rawOverrides.showFeatheringOverlay === 'boolean'
        ? rawOverrides.showFeatheringOverlay
        : false,
  };

  const resultsSummary = parseResultsSummary(parsed.resultsSummary);

  return {
    ok: true,
    snapshot: {
      format: SNAPSHOT_FORMAT_ID,
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      profile,
      overrides,
      clinicalDosing: parseClinicalDosingState(parsed.clinicalDosing),
      ...(resultsSummary !== undefined ? { resultsSummary } : {}),
    },
  };
}

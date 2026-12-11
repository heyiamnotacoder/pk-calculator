import {
  CLINICAL_DOSING_MODES,
  MM_STANDALONE_PARAM_MODES,
  MM_VMAX_INPUT_PERIODS,
  STANDALONE_PARAM_MODES,
  isAdministrationRoute,
  isConcentrationUnit,
  isDoseUnit,
  isPresetId,
  isStructuralModelId,
  isTimeUnit,
  type ConcentrationTimeProfile,
  type PresetId,
  type ProfileUnits,
  type StructuralModelId,
} from '../pk';
import {
  isPlainRecord,
  parseProfilePayload,
  sanitizeProfileForPersistence,
} from '../storage/profileStorage';
import {
  createInitialClinicalDosingState,
  type ClinicalDosingState,
  type ClinicalDosingTextField,
} from '../ui/workbench/state/clinicalDosingReducer';
import { WORKBENCH_STAGE_IDS, type WorkbenchStageId } from '../ui/workbench/WorkbenchShell';
import { selectActiveProfile, type WorkbenchState } from '../ui/workbench/state/workbenchState';

export const SNAPSHOT_FORMAT_ID = 'pk-calculator-workspace-snapshot' as const;
/**
 * Version 2 (V2 multi-dose) adds the active Multi-Dose NCA interval selection to `overrides`.
 * Version 1 snapshots (V1 single-dose workbench) still load: see {@link migrateSnapshotV1ToV2}.
 */
export const SNAPSHOT_SCHEMA_VERSION = 2 as const;
const LEGACY_SNAPSHOT_SCHEMA_VERSION = 1;

export interface WorkspaceSnapshotOverrides {
  readonly activeStage: WorkbenchStageId;
  readonly activePresetId: PresetId | null;
  readonly selectedModelOverride: StructuralModelId | null;
  readonly flipFlopMode: boolean;
  readonly showFeatheringOverlay: boolean;
  /** 0-based Dosing History interval chosen for Multi-Dose NCA; null keeps the automatic default. */
  readonly selectedNcaIntervalIndex: number | null;
  readonly confirmNcaSteadyState: boolean;
}

export interface WorkspaceSnapshot {
  readonly format: typeof SNAPSHOT_FORMAT_ID;
  readonly schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  readonly profile: ConcentrationTimeProfile;
  readonly overrides: WorkspaceSnapshotOverrides;
  readonly clinicalDosing: ClinicalDosingState;
}

export type ParseWorkspaceSnapshotResult =
  | { readonly ok: true; readonly snapshot: WorkspaceSnapshot }
  | { readonly ok: false; readonly error: string };

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

function parseUnits(raw: unknown, fallback: ProfileUnits): ProfileUnits {
  if (
    isPlainRecord(raw) &&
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
  if (!isPlainRecord(raw)) {
    return defaults;
  }

  const pickString = (key: ClinicalDosingTextField): string =>
    typeof raw[key] === 'string' ? raw[key] : defaults[key];
  const pickBoolean = (
    key: 'includeLoadingDose' | 'includeLoadingBoost' | 'mmIncludeLoadingDose',
  ): boolean => (typeof raw[key] === 'boolean' ? raw[key] : defaults[key]);
  const pickSource = (val: unknown): ClinicalDosingState['sourcePreference'] =>
    val === 'linked' || val === 'standalone' || val === null ? val : null;
  const pickStyle = (val: unknown): ClinicalDosingState['cssRegimenStyle'] =>
    val === 'intermittent' || val === 'continuous-infusion' ? val : 'intermittent';

  return {
    sourcePreference: pickSource(raw.sourcePreference),
    mode: isOneOf(raw.mode, CLINICAL_DOSING_MODES) ? raw.mode : defaults.mode,
    standaloneParamMode: isOneOf(raw.standaloneParamMode, STANDALONE_PARAM_MODES)
      ? raw.standaloneParamMode
      : defaults.standaloneParamMode,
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
    mmStandaloneMode: isOneOf(raw.mmStandaloneMode, MM_STANDALONE_PARAM_MODES)
      ? raw.mmStandaloneMode
      : defaults.mmStandaloneMode,
    mmRoute: isAdministrationRoute(raw.mmRoute) ? raw.mmRoute : defaults.mmRoute,
    mmUnits: parseUnits(raw.mmUnits, defaults.mmUnits),
    mmBodyWeightInput: pickString('mmBodyWeightInput'),
    mmVmaxPeriod: isOneOf(raw.mmVmaxPeriod, MM_VMAX_INPUT_PERIODS)
      ? raw.mmVmaxPeriod
      : defaults.mmVmaxPeriod,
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

function isNcaIntervalIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Lifts a V1 (single-dose workbench) snapshot payload to the V2 shape. The V1 profile itself is
 * migrated by `parseProfilePayload` (profile schemaVersion 1 gains `dosingMode: 'single'` and
 * `lagTimeMode: 'auto'`); V1 had no Multi-Dose NCA interval selection, so it starts automatic.
 */
export function migrateSnapshotV1ToV2(v1: Record<string, unknown>): Record<string, unknown> {
  const overrides = isPlainRecord(v1.overrides) ? v1.overrides : {};
  return {
    ...v1,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    overrides: { ...overrides, selectedNcaIntervalIndex: null, confirmNcaSteadyState: false },
  };
}

export function createWorkspaceSnapshot(state: WorkbenchState): WorkspaceSnapshot {
  const serializableProfile = sanitizeProfileForPersistence(selectActiveProfile(state));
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
      selectedNcaIntervalIndex: state.selectedNcaIntervalIndex,
      confirmNcaSteadyState: state.confirmNcaSteadyState,
    },
    clinicalDosing: state.clinicalDosing,
  };
}

/**
 * Deterministically serializes the workspace state to formatted JSON with zero
 * non-deterministic timestamps or random identifiers.
 */
export function serializeWorkspaceSnapshot(state: WorkbenchState): string {
  return `${JSON.stringify(createWorkspaceSnapshot(state), null, 2)}\n`;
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

  if (!isPlainRecord(parsed)) {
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

  let payload: Record<string, unknown>;
  if (parsed.schemaVersion === SNAPSHOT_SCHEMA_VERSION) {
    payload = parsed;
  } else if (parsed.schemaVersion === LEGACY_SNAPSHOT_SCHEMA_VERSION) {
    payload = migrateSnapshotV1ToV2(parsed);
  } else {
    return {
      ok: false,
      error: `Unsupported snapshot schemaVersion (${String(parsed.schemaVersion)}). Expected ${LEGACY_SNAPSHOT_SCHEMA_VERSION} or ${SNAPSHOT_SCHEMA_VERSION}.`,
    };
  }

  const profile = parseProfilePayload(payload.profile);
  if (!profile) {
    return {
      ok: false,
      error: 'Snapshot contains an invalid or incomplete Concentration–Time Profile payload.',
    };
  }

  const rawOverrides = isPlainRecord(payload.overrides) ? payload.overrides : {};
  const overrides: WorkspaceSnapshotOverrides = {
    activeStage: isOneOf(rawOverrides.activeStage, WORKBENCH_STAGE_IDS)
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
    selectedNcaIntervalIndex: isNcaIntervalIndex(rawOverrides.selectedNcaIntervalIndex)
      ? rawOverrides.selectedNcaIntervalIndex
      : null,
    confirmNcaSteadyState:
      typeof rawOverrides.confirmNcaSteadyState === 'boolean'
        ? rawOverrides.confirmNcaSteadyState
        : false,
  };

  return {
    ok: true,
    snapshot: {
      format: SNAPSHOT_FORMAT_ID,
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      profile,
      overrides,
      clinicalDosing: parseClinicalDosingState(payload.clinicalDosing),
    },
  };
}

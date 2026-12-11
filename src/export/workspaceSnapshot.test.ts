import { describe, expect, it } from 'vitest';
import { computeNca, identifyModels, selectActiveModelCandidate } from '../pk';
import {
  createInitialWorkbenchState,
  selectActiveProfile,
  workbenchReducer,
  type WorkbenchState,
} from '../ui/workbench/state/workbenchReducer';
import {
  SNAPSHOT_FORMAT_ID,
  SNAPSHOT_SCHEMA_VERSION,
  parseWorkspaceSnapshot,
  serializeWorkspaceSnapshot,
} from './workspaceSnapshot';

function buildConfiguredWorkbenchState(): WorkbenchState {
  let state = createInitialWorkbenchState(null);
  state = workbenchReducer(state, { type: 'SELECT_PRESET', presetId: '1comp-oral' });
  state = workbenchReducer(state, { type: 'SET_BLQ_POLICY', blqPolicy: 'omit-all' });
  state = workbenchReducer(state, { type: 'SET_TRAPEZOIDAL_RULE', trapezoidalRule: 'linear' });
  state = workbenchReducer(state, { type: 'SET_WEIGHTING_SCHEME', weightingScheme: '1/c' });
  state = workbenchReducer(state, { type: 'SET_ROUTE_OVERRIDE', route: 'extravascular' });
  state = workbenchReducer(state, { type: 'SET_BIOAVAILABILITY_INPUT', raw: '0.8' });
  state = workbenchReducer(state, { type: 'TOGGLE_OBSERVATION_EXCLUSION', id: 'obs-4' });
  state = workbenchReducer(state, { type: 'TOGGLE_FEATHERING_OVERLAY' });
  state = workbenchReducer(state, { type: 'SET_MODEL_OVERRIDE', modelId: '1comp-extravascular' });
  state = workbenchReducer(state, { type: 'SELECT_STAGE', stage: 'parameters-proof' });
  state = workbenchReducer(state, {
    type: 'CLINICAL_DOSING',
    action: { type: 'SET_STANDALONE_PARAM_MODE', paramMode: 'cl-thalf' },
  });
  state = workbenchReducer(state, {
    type: 'CLINICAL_DOSING',
    action: { type: 'SET_FIELD', field: 'targetCssInput', value: '12' },
  });
  return state;
}

describe('workspaceSnapshot (Seam 1 — Deterministic JSON Snapshot)', () => {
  it('serializes the same workbench state to byte-identical deterministic JSON', () => {
    const state = buildConfiguredWorkbenchState();

    const first = serializeWorkspaceSnapshot(state);
    const second = serializeWorkspaceSnapshot(state);

    expect(first).toBe(second);
    const parsed = JSON.parse(first) as Record<string, unknown>;
    expect(parsed.format).toBe(SNAPSHOT_FORMAT_ID);
    expect(parsed.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
  });

  it('round-trips profile inputs, exclusions, policies, overrides, and clinical dosing state including cl-thalf through RESTORE_SNAPSHOT', () => {
    const original = buildConfiguredWorkbenchState();
    const json = serializeWorkspaceSnapshot(original);

    const parsed = parseWorkspaceSnapshot(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }

    const blank = createInitialWorkbenchState(null);
    const restored = workbenchReducer(blank, {
      type: 'RESTORE_SNAPSHOT',
      snapshot: parsed.snapshot,
    });

    expect(restored.activeStage).toBe(original.activeStage);
    expect(restored.meta.blqPolicy).toBe('omit-all');
    expect(restored.meta.trapezoidalRule).toBe('linear');
    expect(restored.meta.weightingScheme).toBe('1/c');
    expect(restored.bioavailabilityInput).toBe('0.8');
    expect(restored.selectedModelOverride).toBe('1comp-extravascular');
    expect(restored.showFeatheringOverlay).toBe(true);
    expect(restored.clinicalDosing.standaloneParamMode).toBe('cl-thalf');
    expect(restored.clinicalDosing.targetCssInput).toBe('12');

    const originalProfile = selectActiveProfile(original);
    const restoredProfile = selectActiveProfile(restored);
    expect(restoredProfile).toEqual(originalProfile);
  });

  it('reproduces bit-identical NCA and Model Identification outputs after snapshot round-trip', () => {
    const original = buildConfiguredWorkbenchState();
    const originalProfile = selectActiveProfile(original);
    const originalModeling = identifyModels(originalProfile, { flipFlop: original.flipFlopMode });
    const originalCandidate = selectActiveModelCandidate(
      originalModeling,
      original.selectedModelOverride,
    );
    const originalNca = computeNca(originalProfile, {
      inferredRoute: originalCandidate?.route ?? originalModeling.routeInference.resolvedRoute,
    });

    const json = serializeWorkspaceSnapshot(original);
    const parsed = parseWorkspaceSnapshot(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }

    const restored = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'RESTORE_SNAPSHOT',
      snapshot: parsed.snapshot,
    });
    const restoredProfile = selectActiveProfile(restored);
    const restoredModeling = identifyModels(restoredProfile, { flipFlop: restored.flipFlopMode });
    const restoredCandidate = selectActiveModelCandidate(
      restoredModeling,
      restored.selectedModelOverride,
    );
    const restoredNca = computeNca(restoredProfile, {
      inferredRoute: restoredCandidate?.route ?? restoredModeling.routeInference.resolvedRoute,
    });

    expect(restoredModeling).toEqual(originalModeling);
    expect(restoredNca).toEqual(originalNca);
  });

  it('round-trips V2 multi-dose profile fields, the active NCA interval, and a higher-order model override losslessly', () => {
    let original = createInitialWorkbenchState(null);
    original = workbenchReducer(original, { type: 'SELECT_PRESET', presetId: 'multi-dose-oral' });
    original = workbenchReducer(original, { type: 'SET_LAG_TIME_MODE', lagTimeMode: 'include' });
    original = workbenchReducer(original, { type: 'SET_NCA_INTERVAL_INDEX', intervalIndex: 0 });
    original = workbenchReducer(original, { type: 'TOGGLE_NCA_STEADY_STATE_CONFIRMATION' });
    original = workbenchReducer(original, {
      type: 'SET_MODEL_OVERRIDE',
      modelId: '2comp-extravascular-tlag',
    });

    const parsed = parseWorkspaceSnapshot(serializeWorkspaceSnapshot(original));
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    const restored = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'RESTORE_SNAPSHOT',
      snapshot: parsed.snapshot,
    });

    const restoredProfile = selectActiveProfile(restored);
    expect(restoredProfile).toEqual(selectActiveProfile(original));
    expect(restoredProfile.dosingMode).toBe('dosing-history');
    expect(restoredProfile.lagTimeMode).toBe('include');
    expect(restoredProfile.dosingEvents.map((event) => [event.time, event.amount])).toEqual([
      [0, 600],
      [12, 300],
      [24, 300],
      [36, 300],
    ]);
    expect(restored.selectedNcaIntervalIndex).toBe(0);
    expect(restored.confirmNcaSteadyState).toBe(true);
    expect(restored.selectedModelOverride).toBe('2comp-extravascular-tlag');
    expect(restored.activePresetId).toBe('multi-dose-oral');
  });

  it('round-trips a Steady-State Interval profile with its tau', () => {
    const original = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'SELECT_PRESET',
      presetId: 'steady-state-oral',
    });

    const parsed = parseWorkspaceSnapshot(serializeWorkspaceSnapshot(original));
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    const restoredProfile = selectActiveProfile(
      workbenchReducer(createInitialWorkbenchState(null), {
        type: 'RESTORE_SNAPSHOT',
        snapshot: parsed.snapshot,
      }),
    );

    expect(restoredProfile.dosingMode).toBe('steady-state-interval');
    expect(restoredProfile.steadyStateInterval).toBe(12);
  });

  it('migrates a V1 snapshot (schemaVersion 1, single-dose V1 profile) to the current schema with V2 defaults', () => {
    const v1Snapshot = {
      format: SNAPSHOT_FORMAT_ID,
      schemaVersion: 1,
      profile: {
        schemaVersion: 1,
        id: 'legacy-1',
        subjectId: 'LEGACY-01',
        units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
        blqPolicy: 'regulatory',
        trapezoidalRule: 'linear-up-log-down',
        weightingScheme: '1/c2',
        dosingEvents: [{ id: 'dose-1', time: 0, amount: 500, route: 'iv-bolus' }],
        bodyWeightKg: null,
        observations: [
          { id: 'obs-1', time: 1, concentration: 10, flags: { blq: false, excluded: false, terminalOverride: null, active: true } },
          { id: 'obs-2', time: 4, concentration: 5, flags: { blq: false, excluded: false, terminalOverride: null, active: true } },
        ],
        covariates: {},
      },
      overrides: {
        activeStage: 'plot-model-id',
        activePresetId: null,
        selectedModelOverride: '1comp-iv-bolus',
        flipFlopMode: false,
        showFeatheringOverlay: true,
      },
      clinicalDosing: {},
    };

    const parsed = parseWorkspaceSnapshot(JSON.stringify(v1Snapshot));
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }

    expect(parsed.snapshot.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
    expect(parsed.snapshot.profile.dosingMode).toBe('single');
    expect(parsed.snapshot.profile.lagTimeMode).toBe('auto');
    expect(parsed.snapshot.overrides.selectedNcaIntervalIndex).toBeNull();
    expect(parsed.snapshot.overrides.confirmNcaSteadyState).toBe(false);
    expect(parsed.snapshot.overrides.selectedModelOverride).toBe('1comp-iv-bolus');
    expect(parsed.snapshot.overrides.showFeatheringOverlay).toBe(true);
    // Re-serializing a migrated V1 snapshot writes the current schema version
    const restored = workbenchReducer(createInitialWorkbenchState(null), {
      type: 'RESTORE_SNAPSHOT',
      snapshot: parsed.snapshot,
    });
    const reserialized = JSON.parse(serializeWorkspaceSnapshot(restored)) as Record<string, unknown>;
    expect(reserialized.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
  });

  it('toggles print report state and closes print report cleanly when selecting a stage', () => {
    let state = createInitialWorkbenchState(null);
    state = workbenchReducer(state, { type: 'TOGGLE_PRINT_REPORT' });
    expect(state.printReportOpen).toBe(true);

    state = workbenchReducer(state, { type: 'SELECT_STAGE', stage: 'plot-model-id' });
    expect(state.printReportOpen).toBe(false);
    expect(state.activeStage).toBe('plot-model-id');
  });

  it('rejects malformed JSON strings with a clear error message', () => {
    const result = parseWorkspaceSnapshot('{not valid json');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/valid json/i);
    }
  });

  it('rejects snapshots with unsupported schema versions', () => {
    const valid = JSON.parse(
      serializeWorkspaceSnapshot(buildConfiguredWorkbenchState()),
    ) as Record<string, unknown>;

    const badVersion = parseWorkspaceSnapshot(JSON.stringify({ ...valid, schemaVersion: 99 }));
    expect(badVersion.ok).toBe(false);
  });

  it('rejects snapshots with mismatched format identifiers', () => {
    const valid = JSON.parse(
      serializeWorkspaceSnapshot(buildConfiguredWorkbenchState()),
    ) as Record<string, unknown>;

    const badFormat = parseWorkspaceSnapshot(
      JSON.stringify({ ...valid, format: 'unrelated-format' }),
    );
    expect(badFormat.ok).toBe(false);
  });

  it('rejects snapshots with invalid profile structures', () => {
    const badProfile = parseWorkspaceSnapshot(
      JSON.stringify({
        format: SNAPSHOT_FORMAT_ID,
        schemaVersion: SNAPSHOT_SCHEMA_VERSION,
        profile: { schemaVersion: 2, id: 123, units: {} },
        overrides: {},
      }),
    );

    expect(badProfile.ok).toBe(false);
    if (!badProfile.ok) {
      expect(badProfile.error).toMatch(/profile/i);
    }
  });
});

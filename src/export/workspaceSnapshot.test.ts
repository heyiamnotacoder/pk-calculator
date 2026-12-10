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

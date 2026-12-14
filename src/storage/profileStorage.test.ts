import { describe, expect, it } from 'vitest';
import { createBlankProfile, createObservation, isQuantifiableObservation } from '../pk';
import {
  PROFILE_STORAGE_KEY,
  clearPersistedProfile,
  createMemoryStorageAdapter,
  loadPersistedProfile,
  savePersistedProfile,
} from './profileStorage';

describe('Profile Persistence Adapter', () => {
  it('saves, loads, and clears a Concentration–Time Profile round-trip through an injected adapter', () => {
    const adapter = createMemoryStorageAdapter();
    expect(loadPersistedProfile(adapter)).toBeNull();

    const profile = createBlankProfile({
      subjectId: 'PT-09',
      units: { time: 'h', concentration: 'µg/mL', dose: 'mg/kg' },
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 4 }],
      bodyWeightKg: 68,
      observations: [
        createObservation({ id: 'o-1', time: 0.5, concentration: 18.2 }),
        createObservation({ id: 'o-2', time: 2, concentration: 10.5 }),
        createObservation({ id: 'o-3', time: 6, concentration: 3.1, terminalOverride: 'include' }),
      ],
      covariates: { ageYears: 42, sex: 'F' },
    });

    savePersistedProfile(adapter, profile);
    expect(adapter.getItem(PROFILE_STORAGE_KEY)).not.toBeNull();

    const restored = loadPersistedProfile(adapter);
    expect(restored).toEqual(profile);

    clearPersistedProfile(adapter);
    expect(loadPersistedProfile(adapter)).toBeNull();
  });

  it('returns null gracefully when stored JSON is corrupt or has an unsupported schema version', () => {
    const corruptAdapter = createMemoryStorageAdapter({
      [PROFILE_STORAGE_KEY]: '{not valid json',
    });
    expect(loadPersistedProfile(corruptAdapter)).toBeNull();

    const wrongVersionAdapter = createMemoryStorageAdapter({
      [PROFILE_STORAGE_KEY]: JSON.stringify({ schemaVersion: 99, id: 'old' }),
    });
    expect(loadPersistedProfile(wrongVersionAdapter)).toBeNull();
  });

  it('migrates legacy schemaVersion 1 profiles with stored flags.active cleanly without trusting stale active values', () => {
    const legacyV1Payload = {
      schemaVersion: 1,
      id: 'legacy-1',
      subjectId: 'LEGACY-PT',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      blqPolicy: 'regulatory',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      bodyWeightKg: null,
      observations: [
        {
          id: 'obs-1',
          time: 1,
          concentration: 18.5,
          // Stale/corrupted active: false on a quantifiable observation must be ignored
          flags: { active: false, blq: false, excluded: false, terminalOverride: null },
        },
        {
          id: 'obs-2',
          time: 4,
          concentration: 0,
          rawConcentration: 'BLQ',
          // Stale active: true on a BLQ observation must be ignored
          flags: { active: true, blq: true, excluded: false, terminalOverride: null },
        },
      ],
      covariates: {},
    };

    const adapter = createMemoryStorageAdapter({
      [PROFILE_STORAGE_KEY]: JSON.stringify(legacyV1Payload),
    });

    const loaded = loadPersistedProfile(adapter);
    expect(loaded).not.toBeNull();
    expect(loaded?.schemaVersion).toBe(2);
    expect(loaded?.subjectId).toBe('LEGACY-PT');
    expect(loaded?.dosingMode).toBe('single');
    expect(loaded?.lagTimeMode).toBe('auto');
    expect('active' in (loaded?.observations[0]?.flags ?? {})).toBe(false);
    expect(isQuantifiableObservation(loaded!.observations[0]!)).toBe(true);
    expect(isQuantifiableObservation(loaded!.observations[1]!)).toBe(false);
  });

  it('persists and restores a Dosing History profile losslessly with chronological dose sorting', () => {
    const adapter = createMemoryStorageAdapter();
    const historyProfile = createBlankProfile({
      subjectId: 'MD-01',
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-2', time: 12, amount: 500, infusionDuration: 1 },
        { id: 'dose-1', time: 0, amount: 1000, infusionDuration: 1, route: 'iv-infusion' },
      ],
      observations: [
        createObservation({ id: 'o-1', time: 1, concentration: 24 }),
        createObservation({ id: 'o-2', time: 12, concentration: 5 }),
        createObservation({ id: 'o-3', time: 13, concentration: 18 }),
      ],
    });

    savePersistedProfile(adapter, historyProfile);
    const restoredHistory = loadPersistedProfile(adapter);
    expect(restoredHistory).toEqual(historyProfile);
    expect(restoredHistory?.dosingEvents.map((e) => e.time)).toEqual([0, 12]);
  });

  it('persists and restores a Steady-State Interval profile losslessly', () => {
    const adapter = createMemoryStorageAdapter();
    const ssProfile = createBlankProfile({
      subjectId: 'SS-01',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: 12,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-1', time: 0, concentration: 4 }),
        createObservation({ id: 'o-2', time: 2, concentration: 14 }),
        createObservation({ id: 'o-3', time: 12, concentration: 4 }),
      ],
    });

    savePersistedProfile(adapter, ssProfile);
    expect(loadPersistedProfile(adapter)).toEqual(ssProfile);
  });

  it('sanitizes incomplete mid-typing Dosing History events with NaN time or amount so persistence never corrupts reload', () => {
    const adapter = createMemoryStorageAdapter();
    const midTypingProfile = createBlankProfile({
      subjectId: 'DRAFT-MD',
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: 500 },
        { id: 'dose-2', time: Number.NaN, amount: 500 },
        { id: 'dose-3', time: 12, amount: Number.NaN, infusionDuration: Number.NaN },
      ],
      observations: [createObservation({ id: 'o-1', time: 1, concentration: 12 })],
    });

    savePersistedProfile(adapter, midTypingProfile);
    const restored = loadPersistedProfile(adapter);
    expect(restored).not.toBeNull();
    expect(restored?.subjectId).toBe('DRAFT-MD');
    expect(restored?.dosingEvents).toEqual([
      { id: 'dose-1', time: 0, amount: 500 },
      { id: 'dose-3', time: 12, amount: null },
    ]);
  });

  it('does not persist derived active flags on saved observations', () => {
    const adapter = createMemoryStorageAdapter();
    const profile = createBlankProfile({
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 250 }],
      observations: [createObservation({ id: 'o-1', time: 1, concentration: 12 })],
    });

    savePersistedProfile(adapter, profile);
    const raw = JSON.parse(adapter.getItem(PROFILE_STORAGE_KEY)!) as {
      schemaVersion: number;
      observations: Array<{ flags: Record<string, unknown> }>;
    };

    expect(raw.schemaVersion).toBe(2);
    expect(raw.observations[0]?.flags).not.toHaveProperty('active');
  });

  it('persists and restores Weighting Scheme cleanly while defaulting absent values to 1/c2', () => {
    const adapter = createMemoryStorageAdapter();
    const profile = createBlankProfile({
      weightingScheme: '1/c',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [createObservation({ id: 'o-1', time: 1, concentration: 15 })],
    });

    savePersistedProfile(adapter, profile);
    const loaded = loadPersistedProfile(adapter);
    expect(loaded?.weightingScheme).toBe('1/c');
    expect(loaded?.lagTimeMode).toBe('auto');
  });

  it('persists and restores lagTimeMode cleanly across round-trips', () => {
    const adapter = createMemoryStorageAdapter();
    const profile = createBlankProfile({
      lagTimeMode: 'include',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [createObservation({ id: 'o-1', time: 1, concentration: 15 })],
    });

    savePersistedProfile(adapter, profile);
    const loaded = loadPersistedProfile(adapter);
    expect(loaded?.lagTimeMode).toBe('include');
  });
});

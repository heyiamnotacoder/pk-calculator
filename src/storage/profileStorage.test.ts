import { describe, expect, it } from 'vitest';
import { createBlankProfile, createObservation } from '../pk';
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
});

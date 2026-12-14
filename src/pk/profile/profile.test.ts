import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  deleteObservation,
  evaluateProfileGate,
  insertObservation,
  isQuantifiableObservation,
  isRecordedObservation,
  normalizeProfile,
  parseConcentrationInput,
  setPrimaryDose,
  sortObservationsByTime,
  updateObservation,
} from '../index';

describe('Concentration–Time Profile Domain Schema & Mandatory Gate (Seam 1)', () => {
  it('creates an extensible V2/V3-ready profile without requiring Administration Route, T_inf, or F', () => {
    const profile = createBlankProfile();

    expect(profile.schemaVersion).toBe(2);
    expect(profile.subjectId).toBe('SUBJ-01');
    expect(profile.dosingEvents).toHaveLength(1);
    expect(profile.dosingEvents[0]?.route).toBeUndefined();
    expect(profile.dosingEvents[0]?.infusionDuration).toBeUndefined();
    expect(profile.dosingEvents[0]?.bioavailability).toBeUndefined();
    expect(profile.units).toEqual({
      time: 'h',
      concentration: 'mg/L',
      dose: 'mg',
    });
    expect(profile.observations).toEqual([]);
    expect(profile.covariates).toEqual({});
  });

  it('parses numeric, zero, and BLQ/<LLOQ concentration strings into deterministic Observation status flags', () => {
    expect(parseConcentrationInput('14.2')).toEqual({
      concentration: 14.2,
      blq: false,
      rawConcentration: '14.2',
    });
    expect(parseConcentrationInput('BLQ')).toEqual({
      concentration: 0,
      blq: true,
      rawConcentration: 'BLQ',
    });
    expect(parseConcentrationInput('<LLOQ')).toEqual({
      concentration: 0,
      blq: true,
      rawConcentration: '<LLOQ',
    });
    expect(parseConcentrationInput('0')).toEqual({
      concentration: 0,
      blq: true,
      rawConcentration: '0',
    });
  });

  it('inserts, edits, deletes, and orders Observations with blq, excluded, and terminalOverride flags while deriving quantifiable status', () => {
    let profile = createBlankProfile();
    const obsLate = createObservation({ id: 'o-3', time: 6, concentration: 4.1 });
    const obsEarly = createObservation({ id: 'o-1', time: 1, concentration: 18.5 });
    const obsMid = createObservation({
      id: 'o-2',
      time: 3,
      concentration: 9.2,
      terminalOverride: 'include',
    });

    profile = insertObservation(profile, obsLate);
    profile = insertObservation(profile, obsEarly);
    profile = insertObservation(profile, obsMid);

    expect(sortObservationsByTime(profile.observations).map((obs) => obs.id)).toEqual([
      'o-1',
      'o-2',
      'o-3',
    ]);
    const midBefore = profile.observations.find((o) => o.id === 'o-2')!;
    expect(midBefore.flags).toEqual({
      blq: false,
      excluded: false,
      terminalOverride: 'include',
    });
    expect(isQuantifiableObservation(midBefore)).toBe(true);

    profile = updateObservation(profile, 'o-2', { excluded: true });
    const midAfter = profile.observations.find((o) => o.id === 'o-2')!;
    expect(midAfter.flags).toEqual({
      blq: false,
      excluded: true,
      terminalOverride: 'include',
    });
    expect(isQuantifiableObservation(midAfter)).toBe(false);

    profile = deleteObservation(profile, 'o-2');
    expect(profile.observations.map((o) => o.id)).toEqual(['o-1', 'o-3']);
  });

  it('derives quantifiable/active observation status consistently across positive, BLQ, excluded, incomplete, and invalid-time observations', () => {
    expect(isQuantifiableObservation(createObservation({ id: 'a', time: 1, concentration: 10 }))).toBe(true);
    expect(isQuantifiableObservation(createObservation({ id: 'b', time: 1, concentration: 0, blq: true }))).toBe(false);
    expect(isQuantifiableObservation(createObservation({ id: 'c', time: 1, concentration: 10, excluded: true }))).toBe(false);
    expect(isQuantifiableObservation(createObservation({ id: 'd', time: 1, concentration: null }))).toBe(false);
    expect(isQuantifiableObservation(createObservation({ id: 'e', time: -1, concentration: 10 }))).toBe(false);
  });

  it('blocks modeling until >= 3 positive non-BLQ Observations and Dose > 0 are entered', () => {
    let profile = createBlankProfile();
    expect(evaluateProfileGate(profile).ready).toBe(false);

    profile = setPrimaryDose(profile, 500);
    profile = insertObservation(profile, createObservation({ id: 'o-1', time: 0.5, concentration: 20 }));
    profile = insertObservation(profile, createObservation({ id: 'o-2', time: 2, concentration: 12 }));
    profile = insertObservation(profile, createObservation({ id: 'o-blq', time: 8, concentration: 0, blq: true }));
    profile = insertObservation(
      profile,
      createObservation({ id: 'o-excl', time: 4, concentration: 6, excluded: true }),
    );

    const blockedGate = evaluateProfileGate(profile);
    expect(blockedGate.ready).toBe(false);
    expect(blockedGate.activeObservationCount).toBe(2);
    expect(blockedGate.issues.some((issue) => issue.code === 'MIN_OBSERVATIONS')).toBe(true);

    profile = insertObservation(profile, createObservation({ id: 'o-3', time: 6, concentration: 5 }));
    const readyGate = evaluateProfileGate(profile);
    expect(readyGate.ready).toBe(true);
    expect(readyGate.activeObservationCount).toBe(3);
    expect(readyGate.issues).toEqual([]);
  });

  it('treats an Observation with a time and a value or BLQ as recorded', () => {
    expect(isRecordedObservation(createObservation({ id: 'a', time: 1, concentration: 10 }))).toBe(true);
    expect(isRecordedObservation(createObservation({ id: 'b', time: 8, concentration: 0, blq: true }))).toBe(true);
    expect(
      isRecordedObservation(createObservation({ id: 'c', time: 4, concentration: 6, excluded: true })),
    ).toBe(true);
  });

  it('does not treat a row still waiting for its concentration as recorded', () => {
    expect(isRecordedObservation(createObservation({ id: 'd', time: 2, concentration: null }))).toBe(false);
  });

  it('requires Body Weight only when Dose unit is weight-based (mg/kg or µg/kg)', () => {
    let profile = createBlankProfile({
      units: { time: 'h', concentration: 'µg/mL', dose: 'mg/kg' },
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 5 }],
      observations: [
        createObservation({ id: 'o-1', time: 1, concentration: 15 }),
        createObservation({ id: 'o-2', time: 2, concentration: 10 }),
        createObservation({ id: 'o-3', time: 4, concentration: 5 }),
      ],
    });

    const missingWeightGate = evaluateProfileGate(profile);
    expect(missingWeightGate.ready).toBe(false);
    expect(missingWeightGate.requiresBodyWeight).toBe(true);
    expect(missingWeightGate.issues.map((i) => i.code)).toEqual(['BODY_WEIGHT_REQUIRED']);

    profile = { ...profile, bodyWeightKg: 70 };
    const readyGate = evaluateProfileGate(profile);
    expect(readyGate.ready).toBe(true);

    const fixedDoseProfile = {
      ...profile,
      units: { ...profile.units, dose: 'mg' as const },
      bodyWeightKg: null,
    };
    const fixedGate = evaluateProfileGate(fixedDoseProfile);
    expect(fixedGate.ready).toBe(true);
    expect(fixedGate.requiresBodyWeight).toBe(false);
  });

  it('normalizes a valid Concentration–Time Profile deterministically into canonical units', () => {
    const profile = createBlankProfile({
      subjectId: 'PT-104',
      units: { time: 'min', concentration: 'ng/mL', dose: 'mg/kg' },
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 2 }],
      bodyWeightKg: 75,
      observations: [
        createObservation({ id: 'o-2', time: 60, concentration: 500 }),
        createObservation({ id: 'o-1', time: 30, concentration: 1000 }),
        createObservation({ id: 'o-3', time: 120, concentration: 250 }),
      ],
    });

    const normalized = normalizeProfile(profile);
    expect(normalized.canonicalUnits).toEqual({
      time: 'h',
      dose: 'mg',
      concentration: 'mg/L',
    });
    expect(normalized.dosingEvents[0]?.amountMg).toBe(150);
    expect(normalized.observations.map((o) => o.timeHours)).toEqual([0.5, 1, 2]);
    expect(normalized.observations.map((o) => o.concentrationBase)).toEqual([1, 0.5, 0.25]);
    expect(normalized.displayUnits.auc.label).toBe('ng/mL·min');
  });
});

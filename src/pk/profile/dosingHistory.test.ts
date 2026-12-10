import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  evaluateProfileGate,
  findLeadingPostDoseBlqInfo,
  generateQuickRepeatDosingEvents,
  normalizeProfile,
  resolveBlqPolicy,
} from '../index';

describe('Multi-Dose Profile Schema, Gate, Normalization & ADR-0006 Edge Cases (Seam 1)', () => {
  it('defaults new profiles to Single Dose mode with sorted Dosing Events', () => {
    const profile = createBlankProfile({
      dosingEvents: [
        { id: 'dose-2', time: 12, amount: 250 },
        { id: 'dose-1', time: 0, amount: 500 },
      ],
    });

    expect(profile.dosingMode).toBe('single');
    expect(profile.dosingEvents.map((e) => e.id)).toEqual(['dose-1', 'dose-2']);
  });

  it('tags exact subsequent dose timestamps in Dosing History as pre-dose troughs C(t-) in the preceding interval', () => {
    const profile = createBlankProfile({
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: 1000, route: 'extravascular', bioavailability: 0.8 },
        { id: 'dose-2', time: 12, amount: 500 },
        { id: 'dose-3', time: 24, amount: 500 },
      ],
      observations: [
        createObservation({ id: 'o-0', time: 0, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
        createObservation({ id: 'o-1', time: 2, concentration: 14.0 }),
        createObservation({ id: 'o-trough-2', time: 12, concentration: 3.1 }),
        createObservation({ id: 'o-3', time: 14, concentration: 16.5 }),
        createObservation({ id: 'o-trough-3', time: 24, concentration: 4.2 }),
        createObservation({ id: 'o-4', time: 26, concentration: 17.8 }),
      ],
    });

    const normalized = normalizeProfile(profile);
    const byId = new Map(normalized.observations.map((obs) => [obs.id, obs]));

    expect(byId.get('o-0')?.preDoseTrough).toBe(false);
    expect(byId.get('o-0')?.dosingIntervalIndex).toBe(0);
    expect(byId.get('o-trough-2')?.preDoseTrough).toBe(true);
    expect(byId.get('o-trough-2')?.dosingIntervalIndex).toBe(0);
    expect(byId.get('o-trough-3')?.preDoseTrough).toBe(true);
    expect(byId.get('o-trough-3')?.dosingIntervalIndex).toBe(1);
    expect(byId.get('o-3')?.dosingIntervalIndex).toBe(1);
    expect(byId.get('o-4')?.dosingIntervalIndex).toBe(2);
    expect(normalized.dosingEvents.every((d) => d.route === 'extravascular')).toBe(true);
    expect(normalized.dosingEvents.every((d) => d.bioavailability === 0.8)).toBe(true);
  });

  it('tags t = 0 in Steady-State Interval strictly as a pre-dose trough C(0-) and normalizes tau to hours', () => {
    const profile = createBlankProfile({
      dosingMode: 'steady-state-interval',
      units: { time: 'min', concentration: 'mg/L', dose: 'mg' },
      steadyStateInterval: 720,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-trough', time: 0, concentration: 4.5 }),
        createObservation({ id: 'o-peak', time: 120, concentration: 18.2 }),
        createObservation({ id: 'o-mid', time: 360, concentration: 10.1 }),
        createObservation({ id: 'o-end', time: 720, concentration: 4.5 }),
      ],
    });

    const normalized = normalizeProfile(profile);
    expect(normalized.dosingMode).toBe('steady-state-interval');
    expect(normalized.steadyStateIntervalHours).toBe(12);
    const byId = new Map(normalized.observations.map((obs) => [obs.id, obs]));
    expect(byId.get('o-trough')?.preDoseTrough).toBe(true);
    expect(byId.get('o-peak')?.preDoseTrough).toBe(false);
    expect(byId.get('o-end')?.preDoseTrough).toBe(false);
  });

  it('accepts pre-first-dose BLQ/zero Observations silently without emitting carryover warnings', () => {
    const profile = createBlankProfile({
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 1, amount: 500 },
        { id: 'dose-2', time: 13, amount: 500 },
      ],
      observations: [
        createObservation({ id: 'o-pre', time: 0, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
        createObservation({ id: 'o-1', time: 2, concentration: 12 }),
        createObservation({ id: 'o-2', time: 6, concentration: 6 }),
        createObservation({ id: 'o-3', time: 14, concentration: 15 }),
      ],
    });

    const gate = evaluateProfileGate(profile);
    expect(gate.ready).toBe(true);
    expect(gate.warnings).toEqual([]);
  });

  it('emits a non-blocking carryover warning for quantifiable pre-first-dose Observations', () => {
    const profile = createBlankProfile({
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 1, amount: 500 },
        { id: 'dose-2', time: 13, amount: 500 },
      ],
      observations: [
        createObservation({ id: 'o-pre', time: 0, concentration: 1.8 }),
        createObservation({ id: 'o-1', time: 2, concentration: 12 }),
        createObservation({ id: 'o-2', time: 6, concentration: 6 }),
        createObservation({ id: 'o-3', time: 14, concentration: 15 }),
      ],
    });

    const gate = evaluateProfileGate(profile);
    expect(gate.ready).toBe(true);
    expect(gate.warnings).toHaveLength(1);
    expect(gate.warnings[0]?.code).toBe('PRE_DOSE_CARRYOVER');
    expect(gate.warnings[0]?.observationIds).toEqual(['o-pre']);

    const normalized = normalizeProfile(profile);
    expect(normalized.warnings).toHaveLength(1);
    expect(normalized.observations[0]?.dosingIntervalIndex).toBe(-1);
  });

  it('requires tau > 0 in Steady-State Interval mode', () => {
    const profile = createBlankProfile({
      dosingMode: 'steady-state-interval',
      steadyStateInterval: null,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-1', time: 0, concentration: 5 }),
        createObservation({ id: 'o-2', time: 2, concentration: 15 }),
        createObservation({ id: 'o-3', time: 8, concentration: 7 }),
      ],
    });
    const gate = evaluateProfileGate(profile);
    expect(gate.ready).toBe(false);
    expect(gate.issues.map((i) => i.code)).toContain('STEADY_STATE_INTERVAL_REQUIRED');
  });

  it('rejects Steady-State Interval Observations with t > tau', () => {
    const profile = createBlankProfile({
      dosingMode: 'steady-state-interval',
      steadyStateInterval: 12,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-1', time: 0, concentration: 5 }),
        createObservation({ id: 'o-2', time: 2, concentration: 15 }),
        createObservation({ id: 'o-3', time: 14, concentration: 4 }),
      ],
    });
    const gate = evaluateProfileGate(profile);
    expect(gate.ready).toBe(false);
    expect(gate.issues.map((i) => i.code)).toContain('STEADY_STATE_OBSERVATION_OUT_OF_RANGE');
  });

  it('rejects Steady-State Interval Observations with t < 0', () => {
    const profile = createBlankProfile({
      dosingMode: 'steady-state-interval',
      steadyStateInterval: 12,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-neg', time: -1, concentration: 5 }),
        createObservation({ id: 'o-1', time: 1, concentration: 15 }),
        createObservation({ id: 'o-2', time: 4, concentration: 10 }),
        createObservation({ id: 'o-3', time: 8, concentration: 6 }),
      ],
    });
    const gate = evaluateProfileGate(profile);
    expect(gate.ready).toBe(false);
    expect(gate.issues.map((i) => i.code)).toContain('VALID_OBSERVATION_TIMES');
  });

  it('rejects Dosing History profiles with fewer than 2 Dosing Events', () => {
    const profile = createBlankProfile({
      dosingMode: 'dosing-history',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-1', time: 1, concentration: 10 }),
        createObservation({ id: 'o-2', time: 2, concentration: 8 }),
        createObservation({ id: 'o-3', time: 4, concentration: 4 }),
      ],
    });
    expect(evaluateProfileGate(profile).issues.map((i) => i.code)).toContain('MIN_DOSING_EVENTS');
  });

  it('rejects Dosing History profiles containing a non-positive dose amount', () => {
    const profile = createBlankProfile({
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: 500 },
        { id: 'dose-2', time: 12, amount: 0 },
      ],
      observations: [
        createObservation({ id: 'o-1', time: 1, concentration: 10 }),
        createObservation({ id: 'o-2', time: 2, concentration: 8 }),
        createObservation({ id: 'o-3', time: 14, concentration: 9 }),
      ],
    });
    expect(evaluateProfileGate(profile).issues.map((i) => i.code)).toContain('POSITIVE_DOSE');
  });

  it('rejects Dosing History profiles containing duplicate dose timestamps', () => {
    const profile = createBlankProfile({
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: 500 },
        { id: 'dose-2', time: 0, amount: 500 },
      ],
      observations: [
        createObservation({ id: 'o-1', time: 1, concentration: 10 }),
        createObservation({ id: 'o-2', time: 2, concentration: 8 }),
        createObservation({ id: 'o-3', time: 4, concentration: 4 }),
      ],
    });
    expect(evaluateProfileGate(profile).issues.map((i) => i.code)).toContain(
      'INVALID_DOSING_EVENTS',
    );
  });

  it('resolves regulatory BLQ Policy per dosing interval while preserving post-dose pre-onset BLQs for +t_lag detection', () => {
    const dosingEvents = [
      { id: 'dose-1', time: 0, amount: 500 },
      { id: 'dose-2', time: 24, amount: 500 },
    ];
    const observations = [
      createObservation({ id: 'o-0', time: 0, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-lag', time: 0.5, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-peak-1', time: 2, concentration: 10 }),
      createObservation({ id: 'o-decay-1', time: 8, concentration: 2 }),
      createObservation({ id: 'o-trail-1', time: 18, concentration: 0, blq: true, rawConcentration: '<0.1' }),
      createObservation({ id: 'o-trough-2', time: 24, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-pre-2', time: 24.5, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-peak-2', time: 26, concentration: 15 }),
      createObservation({ id: 'o-trail-2', time: 48, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
    ];

    const resolved = resolveBlqPolicy(observations, 'regulatory', {
      dosingMode: 'dosing-history',
      dosingEvents,
    });
    const byId = new Map(resolved.entries.map((entry) => [entry.observation.id, entry]));

    expect(byId.get('o-0')?.disposition).toBe('blq-zero-for-auc');
    expect(byId.get('o-lag')?.disposition).toBe('blq-zero-for-auc');
    expect(byId.get('o-trail-1')?.disposition).toBe('blq-omitted');
    expect(byId.get('o-trough-2')?.disposition).toBe('blq-omitted');
    expect(byId.get('o-trough-2')?.preDoseTrough).toBe(true);
    expect(byId.get('o-pre-2')?.disposition).toBe('blq-zero-for-auc');
    expect(byId.get('o-trail-2')?.disposition).toBe('blq-omitted');

    const profile = createBlankProfile({ dosingMode: 'dosing-history', dosingEvents, observations });
    const normalized = normalizeProfile(profile);
    const leadingLagBlq = findLeadingPostDoseBlqInfo(normalized.observations, 0, 2);
    expect(leadingLagBlq.count).toBe(1);
    expect(leadingLagBlq.lastBlqTimeBase).toBe(0.5);
  });

  it('generates a repeating maintenance-only Dosing History cleanly', () => {
    const events = generateQuickRepeatDosingEvents({
      maintenanceDose: 500,
      interval: 12,
      doseCount: 4,
    });
    expect(events.map((e) => [e.id, e.time, e.amount])).toEqual([
      ['dose-1', 0, 500],
      ['dose-2', 12, 500],
      ['dose-3', 24, 500],
      ['dose-4', 36, 500],
    ]);
  });

  it('generates a loading plus maintenance Dosing History with shared route and infusion duration', () => {
    const events = generateQuickRepeatDosingEvents({
      startTime: 0,
      loadingDose: 1000,
      maintenanceDose: 500,
      interval: 8,
      doseCount: 3,
      infusionDuration: 1,
      route: 'iv-infusion',
    });
    expect(events).toEqual([
      { id: 'dose-1', time: 0, amount: 1000, infusionDuration: 1, route: 'iv-infusion' },
      { id: 'dose-2', time: 8, amount: 500, infusionDuration: 1, route: 'iv-infusion' },
      { id: 'dose-3', time: 16, amount: 500, infusionDuration: 1, route: 'iv-infusion' },
    ]);
  });

  it('rejects quick-repeat schedule generation when total doses N < 2', () => {
    expect(() =>
      generateQuickRepeatDosingEvents({ maintenanceDose: 500, interval: 12, doseCount: 1 }),
    ).toThrow(/between 2/);
  });
});

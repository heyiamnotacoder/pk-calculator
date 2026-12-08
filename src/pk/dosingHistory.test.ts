import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  evaluateProfileGate,
  findLeadingPostDoseBlqInfo,
  generateQuickRepeatDosingEvents,
  normalizeProfile,
  resolveBlqPolicy,
} from './index';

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

    // Dose 1 timestamp (t=0) is NOT a subsequent-dose pre-dose trough
    expect(byId.get('o-0')?.preDoseTrough).toBe(false);
    expect(byId.get('o-0')?.dosingIntervalIndex).toBe(0);

    // Exact Dose 2 (t=12) and Dose 3 (t=24) timestamps are strictly pre-dose troughs belonging to intervals 0 and 1
    expect(byId.get('o-trough-2')?.preDoseTrough).toBe(true);
    expect(byId.get('o-trough-2')?.dosingIntervalIndex).toBe(0);
    expect(byId.get('o-trough-3')?.preDoseTrough).toBe(true);
    expect(byId.get('o-trough-3')?.dosingIntervalIndex).toBe(1);

    // Post-dose observations belong to their respective intervals
    expect(byId.get('o-3')?.preDoseTrough).toBe(false);
    expect(byId.get('o-3')?.dosingIntervalIndex).toBe(1);
    expect(byId.get('o-4')?.preDoseTrough).toBe(false);
    expect(byId.get('o-4')?.dosingIntervalIndex).toBe(2);

    // Shared route and bioavailability propagate across every normalized Dosing Event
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

  it('accepts pre-first-dose BLQ/zero silently and emits a non-blocking carryover warning for positive pre-first-dose Observations', () => {
    const blqBaselineProfile = createBlankProfile({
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

    const blqGate = evaluateProfileGate(blqBaselineProfile);
    expect(blqGate.ready).toBe(true);
    expect(blqGate.warnings).toEqual([]);

    const carryoverProfile = createBlankProfile({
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

    const carryoverGate = evaluateProfileGate(carryoverProfile);
    expect(carryoverGate.ready).toBe(true);
    expect(carryoverGate.warnings).toHaveLength(1);
    expect(carryoverGate.warnings[0]?.code).toBe('PRE_DOSE_CARRYOVER');
    expect(carryoverGate.warnings[0]?.observationIds).toEqual(['o-pre']);

    const normalized = normalizeProfile(carryoverProfile);
    expect(normalized.warnings).toHaveLength(1);
    expect(normalized.observations[0]?.dosingIntervalIndex).toBe(-1);
  });

  it('requires tau > 0 in Steady-State Interval mode and rejects Observations outside [0, tau]', () => {
    const missingTau = createBlankProfile({
      dosingMode: 'steady-state-interval',
      steadyStateInterval: null,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-1', time: 0, concentration: 5 }),
        createObservation({ id: 'o-2', time: 2, concentration: 15 }),
        createObservation({ id: 'o-3', time: 8, concentration: 7 }),
      ],
    });
    const missingTauGate = evaluateProfileGate(missingTau);
    expect(missingTauGate.ready).toBe(false);
    expect(missingTauGate.issues.map((i) => i.code)).toContain('STEADY_STATE_INTERVAL_REQUIRED');

    const beyondTau = createBlankProfile({
      dosingMode: 'steady-state-interval',
      steadyStateInterval: 12,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-1', time: 0, concentration: 5 }),
        createObservation({ id: 'o-2', time: 2, concentration: 15 }),
        createObservation({ id: 'o-3', time: 14, concentration: 4 }),
      ],
    });
    const beyondTauGate = evaluateProfileGate(beyondTau);
    expect(beyondTauGate.ready).toBe(false);
    expect(beyondTauGate.issues.map((i) => i.code)).toContain('STEADY_STATE_OBSERVATION_OUT_OF_RANGE');

    const negativeTime = createBlankProfile({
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
    const negGate = evaluateProfileGate(negativeTime);
    expect(negGate.ready).toBe(false);
    expect(negGate.issues.map((i) => i.code)).toContain('VALID_OBSERVATION_TIMES');
  });

  it('rejects Dosing History profiles with fewer than 2 events, non-positive doses, or duplicate timestamps', () => {
    const singleEventHistory = createBlankProfile({
      dosingMode: 'dosing-history',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-1', time: 1, concentration: 10 }),
        createObservation({ id: 'o-2', time: 2, concentration: 8 }),
        createObservation({ id: 'o-3', time: 4, concentration: 4 }),
      ],
    });
    expect(evaluateProfileGate(singleEventHistory).issues.map((i) => i.code)).toContain(
      'MIN_DOSING_EVENTS',
    );

    const duplicateTimes = createBlankProfile({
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
    expect(evaluateProfileGate(duplicateTimes).issues.map((i) => i.code)).toContain(
      'INVALID_DOSING_EVENTS',
    );
  });

  it('resolves regulatory BLQ Policy per dosing interval while preserving post-dose pre-onset BLQs for +t_lag detection', () => {
    const dosingEvents = [
      { id: 'dose-1', time: 0, amount: 500 },
      { id: 'dose-2', time: 24, amount: 500 },
    ];
    const observations = [
      // Interval 0: delayed absorption with post-dose pre-onset BLQ at t=0.5, peak at t=2, trailing BLQ at t=18 and pre-dose trough BLQ at t=24
      createObservation({ id: 'o-0', time: 0, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-lag', time: 0.5, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-peak-1', time: 2, concentration: 10 }),
      createObservation({ id: 'o-decay-1', time: 8, concentration: 2 }),
      createObservation({ id: 'o-trail-1', time: 18, concentration: 0, blq: true, rawConcentration: '<0.1' }),
      createObservation({ id: 'o-trough-2', time: 24, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      // Interval 1: higher peak at t=26 (global Tmax=26!), trailing BLQ at t=48
      createObservation({ id: 'o-pre-2', time: 24.5, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-peak-2', time: 26, concentration: 15 }),
      createObservation({ id: 'o-trail-2', time: 48, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
    ];

    const resolved = resolveBlqPolicy(observations, 'regulatory', {
      dosingMode: 'dosing-history',
      dosingEvents,
    });
    const byId = new Map(resolved.entries.map((entry) => [entry.observation.id, entry]));

    // Interval 0 pre-Tmax BLQs (t=0, t=0.5) -> 0 for AUC
    expect(byId.get('o-0')?.disposition).toBe('blq-zero-for-auc');
    expect(byId.get('o-lag')?.disposition).toBe('blq-zero-for-auc');

    // Interval 0 post-Tmax BLQs (t=18 and pre-dose trough at t=24) MUST be omitted even though Interval 1 peaks higher at t=26
    expect(byId.get('o-trail-1')?.disposition).toBe('blq-omitted');
    expect(byId.get('o-trough-2')?.disposition).toBe('blq-omitted');
    expect(byId.get('o-trough-2')?.preDoseTrough).toBe(true);
    expect(byId.get('o-trough-2')?.dosingIntervalIndex).toBe(0);

    // Interval 1 pre-Tmax BLQ (t=24.5) -> 0 for AUC; post-Tmax BLQ (t=48) -> omitted
    expect(byId.get('o-pre-2')?.disposition).toBe('blq-zero-for-auc');
    expect(byId.get('o-trail-2')?.disposition).toBe('blq-omitted');

    // Post-dose pre-onset BLQ at t=0.5 remains preserved in normalizeProfile for +t_lag detection
    const profile = createBlankProfile({
      dosingMode: 'dosing-history',
      dosingEvents,
      observations,
    });
    const normalized = normalizeProfile(profile);
    const leadingLagBlq = findLeadingPostDoseBlqInfo(normalized.observations, 0, 2);
    expect(leadingLagBlq.count).toBe(1);
    expect(leadingLagBlq.lastBlqTimeBase).toBe(0.5);
  });

  it('generates deterministic quick-repeat Dosing Histories with optional loading dose and infusion duration', () => {
    const maintenanceOnly = generateQuickRepeatDosingEvents({
      maintenanceDose: 500,
      interval: 12,
      doseCount: 4,
    });
    expect(maintenanceOnly.map((e) => [e.id, e.time, e.amount])).toEqual([
      ['dose-1', 0, 500],
      ['dose-2', 12, 500],
      ['dose-3', 24, 500],
      ['dose-4', 36, 500],
    ]);

    const loadingPlusMaintenance = generateQuickRepeatDosingEvents({
      startTime: 0,
      loadingDose: 1000,
      maintenanceDose: 500,
      interval: 8,
      doseCount: 3,
      infusionDuration: 1,
      route: 'iv-infusion',
    });
    expect(loadingPlusMaintenance).toEqual([
      { id: 'dose-1', time: 0, amount: 1000, infusionDuration: 1, route: 'iv-infusion' },
      { id: 'dose-2', time: 8, amount: 500, infusionDuration: 1, route: 'iv-infusion' },
      { id: 'dose-3', time: 16, amount: 500, infusionDuration: 1, route: 'iv-infusion' },
    ]);

    expect(() =>
      generateQuickRepeatDosingEvents({ maintenanceDose: 500, interval: 12, doseCount: 1 }),
    ).toThrow(/between 2/);
  });
});

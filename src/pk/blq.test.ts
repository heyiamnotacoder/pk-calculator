import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BLQ_POLICY,
  createBlankProfile,
  createObservation,
  normalizeProfile,
  parseConcentrationInput,
  resolveBlqPolicy,
} from './index';

describe('BLQ Policy & Assay Token Parsing (Seam 1)', () => {
  it('recognizes BLQ, BQL, <LLOQ, <0.1, <=0.05, and 0 variants without producing NaN', () => {
    const tokens = ['BLQ', 'blq', 'BQL', '<LLOQ', '< LLOQ', '<LOQ', '<0.1', '< 0.05', '<=0.25', '<1e-2', '0', '0.0', '0.000'];

    for (const token of tokens) {
      const parsed = parseConcentrationInput(token);
      expect(parsed.blq, `expected "${token}" to be flagged BLQ`).toBe(true);
      expect(parsed.concentration, `expected "${token}" concentration to be 0`).toBe(0);
      expect(parsed.rawConcentration).toBe(token.trim());
    }

    expect(parseConcentrationInput('0.05')).toEqual({
      concentration: 0.05,
      blq: false,
      rawConcentration: '0.05',
    });
    expect(parseConcentrationInput('1.5e-2')).toEqual({
      concentration: 0.015,
      blq: false,
      rawConcentration: '1.5e-2',
    });
  });

  it('defaults Concentration–Time Profiles to the regulatory BLQ Policy', () => {
    const profile = createBlankProfile();
    expect(DEFAULT_BLQ_POLICY).toBe('regulatory');
    expect(profile.blqPolicy).toBe('regulatory');
  });

  it('applies regulatory BLQ Policy to leading, embedded pre-Tmax, embedded post-Tmax, and trailing BLQ Observations', () => {
    const observations = [
      createObservation({ id: 'o-lead', time: 0, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-rise', time: 0.5, concentration: 4.0 }),
      createObservation({ id: 'o-emb-pre', time: 1.0, concentration: 0, blq: true, rawConcentration: '<0.1' }),
      createObservation({ id: 'o-peak', time: 2.0, concentration: 15.0 }),
      createObservation({ id: 'o-post-1', time: 4.0, concentration: 9.0 }),
      createObservation({ id: 'o-emb-post', time: 6.0, concentration: 0, blq: true, rawConcentration: '<LLOQ' }),
      createObservation({ id: 'o-post-2', time: 8.0, concentration: 3.0 }),
      createObservation({ id: 'o-trail', time: 12.0, concentration: 0, blq: true, rawConcentration: '0' }),
    ];

    const resolved = resolveBlqPolicy(observations, 'regulatory');

    expect(resolved.policy).toBe('regulatory');
    expect(resolved.tMax).toBe(2.0);
    expect(resolved.cMax).toBe(15.0);

    const byId = new Map(resolved.entries.map((entry) => [entry.observation.id, entry]));

    // Leading pre-Tmax BLQ -> 0 for trapezoidal AUC, omitted from log-linear
    expect(byId.get('o-lead')).toMatchObject({
      position: 'leading',
      disposition: 'blq-zero-for-auc',
      trapezoidalConcentration: 0,
      logLinearConcentration: null,
    });

    // Embedded pre-Tmax BLQ -> 0 for trapezoidal AUC, omitted from log-linear
    expect(byId.get('o-emb-pre')).toMatchObject({
      position: 'embedded-pre-tmax',
      disposition: 'blq-zero-for-auc',
      trapezoidalConcentration: 0,
      logLinearConcentration: null,
    });

    // Embedded post-Tmax BLQ -> omitted from both trapezoidal AUC and log-linear
    expect(byId.get('o-emb-post')).toMatchObject({
      position: 'embedded-post-tmax',
      disposition: 'blq-omitted',
      trapezoidalConcentration: null,
      logLinearConcentration: null,
    });

    // Trailing post-Tmax BLQ -> omitted from both trapezoidal AUC and log-linear
    expect(byId.get('o-trail')).toMatchObject({
      position: 'trailing',
      disposition: 'blq-omitted',
      trapezoidalConcentration: null,
      logLinearConcentration: null,
    });

    expect(resolved.summary).toEqual({
      totalBlq: 4,
      zeroForAucCount: 2,
      omittedBlqCount: 2,
      leadingBlqCount: 1,
      embeddedBlqCount: 2,
      trailingBlqCount: 1,
    });

    // Trapezoidal series keeps pre-Tmax BLQ as 0 and omits post-Tmax BLQ
    expect(resolved.trapezoidalSeries.map((pt) => [pt.id, pt.concentration, pt.fromBlq])).toEqual([
      ['o-lead', 0, true],
      ['o-rise', 4.0, false],
      ['o-emb-pre', 0, true],
      ['o-peak', 15.0, false],
      ['o-post-1', 9.0, false],
      ['o-post-2', 3.0, false],
    ]);

    // Log-linear series contains strictly positive points with finite ln(C) — never ln(0) or NaN
    expect(resolved.logLinearSeries.map((pt) => pt.id)).toEqual([
      'o-rise',
      'o-peak',
      'o-post-1',
      'o-post-2',
    ]);
    for (const pt of resolved.logLinearSeries) {
      expect(pt.concentration).toBeGreaterThan(0);
      expect(Number.isFinite(pt.lnConcentration)).toBe(true);
      expect(pt.lnConcentration).toBeCloseTo(Math.log(pt.concentration), 12);
    }
  });

  it('omits all BLQ Observations (leading, embedded, and trailing) when BLQ Policy is omit-all', () => {
    const observations = [
      createObservation({ id: 'o-lead', time: 0, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-peak', time: 1, concentration: 12.0 }),
      createObservation({ id: 'o-mid', time: 3, concentration: 6.0 }),
      createObservation({ id: 'o-trail', time: 8, concentration: 0, blq: true, rawConcentration: '<0.1' }),
    ];

    const resolved = resolveBlqPolicy(observations, 'omit-all');

    expect(resolved.summary).toEqual({
      totalBlq: 2,
      zeroForAucCount: 0,
      omittedBlqCount: 2,
      leadingBlqCount: 1,
      embeddedBlqCount: 0,
      trailingBlqCount: 1,
    });
    expect(resolved.trapezoidalSeries.map((pt) => pt.id)).toEqual(['o-peak', 'o-mid']);
    expect(resolved.logLinearSeries.map((pt) => pt.id)).toEqual(['o-peak', 'o-mid']);
  });

  it('treats manually excluded Observations as excluded rather than BLQ and breaks Cmax ties at earliest time', () => {
    const observations = [
      createObservation({ id: 'o-lead', time: 0, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-tie-1', time: 1, concentration: 20 }),
      createObservation({ id: 'o-blq-mid', time: 1.5, concentration: 0, blq: true, rawConcentration: '<LLOQ' }),
      createObservation({ id: 'o-tie-2', time: 2, concentration: 20 }),
      createObservation({ id: 'o-excl-blq', time: 0.5, concentration: 0, blq: true, excluded: true, rawConcentration: 'BLQ' }),
    ];

    const resolved = resolveBlqPolicy(observations, 'regulatory');

    // Earliest Cmax time is 1, so t = 1.5 is post-Tmax and omitted
    expect(resolved.tMax).toBe(1);
    const byId = new Map(resolved.entries.map((e) => [e.observation.id, e]));
    expect(byId.get('o-blq-mid')?.disposition).toBe('blq-omitted');
    expect(byId.get('o-excl-blq')?.disposition).toBe('excluded');
    expect(resolved.summary.totalBlq).toBe(2);
  });

  it('carries BLQ Policy and resolved BLQ dispositions into normalizeProfile deterministically', () => {
    const profile = createBlankProfile({
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 300 }],
      blqPolicy: 'regulatory',
      observations: [
        createObservation({ id: 'o-0', time: 0, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
        createObservation({ id: 'o-1', time: 1, concentration: 12 }),
        createObservation({ id: 'o-2', time: 2, concentration: 18 }),
        createObservation({ id: 'o-3', time: 6, concentration: 7 }),
        createObservation({ id: 'o-4', time: 12, concentration: 0, blq: true, rawConcentration: '<0.1' }),
      ],
    });

    const normalized = normalizeProfile(profile);
    expect(normalized.blqPolicy).toBe('regulatory');
    expect(normalized.observations.map((o) => [o.id, o.blqDisposition])).toEqual([
      ['o-0', 'blq-zero-for-auc'],
      ['o-1', 'active'],
      ['o-2', 'active'],
      ['o-3', 'active'],
      ['o-4', 'blq-omitted'],
    ]);
  });
});

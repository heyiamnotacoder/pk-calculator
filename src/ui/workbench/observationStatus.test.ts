import { describe, expect, it } from 'vitest';
import { describeObservationStatus } from './observationStatus';

const READY = { ready: true, activeObservationCount: 10, totalObservationCount: 10, issues: [] };

describe('describeObservationStatus', () => {
  it('labels the chip with included over total observations', () => {
    expect(describeObservationStatus(READY).label).toBe('10/10 observations');
  });

  it('says the observations are included on hover', () => {
    expect(describeObservationStatus(READY).detail).toBe('10/10 observations included');
  });

  it('uses the singular for a single observation', () => {
    const one = { ...READY, ready: false, activeObservationCount: 1, totalObservationCount: 1 };
    expect(describeObservationStatus(one).label).toBe('1/1 observation');
  });

  it('adds what still blocks modelling to the hover text', () => {
    const blocked = {
      ready: false,
      activeObservationCount: 8,
      totalObservationCount: 10,
      issues: [{ code: 'POSITIVE_DOSE' as const, message: 'Enter a positive administered Dose (> 0).' }],
    };
    expect(describeObservationStatus(blocked).detail).toBe(
      '8/10 observations included. Enter a positive administered Dose (> 0).',
    );
  });
});

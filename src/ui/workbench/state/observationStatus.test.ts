import { describe, expect, it } from 'vitest';
import { createObservation } from '../../../pk';
import { describeObservationStatus } from './observationStatus';

const tenRecorded = Array.from({ length: 10 }, (_, i) =>
  createObservation({ id: `o-${i}`, time: i + 1, concentration: 20 - i }),
);

describe('describeObservationStatus', () => {
  it('labels the chip with included over recorded observations', () => {
    expect(describeObservationStatus(tenRecorded, []).label).toBe('10/10 observations');
  });

  it('says the observations are included in the detail text', () => {
    expect(describeObservationStatus(tenRecorded, []).detail).toBe('10/10 observations included');
  });

  it('counts only Observations the user excluded as not included', () => {
    const withExcluded = [
      ...tenRecorded.slice(1),
      createObservation({ id: 'x', time: 0.5, concentration: 9, excluded: true }),
    ];
    expect(describeObservationStatus(withExcluded, []).label).toBe('9/10 observations');
  });

  it('keeps BLQ Observations included, since the BLQ Policy decides how they are used', () => {
    const withBlq = [
      ...tenRecorded.slice(1),
      createObservation({ id: 'b', time: 30, concentration: 0, blq: true }),
    ];
    expect(describeObservationStatus(withBlq, []).label).toBe('10/10 observations');
  });

  it('leaves rows still waiting for a concentration out of the total', () => {
    const withPending = [...tenRecorded, createObservation({ id: 'p', time: 40, concentration: null })];
    expect(describeObservationStatus(withPending, []).label).toBe('10/10 observations');
  });

  it('uses the singular for a single observation', () => {
    expect(describeObservationStatus(tenRecorded.slice(0, 1), []).label).toBe('1/1 observation');
  });

  it('adds what still blocks modelling to the detail text', () => {
    const issues = [{ code: 'POSITIVE_DOSE' as const, message: 'Enter a positive administered Dose (> 0).' }];
    expect(describeObservationStatus(tenRecorded, issues).detail).toBe(
      '10/10 observations included. Enter a positive administered Dose (> 0).',
    );
  });
});

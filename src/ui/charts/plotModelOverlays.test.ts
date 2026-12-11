import { describe, expect, it } from 'vitest';
import { evaluateCandidateCurveDisplay, type ModelCandidateResult } from '../../pk';
import { buildSampleTimes } from './plotModelOverlays';

function bolusHistoryCandidate(doseTimes: readonly number[]): ModelCandidateResult {
  const curveDisplay = {
    kind: 'iv-bolus',
    A: 10,
    alpha: 0.001,
    B: null,
    beta: null,
    regimen: { kind: 'history', doses: doseTimes.map((time) => ({ time, scale: 1 })) },
  };
  return { status: 'fitted', route: 'iv-bolus', curveDisplay } as unknown as ModelCandidateResult;
}

describe('buildSampleTimes', () => {
  it('samples a full bolus jump at every Dosing Event, even at large display times', () => {
    const doseTimes = [0, 720, 1440, 2160];
    const candidate = bolusHistoryCandidate(doseTimes);
    const times = buildSampleTimes(2880, candidate);
    const values = evaluateCandidateCurveDisplay(candidate, times);

    for (const doseTime of doseTimes.slice(1)) {
      const troughIndex = times.lastIndexOf(doseTime);
      expect(values[troughIndex + 1]! - values[troughIndex]!).toBeCloseTo(10, 3);
    }
  });
});

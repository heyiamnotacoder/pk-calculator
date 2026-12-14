import { describe, expect, it } from 'vitest';
import { percentPredictionError } from './modelDiagnostics';

describe('percentPredictionError', () => {
  it('computes signed percent prediction error from base observed and predicted concentrations', () => {
    expect(percentPredictionError({ observedBase: 11.23, predictedBase: 10 })).toBeCloseTo(12.3, 10);
    expect(percentPredictionError({ observedBase: 9.6, predictedBase: 10 })).toBeCloseTo(-4.0, 10);
  });

  it('returns null when predicted concentration is zero or negative', () => {
    expect(percentPredictionError({ observedBase: 5, predictedBase: 0 })).toBeNull();
    expect(percentPredictionError({ observedBase: 5, predictedBase: -2 })).toBeNull();
  });

  it('returns null when observed or predicted concentration is non-finite', () => {
    expect(percentPredictionError({ observedBase: Number.NaN, predictedBase: 10 })).toBeNull();
    expect(percentPredictionError({ observedBase: 10, predictedBase: Number.POSITIVE_INFINITY })).toBeNull();
  });
});

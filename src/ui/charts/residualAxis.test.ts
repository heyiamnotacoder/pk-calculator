import { describe, expect, it } from 'vitest';
import {
  formatPercentErrorLabel,
  percentErrorAxisLimit,
  percentErrorAxisTicks,
} from './residualAxis';

describe('residualAxis', () => {
  it('keeps percentErrorAxisLimit at 20 when all values stay inside the ±20 band', () => {
    expect(percentErrorAxisLimit([])).toBe(20);
    expect(percentErrorAxisLimit([-19.9, 0, 12.3, 20])).toBe(20);
  });

  it('widens percentErrorAxisLimit to the next multiple of 10 when a value goes past ±20', () => {
    expect(percentErrorAxisLimit([5, 23])).toBe(30);
    expect(percentErrorAxisLimit([-30.1, 10])).toBe(40);
    expect(percentErrorAxisLimit([-30])).toBe(30);
  });

  it('ignores non-finite values when computing percentErrorAxisLimit', () => {
    expect(percentErrorAxisLimit([Number.NaN, Number.POSITIVE_INFINITY, -8])).toBe(20);
  });

  it('produces symmetric axis ticks spanning -limit to +limit through 0', () => {
    expect(percentErrorAxisTicks(20)).toEqual([-20, -10, 0, 10, 20]);
    expect(percentErrorAxisTicks(30)).toEqual([-30, -15, 0, 15, 30]);
  });

  it('formats positive percent prediction errors with a leading plus sign', () => {
    expect(formatPercentErrorLabel(12.34)).toBe('+12.3 %');
  });

  it('formats negative percent prediction errors with a Unicode minus sign', () => {
    expect(formatPercentErrorLabel(-4)).toBe('−4.0 %');
  });

  it('formats values rounding to zero without a negative-zero sign', () => {
    expect(formatPercentErrorLabel(-0.001)).toBe('0.0 %');
    expect(formatPercentErrorLabel(0)).toBe('0.0 %');
  });
});

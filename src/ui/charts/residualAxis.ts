const DEFAULT_PERCENT_ERROR_LIMIT = 20;
const PERCENT_ERROR_STEP = 10;

/**
 * Symmetric % prediction error y-axis bound: fixed at ±20 % unless a point
 * exceeds the band, in which case it widens to the next multiple of 10 %.
 */
export function percentErrorAxisLimit(values: readonly number[]): number {
  let maxAbs = 0;
  for (const value of values) {
    if (!Number.isFinite(value)) {
      continue;
    }
    const abs = Math.abs(value);
    if (abs > maxAbs) {
      maxAbs = abs;
    }
  }
  if (maxAbs <= DEFAULT_PERCENT_ERROR_LIMIT) {
    return DEFAULT_PERCENT_ERROR_LIMIT;
  }
  return Math.ceil(maxAbs / PERCENT_ERROR_STEP) * PERCENT_ERROR_STEP;
}

export function percentErrorAxisTicks(limit: number): readonly number[] {
  const half = limit / 2;
  return [-limit, -half, 0, half, limit];
}

export function formatPercentErrorTick(value: number): string {
  if (value === 0) {
    return '0%';
  }
  return value > 0 ? `+${value}%` : `−${Math.abs(value)}%`;
}

export function formatPercentErrorLabel(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  const rounded = Math.abs(value).toFixed(1);
  if (rounded === '0.0') {
    return '0.0 %';
  }
  return value > 0 ? `+${rounded} %` : `−${rounded} %`;
}

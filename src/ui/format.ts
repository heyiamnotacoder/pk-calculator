import { format } from 'd3-format';

const compactFormatter = format('~g');

export function formatNumericValue(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  if (value === 0) {
    return '0';
  }
  const abs = Math.abs(value);
  if (abs >= 1e5 || abs < 1e-4) {
    return value.toExponential(3);
  }
  return compactFormatter(Number(value.toPrecision(5)));
}

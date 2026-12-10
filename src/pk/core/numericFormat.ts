import { format } from 'd3-format';

const compactFormatter = format('~g');

/**
 * Single source of truth for displaying pharmacokinetic numbers across
 * UI parameter tables, dosing cards, plots, and KaTeX Derivation Traces.
 */
export function formatDisplayNumber(value: number): string {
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

/**
 * Single source of truth for formatting parameter %CV across tables and Derivation Traces.
 */
export function formatCvPercent(cv: number | null): string {
  if (cv === null || !Number.isFinite(cv)) {
    return '—';
  }
  if (cv < 0.01) {
    return '<0.01%';
  }
  return `${cv.toFixed(1)}%`;
}

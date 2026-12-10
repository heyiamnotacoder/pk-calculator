import { formatDisplayNumber } from '../pk/core/numericFormat';

export function formatNumericValue(value: number): string {
  return formatDisplayNumber(value);
}

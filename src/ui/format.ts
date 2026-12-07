import { formatDisplayNumber } from '../pk/numericFormat';

export function formatNumericValue(value: number): string {
  return formatDisplayNumber(value);
}

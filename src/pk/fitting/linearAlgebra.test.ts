import { describe, expect, it } from 'vitest';
import { solveLeastSquaresQr } from './linearAlgebra';

describe('solveLeastSquaresQr', () => {
  it('recovers exact coefficients and zero residual for a consistent overdetermined system', () => {
    const a = [
      [1, 0.5],
      [1, 1.5],
      [1, 3],
      [1, 4],
    ];
    const b = a.map(([one, x]) => 2 * one! + 0.75 * x!);
    const result = solveLeastSquaresQr(a, b)!;
    expect(result.solution[0]).toBeCloseTo(2, 12);
    expect(result.solution[1]).toBeCloseTo(0.75, 12);
    expect(result.residualSumOfSquares).toBeCloseTo(0, 20);
  });

  it('reports the least-squares residual sum of squares for an inconsistent system', () => {
    const result = solveLeastSquaresQr([[1], [1]], [1, 3])!;
    expect(result.solution[0]).toBeCloseTo(2, 12);
    expect(result.residualSumOfSquares).toBeCloseTo(2, 12);
  });

  it('returns null for a rank-deficient design', () => {
    expect(solveLeastSquaresQr([[1, 2], [2, 4], [3, 6]], [1, 2, 3])).toBeNull();
  });
});

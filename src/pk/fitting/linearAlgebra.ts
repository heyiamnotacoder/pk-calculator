/**
 * Deterministic linear algebra primitives for nonlinear least squares and covariance inversion.
 */

const PIVOT_EPS = 1e-15;

export interface MatrixInversionResult {
  readonly inverse: readonly (readonly number[])[];
  readonly minRelativePivot: number;
}

export interface NormalEquations {
  readonly jtj: number[][];
  readonly gradient: number[];
}

/**
 * Assemble the symmetric normal matrix J^T J and optionally the gradient vector J^T r.
 */
export function computeNormalEquations(
  jacobian: readonly (readonly number[])[],
  residuals?: readonly number[],
): NormalEquations {
  const n = jacobian.length;
  const p = jacobian[0]?.length ?? 0;
  const jtj: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const gradient = new Array<number>(p).fill(0);

  for (let i = 0; i < n; i += 1) {
    const row = jacobian[i]!;
    const ri = residuals ? residuals[i]! : 0;
    for (let j = 0; j < p; j += 1) {
      const jij = row[j]!;
      if (residuals) {
        gradient[j] = gradient[j]! + jij * ri;
      }
      for (let k = j; k < p; k += 1) {
        jtj[j]![k] = jtj[j]![k]! + jij * row[k]!;
      }
    }
  }

  for (let j = 0; j < p; j += 1) {
    for (let k = 0; k < j; k += 1) {
      jtj[j]![k] = jtj[k]![j]!;
    }
  }

  return { jtj, gradient };
}

/**
 * Solve A * x = b using Gaussian elimination with scaled partial pivoting.
 * Returns null if the matrix is singular or produces non-finite values.
 */
export function solveLinearSystem(
  matrix: readonly (readonly number[])[],
  rhs: readonly number[],
): number[] | null {
  const n = matrix.length;
  if (n === 0 || rhs.length !== n) {
    return null;
  }

  const a: number[][] = matrix.map((row, i) => [...row, rhs[i]!]);

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxScaled = 0;
    for (let row = col; row < n; row += 1) {
      let rowMax = 0;
      for (let j = col; j < n; j += 1) {
        const absVal = Math.abs(a[row]![j]!);
        if (absVal > rowMax) {
          rowMax = absVal;
        }
      }
      if (rowMax <= PIVOT_EPS) {
        continue;
      }
      const scaled = Math.abs(a[row]![col]!) / rowMax;
      if (scaled > maxScaled) {
        maxScaled = scaled;
        pivotRow = row;
      }
    }

    const pivotVal = a[pivotRow]![col]!;
    if (!Number.isFinite(pivotVal) || Math.abs(pivotVal) <= PIVOT_EPS) {
      return null;
    }

    if (pivotRow !== col) {
      const tmp = a[col]!;
      a[col] = a[pivotRow]!;
      a[pivotRow] = tmp;
    }

    const pivot = a[col]![col]!;
    for (let row = col + 1; row < n; row += 1) {
      const factor = a[row]![col]! / pivot;
      a[row]![col] = 0;
      for (let j = col + 1; j <= n; j += 1) {
        a[row]![j] = a[row]![j]! - factor * a[col]![j]!;
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = a[i]![n]!;
    for (let j = i + 1; j < n; j += 1) {
      sum -= a[i]![j]! * x[j]!;
    }
    const val = sum / a[i]![i]!;
    if (!Number.isFinite(val)) {
      return null;
    }
    x[i] = val;
  }

  return x;
}

/**
 * Invert a square matrix using Gauss–Jordan elimination with partial pivoting.
 * Also reports minRelativePivot (smallest |pivot| / maxMatrixEntry) to detect ill-conditioning.
 */
export function invertMatrix(
  matrix: readonly (readonly number[])[],
  relativeConditionFloor = 1e-12,
): MatrixInversionResult | null {
  const n = matrix.length;
  if (n === 0) {
    return null;
  }

  let maxEntry = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      const absVal = Math.abs(matrix[i]![j]!);
      if (!Number.isFinite(absVal)) {
        return null;
      }
      if (absVal > maxEntry) {
        maxEntry = absVal;
      }
    }
  }
  if (maxEntry <= PIVOT_EPS) {
    return null;
  }

  const aug: number[][] = matrix.map((row, i) => {
    const identityRow = new Array<number>(n).fill(0);
    identityRow[i] = 1;
    return [...row, ...identityRow];
  });

  let minRelativePivot = Infinity;

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxPivot = Math.abs(aug[col]![col]!);
    for (let row = col + 1; row < n; row += 1) {
      const candidate = Math.abs(aug[row]![col]!);
      if (candidate > maxPivot) {
        maxPivot = candidate;
        pivotRow = row;
      }
    }

    const relPivot = maxPivot / maxEntry;
    if (!Number.isFinite(relPivot) || relPivot <= relativeConditionFloor) {
      return null;
    }
    if (relPivot < minRelativePivot) {
      minRelativePivot = relPivot;
    }

    if (pivotRow !== col) {
      const tmp = aug[col]!;
      aug[col] = aug[pivotRow]!;
      aug[pivotRow] = tmp;
    }

    const pivot = aug[col]![col]!;
    for (let j = 0; j < 2 * n; j += 1) {
      aug[col]![j] = aug[col]![j]! / pivot;
    }

    for (let row = 0; row < n; row += 1) {
      if (row === col) {
        continue;
      }
      const factor = aug[row]![col]!;
      if (factor === 0) {
        continue;
      }
      for (let j = 0; j < 2 * n; j += 1) {
        aug[row]![j] = aug[row]![j]! - factor * aug[col]![j]!;
      }
    }
  }

  const inverse = aug.map((row) => row.slice(n));
  for (const row of inverse) {
    for (const val of row) {
      if (!Number.isFinite(val)) {
        return null;
      }
    }
  }

  return { inverse, minRelativePivot };
}

/**
 * Deterministic linear algebra and statistical primitives for nonlinear regression,
 * Jacobian covariance estimation, Student-t confidence intervals, and residual runs testing.
 */

const PIVOT_EPS = 1e-15;

export interface MatrixInversionResult {
  readonly inverse: readonly (readonly number[])[];
  readonly minRelativePivot: number;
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

/** Lanczos approximation of ln(Gamma(z)) for z > 0. */
export function logGamma(z: number): number {
  const coeffs = [
    76.18009172947146,
    -86.50532032941678,
    24.01409824083091,
    -1.231739572450155,
    0.001208650973866179,
    -0.000005395239384953,
  ];
  const x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const c of coeffs) {
    y += 1;
    ser += c / y;
  }
  return -tmp + Math.log((2.5066282746310002 * ser) / x);
}

function betaContinuedFraction(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3e-14;
  const fpMin = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;

  for (let m = 1; m <= maxIter; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) {
      break;
    }
  }
  return h;
}

/** Regularized incomplete beta function I_x(a, b) for 0 <= x <= 1, a > 0, b > 0. */
export function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(a, b, x)) / a;
  }
  return 1 - (bt * betaContinuedFraction(b, a, 1 - x)) / b;
}

/**
 * Exact two-tailed 95% Student-t critical value t_{0.975, df} for df >= 1.
 * Solves I_{df / (df + t^2)}(df / 2, 1 / 2) = 0.05 via bisection on x = df / (df + t^2).
 */
export function studentTCritical95(df: number): number | null {
  if (!Number.isFinite(df) || df < 1) {
    return null;
  }
  if (df > 1e6) {
    return 1.959963984540054;
  }
  const targetAlpha = 0.05;
  const a = df / 2;
  const b = 0.5;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 80; i += 1) {
    const mid = 0.5 * (lo + hi);
    const val = regularizedIncompleteBeta(mid, a, b);
    if (val < targetAlpha) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const x = 0.5 * (lo + hi);
  return Math.sqrt((df * (1 - x)) / x);
}

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) {
    return Number.NEGATIVE_INFINITY;
  }
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

/**
 * Exact lower-tail Wald–Wolfowitz runs probability P(R <= observedRuns) given nPos positive
 * and nNeg negative residuals. Tests for systematic clustering (too few runs).
 */
export function exactRunsLowerTailPValue(
  nPos: number,
  nNeg: number,
  observedRuns: number,
): number | null {
  if (nPos < 1 || nNeg < 1 || observedRuns < 2) {
    return null;
  }
  const total = nPos + nNeg;
  const logDenom = logChoose(total, nPos);
  const maxRuns = 2 * Math.min(nPos, nNeg) + (nPos === nNeg ? 0 : 1);
  const upper = Math.min(observedRuns, maxRuns);

  let cumulative = 0;
  for (let r = 2; r <= upper; r += 1) {
    let prob = 0;
    if (r % 2 === 0) {
      const k = r / 2;
      const logCount = Math.LN2 + logChoose(nPos - 1, k - 1) + logChoose(nNeg - 1, k - 1);
      if (Number.isFinite(logCount)) {
        prob = Math.exp(logCount - logDenom);
      }
    } else {
      const k = (r - 1) / 2;
      const logTerm1 = logChoose(nPos - 1, k) + logChoose(nNeg - 1, k - 1);
      const logTerm2 = logChoose(nPos - 1, k - 1) + logChoose(nNeg - 1, k);
      if (Number.isFinite(logTerm1)) {
        prob += Math.exp(logTerm1 - logDenom);
      }
      if (Number.isFinite(logTerm2)) {
        prob += Math.exp(logTerm2 - logDenom);
      }
    }
    cumulative += prob;
  }

  return Math.min(1, Math.max(0, cumulative));
}

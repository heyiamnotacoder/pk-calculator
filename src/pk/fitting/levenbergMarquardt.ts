import { computeNormalEquations, solveLinearSystem } from './linearAlgebra';

export interface LevenbergMarquardtProblem {
  readonly initialParams: readonly number[];
  readonly lowerBounds?: readonly number[];
  readonly upperBounds?: readonly number[];
  /** Weighted residual vector r_i = sqrt(w_i) * (y_i - f(t_i, params)) */
  readonly evaluateResiduals: (params: readonly number[]) => readonly number[];
  /** Analytical Jacobian of residuals: J[i][j] = dr_i / d(params_j) */
  readonly evaluateJacobian?: (params: readonly number[]) => readonly (readonly number[])[];
  readonly maxIterations?: number;
  readonly ftol?: number;
  readonly xtol?: number;
  readonly gtol?: number;
}

export interface LevenbergMarquardtResult {
  readonly params: readonly number[];
  readonly residuals: readonly number[];
  readonly sse: number;
  readonly iterations: number;
  readonly converged: boolean;
}

function clampParams(
  params: readonly number[],
  lowerBounds?: readonly number[],
  upperBounds?: readonly number[],
): number[] {
  return params.map((value, j) => {
    let clamped = value;
    const lower = lowerBounds?.[j];
    const upper = upperBounds?.[j];
    if (lower !== undefined && clamped < lower) {
      clamped = lower;
    }
    if (upper !== undefined && clamped > upper) {
      clamped = upper;
    }
    return clamped;
  });
}

function sumOfSquares(values: readonly number[]): number {
  let total = 0;
  for (const val of values) {
    total += val * val;
  }
  return total;
}

function finiteDifferenceJacobian(
  params: readonly number[],
  evaluateResiduals: (p: readonly number[]) => readonly number[],
): number[][] {
  const p = params.length;
  const r0 = evaluateResiduals(params);
  const n = r0.length;
  const jac: number[][] = Array.from({ length: n }, () => new Array<number>(p).fill(0));

  for (let j = 0; j < p; j += 1) {
    const h = 1e-6 * Math.max(Math.abs(params[j]!), 1);
    const plus = [...params];
    const minus = [...params];
    plus[j] = params[j]! + h;
    minus[j] = params[j]! - h;
    const rPlus = evaluateResiduals(plus);
    const rMinus = evaluateResiduals(minus);
    for (let i = 0; i < n; i += 1) {
      jac[i]![j] = (rPlus[i]! - rMinus[i]!) / (2 * h);
    }
  }
  return jac;
}

/**
 * Deterministic Levenberg–Marquardt nonlinear least-squares optimizer with Marquardt diagonal
 * scaling and Nielsen damping updates. Zero randomness; bit-identical across runs.
 */
export function solveLevenbergMarquardt(
  problem: LevenbergMarquardtProblem,
): LevenbergMarquardtResult {
  const maxIterations = problem.maxIterations ?? 250;
  const ftol = problem.ftol ?? 1e-13;
  const xtol = problem.xtol ?? 1e-12;
  const gtol = problem.gtol ?? 1e-12;

  let params = clampParams(problem.initialParams, problem.lowerBounds, problem.upperBounds);
  const p = params.length;
  let residuals = problem.evaluateResiduals(params);
  let sse = sumOfSquares(residuals);

  let lambda = 1e-3;
  let nu = 2;
  let iterations = 0;
  let converged = false;

  if (!Number.isFinite(sse)) {
    return { params, residuals, sse, iterations: 0, converged: false };
  }

  for (let iter = 0; iter < maxIterations; iter += 1) {
    iterations = iter + 1;
    const jac = problem.evaluateJacobian
      ? problem.evaluateJacobian(params)
      : finiteDifferenceJacobian(params, problem.evaluateResiduals);

    const { jtj, gradient: grad } = computeNormalEquations(jac, residuals);

    let maxGrad = 0;
    for (let j = 0; j < p; j += 1) {
      const absG = Math.abs(grad[j]!);
      if (absG > maxGrad) {
        maxGrad = absG;
      }
    }
    if (maxGrad <= gtol) {
      converged = true;
      break;
    }

    let stepAccepted = false;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const damped: number[][] = jtj.map((row, j) => {
        const nextRow = [...row];
        const diagScale = Math.max(Math.abs(row[j]!), 1e-8);
        nextRow[j] = row[j]! + lambda * diagScale;
        return nextRow;
      });
      const negGrad = grad.map((g) => -g);
      const delta = solveLinearSystem(damped, negGrad);

      if (!delta) {
        lambda *= nu;
        nu *= 2;
        if (lambda > 1e16) {
          break;
        }
        continue;
      }

      const candidateParams = clampParams(
        params.map((val, j) => val + delta[j]!),
        problem.lowerBounds,
        problem.upperBounds,
      );
      const actualDelta = candidateParams.map((val, j) => val - params[j]!);
      const stepNorm = Math.hypot(...actualDelta);
      const paramNorm = Math.hypot(...params);

      if (stepNorm <= xtol * (paramNorm + xtol)) {
        converged = true;
        stepAccepted = true;
        break;
      }

      const candidateResiduals = problem.evaluateResiduals(candidateParams);
      const candidateSse = sumOfSquares(candidateResiduals);

      if (Number.isFinite(candidateSse) && candidateSse < sse) {
        // Predicted reduction from quadratic model: 0.5 * delta^T * (lambda * D * delta - grad)
        let predictedReduction = 0;
        for (let j = 0; j < p; j += 1) {
          const diagScale = Math.max(Math.abs(jtj[j]![j]!), 1e-8);
          predictedReduction += actualDelta[j]! * (lambda * diagScale * actualDelta[j]! - grad[j]!);
        }
        const actualReduction = sse - candidateSse;
        const gainRatio =
          predictedReduction > 0 ? actualReduction / predictedReduction : 1;

        const relSseChange = actualReduction / Math.max(sse, 1e-30);
        params = candidateParams;
        residuals = candidateResiduals;
        sse = candidateSse;

        lambda *= Math.max(1 / 3, 1 - (2 * gainRatio - 1) ** 3);
        lambda = Math.max(lambda, 1e-12);
        nu = 2;
        stepAccepted = true;

        if (relSseChange <= ftol || sse <= 1e-30) {
          converged = true;
        }
        break;
      }

      lambda *= nu;
      nu *= 2;
      if (lambda > 1e16) {
        break;
      }
    }

    if (converged || !stepAccepted) {
      break;
    }
  }

  return {
    params,
    residuals,
    sse,
    iterations,
    converged,
  };
}

/** Deterministically evaluate multiple starting seeds and return the lowest-SSE LM result. */
export function runMultiSeedLevenbergMarquardt<TSeed>(
  seeds: readonly TSeed[],
  runSingle: (seed: TSeed) => LevenbergMarquardtResult,
): LevenbergMarquardtResult {
  let best = runSingle(seeds[0]!);
  for (let i = 1; i < seeds.length; i += 1) {
    const candidate = runSingle(seeds[i]!);
    if (Number.isFinite(candidate.sse) && candidate.sse < best.sse) {
      best = candidate;
    }
  }
  return best;
}

/** Closed-form weighted linear projection scale = (sum w_i y_i b_i) / (sum w_i b_i^2). */
export function estimateWeightedLinearScale(
  observations: readonly { readonly timeHours: number; readonly concentrationBase: number }[],
  evaluateBasis: (timeHours: number) => number,
  sqrtWeights: readonly number[],
): number {
  let num = 0;
  let den = 0;
  for (let i = 0; i < observations.length; i += 1) {
    const pt = observations[i]!;
    const w = sqrtWeights[i]! * sqrtWeights[i]!;
    const basis = evaluateBasis(pt.timeHours);
    num += w * pt.concentrationBase * basis;
    den += w * basis * basis;
  }
  if (den > 0 && Number.isFinite(num / den) && num / den > 0) {
    return num / den;
  }
  return Math.max(observations[0]?.concentrationBase ?? 1, 1e-3);
}

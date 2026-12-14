/**
 * PROTOTYPE exact multi-compartment Clinical Dosing solves for the #85 experimentation pass
 * (ADR-0012). Not production code: slices 2–5 of #84 rebuild these behind the public solvers.
 *
 * A dosing model is the Disposition (per-mg exponential phases c_i, lambda_i for input into the
 * central compartment, F folded in) plus the input (bolus, zero-order infusion, or first-order
 * absorption with an Absorption Lag Time). Every concentration reuses the existing single-dose and
 * steady-state basis evaluators from `src/pk/kinetics`; only the per-phase AUC integrals are new.
 */
import {
  deriveTwoCompExtravascularMacro,
  evaluateBatemanFactor,
  evaluateInfusionBasis,
  evaluateSteadyStateBatemanFactor,
  evaluateSteadyStateInfusionBasis,
  steadyStateExpBasis,
  type ModelCandidateResult,
} from '../../../src/pk';

export interface Phase {
  /** Concentration per mg of dose (mg/L per mg). */
  readonly coefficient: number;
  readonly rate: number;
}

export type DosingInput =
  | { readonly kind: 'bolus' }
  | { readonly kind: 'infusion'; readonly duration: number }
  | { readonly kind: 'first-order'; readonly ka: number; readonly tLag: number };

export interface DosingModel {
  readonly phases: readonly Phase[];
  readonly input: DosingInput;
}

/** Fixed solver constants under test (recorded in ADR-0012). */
export const SOLVER = {
  /** Relative bracket width at which a bisection stops. */
  relativeTolerance: 1e-10,
  maxBisectionIterations: 100,
  maxBracketDoublings: 60,
  /** Grid points scanned over [t_lag, tau] before golden-section refinement of T_max,ss. */
  peakGridPoints: 64,
  goldenIterations: 60,
} as const;

export interface SolveStats {
  readonly bracketDoublings: number;
  readonly iterations: number;
}

/** Disposition and input of a fitted linear candidate, per mg of the profile's reference dose. */
export function toDosingModel(
  candidate: ModelCandidateResult,
  referenceDoseMg: number,
): DosingModel {
  const curve = candidate.curveBase;
  if (!curve) {
    throw new Error(`${candidate.modelId} has no fitted curve`);
  }
  const perMg = (value: number) => value / referenceDoseMg;
  switch (curve.kind) {
    case 'iv-bolus':
    case 'iv-infusion': {
      const phases: Phase[] = [{ coefficient: perMg(curve.A), rate: curve.alpha }];
      if (curve.B != null && curve.beta != null)
        phases.push({ coefficient: perMg(curve.B), rate: curve.beta });
      if (curve.C != null && curve.gamma != null)
        phases.push({ coefficient: perMg(curve.C), rate: curve.gamma });
      return {
        phases,
        input:
          curve.kind === 'iv-bolus'
            ? { kind: 'bolus' }
            : { kind: 'infusion', duration: curve.infusionDuration },
      };
    }
    case 'extravascular-1comp':
      return {
        phases: [{ coefficient: perMg(curve.doseOverVd), rate: curve.ke }],
        input: { kind: 'first-order', ka: curve.ka, tLag: curve.tLag ?? 0 },
      };
    case 'extravascular-2comp': {
      const { alpha, beta, c1, c2 } = deriveTwoCompExtravascularMacro(curve);
      return {
        phases: [
          { coefficient: perMg(curve.doseOverVc * c1), rate: alpha },
          { coefficient: perMg(curve.doseOverVc * c2), rate: beta },
        ],
        input: { kind: 'first-order', ka: curve.ka, tLag: curve.tLag ?? 0 },
      };
    }
    default:
      throw new Error(`${curve.kind} is not linear`);
  }
}

export function withInput(model: DosingModel, input: DosingInput): DosingModel {
  return { phases: model.phases, input };
}

const sumPhases = (model: DosingModel, term: (phase: Phase) => number) =>
  model.phases.reduce((sum, phase) => sum + term(phase), 0);

// ---------------------------------------------------------------- derived Disposition quantities

export function deriveDisposition(model: DosingModel) {
  const auc = sumPhases(model, (p) => p.coefficient / p.rate);
  const aumc = sumPhases(model, (p) => p.coefficient / (p.rate * p.rate));
  const clearance = 1 / auc;
  const mrt = aumc / auc;
  const terminalRate = Math.min(...model.phases.map((p) => p.rate));
  return {
    clearance,
    centralVolume: 1 / sumPhases(model, (p) => p.coefficient),
    steadyStateVolume: clearance * mrt,
    terminalVolume: clearance / terminalRate,
    mrt,
    terminalHalfLife: Math.LN2 / terminalRate,
    effectiveHalfLife: Math.LN2 * mrt,
  };
}

/** When the input has finished acting: end of infusion, lag onset, or the dose itself. */
export function inputEnd(model: DosingModel): number {
  switch (model.input.kind) {
    case 'bolus':
      return 0;
    case 'infusion':
      return model.input.duration;
    case 'first-order':
      return model.input.tLag;
  }
}

// ---------------------------------------------------------------- concentrations (reused bases)

/** Single dose of 1 mg at t = 0. */
export function singleDose(model: DosingModel, t: number): number {
  if (t < 0) return 0;
  const { input } = model;
  return sumPhases(model, ({ coefficient, rate }) => {
    switch (input.kind) {
      case 'bolus':
        return coefficient * Math.exp(-rate * t);
      case 'infusion':
        return coefficient * evaluateInfusionBasis(rate, t, input.duration);
      case 'first-order':
        return coefficient * evaluateBatemanFactor(input.ka, rate, t - input.tLag);
    }
  });
}

/** Steady state of 1 mg every tau, s in [0, tau] after a dose (s = 0 post-dose, s = tau the trough). */
export function steadyState(model: DosingModel, tau: number, s: number): number {
  const { input } = model;
  return sumPhases(model, ({ coefficient, rate }) => {
    switch (input.kind) {
      case 'bolus':
        return coefficient * steadyStateExpBasis(rate, s, tau, false);
      case 'infusion':
        return coefficient * evaluateSteadyStateInfusionBasis(rate, s, input.duration, tau);
      case 'first-order':
        return coefficient * evaluateSteadyStateBatemanFactor(input.ka, rate, s, tau, input.tLag);
    }
  });
}

/** Washout after the last dose of a steady state, t >= 0 after that dose, no further doses. */
export function washout(model: DosingModel, tau: number, t: number): number {
  const m = Math.floor(t / tau);
  const u = t - m * tau;
  let sum = steadyState(model, tau, u);
  for (let j = 0; j < m; j += 1) {
    sum -= singleDose(model, u + j * tau);
  }
  return sum;
}

/** Single-dose AUC from 0 to T per mg: the fraction of steady state reached by time T is AUC(T) * CL. */
export function cumulativeAuc(model: DosingModel, T: number): number {
  if (T <= 0) return 0;
  const { input } = model;
  return sumPhases(model, ({ coefficient, rate }) => {
    const settled = (x: number) => -Math.expm1(-rate * x) / rate; // integral of e^{-rate t} on [0, x]
    switch (input.kind) {
      case 'bolus':
        return coefficient * settled(T);
      case 'infusion': {
        const ti = input.duration;
        const rising = (x: number) => (x - settled(x)) / (rate * ti); // integral of the in-infusion basis
        if (T <= ti) return coefficient * rising(T);
        return (
          coefficient * (rising(ti) + (-Math.expm1(-rate * ti) / (rate * ti)) * settled(T - ti))
        );
      }
      case 'first-order': {
        const s = T - input.tLag;
        if (s <= 0) return 0;
        const ka = input.ka;
        if (Math.abs(ka - rate) < 1e-9 * ka) {
          return coefficient * ka * ((1 - Math.exp(-rate * s) * (1 + rate * s)) / (rate * rate));
        }
        const settledKa = -Math.expm1(-ka * s) / ka;
        return coefficient * (ka / (ka - rate)) * (settled(s) - settledKa);
      }
    }
  });
}

// ---------------------------------------------------------------- root-finding

/** Bisection for the first x >= lo where `increasing(x)` crosses zero, with outward bracket doubling. */
export function bisectIncreasing(
  increasing: (x: number) => number,
  lo: number,
  hiStart: number,
  logScale = false,
): { readonly root: number | null } & SolveStats {
  let hi = hiStart;
  let bracketDoublings = 0;
  while (increasing(hi) < 0) {
    lo = hi;
    hi *= 2;
    bracketDoublings += 1;
    if (bracketDoublings > SOLVER.maxBracketDoublings) {
      return { root: null, bracketDoublings, iterations: 0 };
    }
  }
  let iterations = 0;
  while (iterations < SOLVER.maxBisectionIterations && hi - lo > SOLVER.relativeTolerance * hi) {
    const mid = logScale && lo > 0 ? Math.sqrt(lo * hi) : 0.5 * (lo + hi);
    if (increasing(mid) < 0) lo = mid;
    else hi = mid;
    iterations += 1;
  }
  return { root: 0.5 * (lo + hi), bracketDoublings, iterations };
}

/** Grid scan then golden section for the maximum of f on [lo, hi]. */
export function maximize(
  f: (x: number) => number,
  lo: number,
  hi: number,
): { readonly at: number; readonly value: number } {
  const n = SOLVER.peakGridPoints;
  let best = lo;
  let bestValue = f(lo);
  for (let i = 1; i <= n; i += 1) {
    const x = lo + ((hi - lo) * i) / n;
    const v = f(x);
    if (v > bestValue) {
      best = x;
      bestValue = v;
    }
  }
  let a = Math.max(lo, best - (hi - lo) / n);
  let b = Math.min(hi, best + (hi - lo) / n);
  const phi = 0.5 * (Math.sqrt(5) - 1);
  for (let i = 0; i < SOLVER.goldenIterations; i += 1) {
    const x1 = b - phi * (b - a);
    const x2 = a + phi * (b - a);
    if (f(x1) < f(x2)) a = x1;
    else b = x2;
  }
  const at = 0.5 * (a + b);
  const value = f(at);
  return value >= bestValue ? { at, value } : { at: best, value: bestValue };
}

// ---------------------------------------------------------------- exact dosing quantities

/**
 * When the steady-state peak is read, after the dose start. `peakSamplingTime` is after the end
 * of the infusion for infusions and after the dose otherwise; unset means the true maximum.
 */
export function steadyStatePeakTime(
  model: DosingModel,
  tau: number,
  peakSamplingTime?: number,
): number {
  const { input } = model;
  if (peakSamplingTime !== undefined) {
    return (input.kind === 'infusion' ? input.duration : 0) + peakSamplingTime;
  }
  switch (input.kind) {
    case 'bolus':
      return 0;
    case 'infusion':
      return input.duration;
    case 'first-order':
      return maximize((s) => steadyState(model, tau, s), input.tLag, tau).at;
  }
}

export function steadyStatePeak(
  model: DosingModel,
  tau: number,
  peakSamplingTime?: number,
): number {
  return steadyState(model, tau, steadyStatePeakTime(model, tau, peakSamplingTime));
}

/** Peak of a single 1 mg dose under the same Peak Sampling Time semantics (dose 1 of a regimen). */
export function singleDosePeak(model: DosingModel, tau: number, peakSamplingTime?: number): number {
  if (peakSamplingTime !== undefined || model.input.kind !== 'first-order') {
    return singleDose(model, steadyStatePeakTime(model, tau, peakSamplingTime));
  }
  return maximize((t) => singleDose(model, t), model.input.tLag, tau).value;
}

export function steadyStateTrough(model: DosingModel, tau: number): number {
  return steadyState(model, tau, tau);
}

/** Peak/trough ratio at interval tau: tau_max is where it reaches C_peak / C_trough. */
export function peakTroughRatio(
  model: DosingModel,
  tau: number,
  peakSamplingTime?: number,
): number {
  return steadyStatePeak(model, tau, peakSamplingTime) / steadyStateTrough(model, tau);
}

/** Smallest interval that leaves room for the input and the Peak Sampling Time. */
export function minimumInterval(model: DosingModel, peakSamplingTime?: number): number {
  const fastest = Math.max(...model.phases.map((p) => p.rate));
  const floor = 1e-3 / fastest;
  const peakAt =
    model.input.kind === 'infusion'
      ? model.input.duration + (peakSamplingTime ?? 0)
      : (peakSamplingTime ?? 0);
  return Math.max(floor, peakAt * (1 + 1e-9) + floor);
}

export function solveTauMax(model: DosingModel, ratio: number, peakSamplingTime?: number) {
  const lo = minimumInterval(model, peakSamplingTime);
  const f = (tau: number) => Math.log(peakTroughRatio(model, tau, peakSamplingTime) / ratio);
  if (f(lo) > 0) {
    return { root: null, bracketDoublings: 0, iterations: 0 };
  }
  return bisectIncreasing(f, lo, Math.max(2 * lo, deriveDisposition(model).terminalHalfLife), true);
}

/** Time to Steady State: first T where the trailing-interval average reaches `fraction` of steady state. */
export function solveTimeToSteadyState(model: DosingModel, fraction = 0.9) {
  const totalAuc = sumPhases(model, (p) => p.coefficient / p.rate);
  const f = (T: number) => cumulativeAuc(model, T) / totalAuc - fraction;
  const fastestHalfLife = Math.LN2 / Math.max(...model.phases.map((p) => p.rate));
  return bisectIncreasing(f, 0, Math.max(inputEnd(model), fastestHalfLife));
}

/**
 * Washout hold after a steady-state regimen scaled by `scale` (observed / predicted): time after
 * the skipped dose (t = tau after the last dose) until the level falls to `target`.
 */
export function solveWashoutHold(model: DosingModel, tau: number, scale: number, target: number) {
  const f = (h: number) => target - scale * washout(model, tau, tau + h);
  if (f(0) >= 0) {
    return { root: 0, bracketDoublings: 0, iterations: 0 };
  }
  return bisectIncreasing(f, 0, deriveDisposition(model).terminalHalfLife);
}

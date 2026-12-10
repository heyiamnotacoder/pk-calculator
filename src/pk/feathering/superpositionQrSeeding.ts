import { solveLeastSquaresQr } from '../fitting/linearAlgebra';
import { evaluateInfusionBasis } from '../kinetics/linearBasis';
import {
  evaluateRegimenBatemanFactor,
  evaluateRegimenBolusBasis,
  evaluateRegimenInfusionBasis,
  findRegimenDoseIndexBefore,
  type LinearDosingRegimen,
  type RegimenDose,
} from '../kinetics/dosingRegimen';
import {
  fitLogLinearRegression,
  type QuantifiablePoint,
  type TerminalPhaseResult,
} from '../nca/terminalPhase';
import { type AdministrationRoute } from '../core/types';
import { type ExponentialLineBase } from './feathering';

/**
 * ADR-0006 Stage 1 fallback for Dosing History profiles whose first interval is too sparse to
 * peel: fix the exponential rates on a deterministic grid anchored on the Terminal Phase λz, and
 * for each grid point solve the amplitudes in closed form by weighted QR least squares over the
 * superposed basis functions. The best positive-amplitude fit per model order seeds Stage 2.
 * No randomness: the grids are fixed, so the result is bit-identical across runs.
 */

/** Rate multipliers of the deterministic grids (relative to the anchoring slower rate). */
const ONE_EXP_TERMINAL_FACTORS = [0.6, 0.8, 1, 1.25, 1.6] as const;
const TWO_EXP_TERMINAL_FACTORS = [0.8, 1, 1.25] as const;
const FAST_RATE_RATIOS = [2, 3, 5, 8, 13, 21, 34] as const;
const THREE_EXP_MIDDLE_RATIOS = [2, 4, 8] as const;
const THREE_EXP_FAST_RATIOS = [3, 6, 12] as const;
const EV_TWO_COMP_DIST_RATIOS = [3, 6, 12] as const;
const EV_TWO_COMP_ABSORPTION_RATIOS = [2, 4, 8] as const;
/** A higher model order must cut the weighted SSE at least this much to be reported. */
const ORDER_IMPROVEMENT_RATIO = 0.5;
const DEFAULT_LAMBDA_Z = 0.1;

export interface SuperpositionQrFit {
  readonly rates: readonly number[];
  readonly amplitudes: readonly number[];
  readonly weightedSse: number;
}

export interface SuperpositionQrSeeding {
  readonly lambdaZ: number;
  readonly lambdaZSource: 'terminal-phase' | 'last-interval-regression' | 'default';
  /** The single-exponential (or 1-Comp Extravascular) fit; always attempted. */
  readonly oneExponential: SuperpositionQrFit | null;
  readonly twoExponential: SuperpositionQrFit | null;
  readonly threeExponential: SuperpositionQrFit | null;
  readonly gridSize: number;
}

/** Terminal Phase λz for the grid anchor: the profile's Terminal Phase, else the last interval's decline. */
export function resolveSeedingLambdaZ(
  activePoints: readonly QuantifiablePoint[],
  terminalPhase: TerminalPhaseResult,
  doses: readonly RegimenDose[],
): Pick<SuperpositionQrSeeding, 'lambdaZ' | 'lambdaZSource'> {
  if (
    terminalPhase.status === 'valid' &&
    terminalPhase.slopeBase !== null &&
    terminalPhase.slopeBase < 0
  ) {
    return { lambdaZ: -terminalPhase.slopeBase, lambdaZSource: 'terminal-phase' };
  }
  const lastIndex = findRegimenDoseIndexBefore(doses, activePoints.at(-1)?.timeHours ?? 0);
  const lastInterval = activePoints.filter(
    (pt) => findRegimenDoseIndexBefore(doses, pt.timeHours) === lastIndex,
  );
  const peakIndex = lastInterval.reduce(
    (best, pt, i) => (pt.concentrationBase > lastInterval[best]!.concentrationBase ? i : best),
    0,
  );
  const decline = lastInterval.slice(peakIndex);
  const fit = decline.length >= 2 ? fitLogLinearRegression(decline) : null;
  if (fit && fit.validSlope && fit.slope < 0) {
    return { lambdaZ: -fit.slope, lambdaZSource: 'last-interval-regression' };
  }
  return { lambdaZ: DEFAULT_LAMBDA_Z, lambdaZSource: 'default' };
}

/**
 * Weighted QR projection onto fixed-rate basis columns (one amplitude per column); null unless
 * every amplitude is positive. `rates` labels the fit (fastest first) and may outnumber columns.
 */
function projectAmplitudes(
  activePoints: readonly QuantifiablePoint[],
  sqrtWeights: readonly number[],
  rates: readonly number[],
  columns: readonly ((time: number) => number)[],
): SuperpositionQrFit | null {
  const design = activePoints.map((pt, i) =>
    columns.map((column) => sqrtWeights[i]! * column(pt.timeHours)),
  );
  const rhs = activePoints.map((pt, i) => sqrtWeights[i]! * pt.concentrationBase);
  const solved = solveLeastSquaresQr(design, rhs);
  if (!solved || !solved.solution.every((amplitude) => amplitude > 0)) {
    return null;
  }
  return { rates, amplitudes: solved.solution, weightedSse: solved.residualSumOfSquares };
}

function bestFit(fits: readonly (SuperpositionQrFit | null)[]): SuperpositionQrFit | null {
  let best: SuperpositionQrFit | null = null;
  for (const fit of fits) {
    if (fit && (!best || fit.weightedSse < best.weightedSse)) {
      best = fit;
    }
  }
  return best;
}

function keepIfImproves(
  higher: SuperpositionQrFit | null,
  lower: SuperpositionQrFit | null,
): SuperpositionQrFit | null {
  return higher && (!lower || higher.weightedSse < ORDER_IMPROVEMENT_RATIO * lower.weightedSse)
    ? higher
    : null;
}

function cartesian(...axes: readonly (readonly number[])[]): number[][] {
  return axes.reduce<number[][]>(
    (acc, axis) => acc.flatMap((prefix) => axis.map((value) => [...prefix, value])),
    [[]],
  );
}

/** Rate tuples (fastest first) of the 1-, 2- and 3-exponential grids anchored on λz. */
function exponentialRateGrids(lambdaZ: number, allowThree: boolean) {
  const one = ONE_EXP_TERMINAL_FACTORS.map((f) => [lambdaZ * f]);
  const two = cartesian(TWO_EXP_TERMINAL_FACTORS, FAST_RATE_RATIOS).map(([f, r]) => [
    lambdaZ * f! * r!,
    lambdaZ * f!,
  ]);
  const three = allowThree
    ? cartesian(THREE_EXP_MIDDLE_RATIOS, THREE_EXP_FAST_RATIOS).map(([rMid, rFast]) => [
        lambdaZ * rMid! * rFast!,
        lambdaZ * rMid!,
        lambdaZ,
      ])
    : [];
  return { one, two, three };
}

/**
 * IV Bolus / IV Infusion seeding: amplitudes are bolus-equivalent single-dose intercepts A_i = D/V
 * terms of C(t) = sum_i A_i * sum_{t_j < t} s_j * basis(lambda_i, t - t_j).
 */
export function projectIvSuperposition(args: {
  readonly route: Extract<AdministrationRoute, 'iv-bolus' | 'iv-infusion'>;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
  readonly lambdaZ: number;
  readonly regimen: LinearDosingRegimen;
  readonly tInfBase: number;
  readonly allowThreeExponential: boolean;
}): Pick<SuperpositionQrSeeding, 'oneExponential' | 'twoExponential' | 'threeExponential' | 'gridSize'> {
  const { route, activePoints, sqrtWeights, lambdaZ, regimen, tInfBase } = args;
  const basis = (rate: number, time: number) =>
    route === 'iv-bolus'
      ? evaluateRegimenBolusBasis(rate, time, regimen)
      : evaluateRegimenInfusionBasis(rate, time, tInfBase, regimen);
  const grids = exponentialRateGrids(lambdaZ, args.allowThreeExponential);
  const solve = (rates: readonly number[]) =>
    projectAmplitudes(
      activePoints,
      sqrtWeights,
      rates,
      rates.map((rate) => (time: number) => basis(rate, time)),
    );
  const oneExponential = bestFit(grids.one.map(solve));
  const twoExponential = keepIfImproves(bestFit(grids.two.map(solve)), oneExponential);
  const threeExponential = keepIfImproves(
    bestFit(grids.three.map(solve)),
    twoExponential ?? oneExponential,
  );
  return {
    oneExponential,
    twoExponential,
    threeExponential,
    gridSize: grids.one.length + grids.two.length + grids.three.length,
  };
}

/**
 * Extravascular seeding: 1-Comp amplitude is F*D/V of scale * Bateman(ka, ke); 2-Comp amplitudes
 * are F*D/Vc * c_i of the Bateman(ka, alpha) and Bateman(ka, beta) terms. Rates are returned
 * fastest first ([ka, ke] or [ka, alpha, beta]; ka and ke swap under flip-flop).
 */
export function projectExtravascularSuperposition(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
  readonly lambdaZ: number;
  readonly regimen: LinearDosingRegimen;
  readonly flipFlop: boolean;
  readonly allowTwoCompartment: boolean;
}): Pick<SuperpositionQrSeeding, 'oneExponential' | 'twoExponential' | 'threeExponential' | 'gridSize'> {
  const { activePoints, sqrtWeights, lambdaZ, regimen, flipFlop } = args;
  const oneCompGrid = cartesian(TWO_EXP_TERMINAL_FACTORS, FAST_RATE_RATIOS).map(([f, r]) => {
    const slow = lambdaZ * f!;
    const fast = slow * r!;
    return flipFlop ? { ka: slow, ke: fast } : { ka: fast, ke: slow };
  });
  const oneExponential = bestFit(
    oneCompGrid.map(({ ka, ke }) =>
      projectAmplitudes(activePoints, sqrtWeights, [ka, ke], [
        (time) => evaluateRegimenBatemanFactor(ka, ke, time, regimen),
      ]),
    ),
  );
  const twoCompGrid = args.allowTwoCompartment
    ? cartesian(TWO_EXP_TERMINAL_FACTORS, EV_TWO_COMP_DIST_RATIOS, EV_TWO_COMP_ABSORPTION_RATIOS).map(
        ([f, rDist, rAbs]) => {
          const beta = lambdaZ * f!;
          const alpha = beta * rDist!;
          return { ka: alpha * rAbs!, alpha, beta };
        },
      )
    : [];
  const twoExponential = keepIfImproves(
    bestFit(
      twoCompGrid.map(({ ka, alpha, beta }) =>
        projectAmplitudes(activePoints, sqrtWeights, [ka, alpha, beta], [
          (time) => evaluateRegimenBatemanFactor(ka, alpha, time, regimen),
          (time) => evaluateRegimenBatemanFactor(ka, beta, time, regimen),
        ]),
      ),
    ),
    oneExponential,
  );
  return {
    oneExponential,
    twoExponential,
    threeExponential: null,
    gridSize: oneCompGrid.length + twoCompGrid.length,
  };
}

/**
 * Convert a bolus-equivalent infusion amplitude to the post-infusion intercept Stage 1 Feathering
 * reports (inverse of convertPostInterceptToBolusMacro): C(t >= T_inf) = I * exp(-rate * t).
 */
export function toPostInfusionIntercept(amplitude: number, rate: number, tInfBase: number): number {
  return amplitude * evaluateInfusionBasis(rate, tInfBase, tInfBase) * Math.exp(rate * tInfBase);
}

/** Exponential line from a QR amplitude, in the intercept convention each route's fitter expects. */
export function toSeedLine(
  route: AdministrationRoute,
  amplitude: number,
  rate: number,
  tInfBase: number,
): ExponentialLineBase {
  return {
    rate,
    intercept: route === 'iv-infusion' ? toPostInfusionIntercept(amplitude, rate, tInfBase) : amplitude,
  };
}

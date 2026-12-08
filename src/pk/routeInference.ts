import {
  MIN_MM_IV_OBSERVATIONS,
  MIN_THREE_COMP_IV_OBSERVATIONS,
  MIN_TWO_COMP_OBSERVATIONS,
} from './compartmentalTypes';
import { solveIvInfusionOneCompCore } from './ivInfusionOneComp';
import { solveIvInfusionThreeCompCore } from './ivInfusionThreeComp';
import { buildTwoCompInfusionSeeds, solveIvInfusionTwoCompCore } from './ivInfusionTwoComp';
import { buildThreeCompInfusionSeeds } from './ivThreeCompSeeds';
import { solveIvInfusionMichaelisMentenCore } from './michaelisMentenIvFitters';
import { computeObservationWeight } from './modelDiagnostics';
import { type QuantifiablePoint, type TerminalPhaseResult } from './terminalPhase';
import {
  ADMINISTRATION_ROUTE_LABELS,
  type AdministrationRoute,
  type WeightingScheme,
} from './types';

export type TrajectoryShape = 'monotonically-declining' | 'rising-then-declining';

export interface PeakSummary {
  readonly peakIndex: number;
  readonly tFirstBase: number;
  readonly tMaxBase: number;
  readonly cMaxBase: number;
  readonly trajectoryShape: TrajectoryShape;
}

export function summarizeTrajectoryPeak(activePoints: readonly QuantifiablePoint[]): PeakSummary {
  const first = activePoints[0]!;
  let peakIndex = 0;
  let cMaxBase = first.concentrationBase;
  let tMaxBase = first.timeHours;

  for (let i = 1; i < activePoints.length; i += 1) {
    const pt = activePoints[i]!;
    if (pt.concentrationBase > cMaxBase) {
      cMaxBase = pt.concentrationBase;
      tMaxBase = pt.timeHours;
      peakIndex = i;
    }
  }

  const trajectoryShape: TrajectoryShape =
    tMaxBase > first.timeHours ? 'rising-then-declining' : 'monotonically-declining';

  return {
    peakIndex,
    tFirstBase: first.timeHours,
    tMaxBase,
    cMaxBase,
    trajectoryShape,
  };
}

export function getCandidateRoutesForProfile(
  trajectoryShape: TrajectoryShape,
  manualRoute: AdministrationRoute | null,
): readonly AdministrationRoute[] {
  if (manualRoute !== null) {
    return [manualRoute];
  }
  return trajectoryShape === 'monotonically-declining'
    ? ['iv-bolus']
    : ['iv-infusion', 'extravascular'];
}

export function buildRouteRationale(args: {
  readonly mode: 'auto' | 'manual';
  readonly trajectoryShape: TrajectoryShape;
  readonly resolvedRoute: AdministrationRoute;
  readonly tFirstDisplay: number;
  readonly tMaxDisplay: number;
  readonly timeUnit: string;
}): string {
  const { mode, trajectoryShape, resolvedRoute, tFirstDisplay, tMaxDisplay, timeUnit } = args;
  const routeName = ADMINISTRATION_ROUTE_LABELS[resolvedRoute];

  if (mode === 'manual') {
    return `Manual Administration Route override active (${routeName}); evaluating ${routeName} Structural Models.`;
  }
  if (trajectoryShape === 'monotonically-declining') {
    return `Monotonically declining profile (Tmax = t₁ = ${tFirstDisplay} ${timeUnit}); evaluated IV Bolus candidates.`;
  }
  return `Rising-then-declining profile (Tmax = ${tMaxDisplay} ${timeUnit} > t₁ = ${tFirstDisplay} ${timeUnit}); ${routeName} won AICc competition between IV Infusion and Extravascular candidates.`;
}

const GOLDEN_RATIO = (Math.sqrt(5) - 1) / 2;

function goldenSectionMinimize(
  low: number,
  high: number,
  evaluate: (x: number) => number,
  iterations = 24,
): { readonly x: number; readonly value: number } {
  let a = low;
  let b = high;
  let c = b - GOLDEN_RATIO * (b - a);
  let d = a + GOLDEN_RATIO * (b - a);
  let fc = evaluate(c);
  let fd = evaluate(d);

  for (let i = 0; i < iterations; i += 1) {
    if (fc <= fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - GOLDEN_RATIO * (b - a);
      fc = evaluate(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + GOLDEN_RATIO * (b - a);
      fd = evaluate(d);
    }
  }

  const x = (a + b) / 2;
  const fx = evaluate(x);
  if (fc < fx && fc <= fd) {
    return { x: c, value: fc };
  }
  if (fd < fx && fd < fc) {
    return { x: d, value: fd };
  }
  return { x, value: fx };
}

function getInfusionBracket(
  activePoints: readonly QuantifiablePoint[],
  peakIndex: number,
): readonly [number, number] {
  const n = activePoints.length;
  const tPeak = activePoints[peakIndex]!.timeHours;

  const tLow =
    peakIndex > 0
      ? Math.max(1e-4, activePoints[peakIndex - 1]!.timeHours)
      : tPeak > 0
        ? Math.max(1e-4, tPeak * 0.05)
        : 1e-4;

  const tHigh =
    peakIndex < n - 1
      ? Math.max(tLow + 1e-4, activePoints[peakIndex + 1]!.timeHours)
      : Math.max(tLow + 1e-4, tPeak > 0 ? tPeak * 1.5 : 1);

  return [tLow, tHigh];
}

function computeRelativeRms(sse: number, activePoints: readonly QuantifiablePoint[], sqrtWeights: readonly number[]): number {
  let sumWY2 = 0;
  for (let i = 0; i < activePoints.length; i += 1) {
    const wy = sqrtWeights[i]! * activePoints[i]!.concentrationBase;
    sumWY2 += wy * wy;
  }
  return sumWY2 > 0 ? Math.sqrt(sse / sumWY2) : 0;
}

function refineInfusionCuspCandidate(args: {
  readonly tPeak: number;
  readonly tInf1c: number;
  readonly tLow: number;
  readonly tHigh: number;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly sqrtWeights: readonly number[];
  readonly iterations: number;
  readonly evaluateSse: (tInf: number) => number;
}): { readonly tInf: number; readonly sse: number; readonly exactAtPeak: boolean } {
  const { tPeak, tInf1c, tLow, tHigh, activePoints, sqrtWeights, iterations, evaluateSse } = args;
  const peakSse = evaluateSse(tPeak);
  const peakRelRms = computeRelativeRms(peakSse, activePoints, sqrtWeights);
  if (peakRelRms < 1e-4) {
    return { tInf: tPeak, sse: peakSse, exactAtPeak: true };
  }

  const at1cSse = evaluateSse(tInf1c);
  const refined = goldenSectionMinimize(tLow, tHigh, evaluateSse, iterations);
  let bestT = refined.x;
  let bestSse = refined.value;
  if (peakSse <= bestSse * 1.001) {
    bestT = tPeak;
    bestSse = peakSse;
  } else if (at1cSse <= bestSse * 1.001) {
    bestT = tInf1c;
    bestSse = at1cSse;
  }
  return { tInf: bestT, sse: bestSse, exactAtPeak: false };
}

/**
 * Deterministic Stage-1 estimation of IV Infusion duration T_inf (in hours) from the profile cusp.
 * Tests the observed peak time T_max directly first (exact when peak is sampled), then refines
 * continuously within the unimodal cusp bracket (t_{peak-1}, t_{peak+1}) via deterministic grid +
 * golden-section search across 1-Comp (and 2-Comp when n >= 5 and biexponential residual remains).
 */
export function estimateInfusionDurationBase(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly peak: PeakSummary;
  readonly terminalPhase: TerminalPhaseResult;
  readonly weightingScheme: WeightingScheme;
}): number {
  const { activePoints, peak, terminalPhase, weightingScheme } = args;
  const tPeak = peak.tMaxBase > 0 ? peak.tMaxBase : Math.max(activePoints[1]?.timeHours ?? 1, 0.5) * 0.5;
  if (activePoints.length < 3) {
    return tPeak;
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, weightingScheme)),
  );
  const kInit =
    terminalPhase.status === 'valid' && terminalPhase.slopeBase !== null && terminalPhase.slopeBase < 0
      ? -terminalPhase.slopeBase
      : 0.15;

  const eval1c = (tInf: number) =>
    solveIvInfusionOneCompCore({
      activePoints,
      tInfBase: tInf,
      kInitial: kInit,
      sqrtWeights,
      maxIterations: 80,
    });

  const atPeak1c = eval1c(tPeak);
  const peak1cRelRms = computeRelativeRms(atPeak1c.lm.sse, activePoints, sqrtWeights);
  if (peak1cRelRms < 1e-4) {
    return tPeak;
  }

  const [tLow, tHigh] = getInfusionBracket(activePoints, peak.peakIndex);
  const gridSteps = 12;
  const gridPoints: number[] = [tPeak];
  for (let i = 0; i <= gridSteps; i += 1) {
    const t = tLow + (i / gridSteps) * (tHigh - tLow);
    if (t > 1e-4) {
      gridPoints.push(t);
    }
  }
  gridPoints.sort((a, b) => a - b);

  let best1cIdx = 0;
  let best1cSse = Number.POSITIVE_INFINITY;
  let best1cFit = atPeak1c;
  for (let i = 0; i < gridPoints.length; i += 1) {
    const fit = eval1c(gridPoints[i]!);
    if (fit.lm.sse < best1cSse) {
      best1cSse = fit.lm.sse;
      best1cIdx = i;
      best1cFit = fit;
    }
  }

  const refineLow1c = best1cIdx > 0 ? gridPoints[best1cIdx - 1]! : tLow;
  const refineHigh1c = best1cIdx < gridPoints.length - 1 ? gridPoints[best1cIdx + 1]! : tHigh;
  const refined1c = goldenSectionMinimize(
    refineLow1c,
    refineHigh1c,
    (tInf) => eval1c(tInf).lm.sse,
    24,
  );
  let tInf1c = refined1c.value < best1cSse ? refined1c.x : gridPoints[best1cIdx]!;
  let sse1c = Math.min(refined1c.value, best1cSse);

  if (Math.abs(tInf1c - tPeak) < 1e-4 * tPeak || atPeak1c.lm.sse <= sse1c * 1.0001) {
    tInf1c = tPeak;
    sse1c = atPeak1c.lm.sse;
  }

  const best1cRelRms = computeRelativeRms(sse1c, activePoints, sqrtWeights);
  if (best1cRelRms < 1e-3 || activePoints.length < MIN_MM_IV_OBSERVATIONS) {
    return tInf1c;
  }

  // Track best infusion cusp estimate across 1-Comp Linear, 2-Comp Linear, and 1-Comp MM
  let bestTInf = tInf1c;
  let bestSse = sse1c;

  if (activePoints.length >= MIN_TWO_COMP_OBSERVATIONS) {
    const twoCompCusp = refineInfusionCuspCandidate({
      tPeak,
      tInf1c,
      tLow,
      tHigh,
      activePoints,
      sqrtWeights,
      iterations: 18,
      evaluateSse: (tInf) => {
        const seeds = buildTwoCompInfusionSeeds({
          feathering: null,
          oneCompBase: { A: best1cFit.A, alpha: best1cFit.k, B: null, beta: null },
          tInfBase: tInf,
        });
        return solveIvInfusionTwoCompCore({
          activePoints,
          tInfBase: tInf,
          sqrtWeights,
          seeds,
          maxIterations: 90,
        }).lm.sse;
      },
    });
    if (twoCompCusp.exactAtPeak && twoCompCusp.sse < sse1c * 0.25) {
      return tPeak;
    }
    if (twoCompCusp.sse < bestSse * 0.25) {
      bestTInf = twoCompCusp.tInf;
      bestSse = twoCompCusp.sse;
    }
  }

  // Refine 3-Comp IV Infusion cusp when n >= 7 and 1-Comp/2-Comp leave significant residual
  if (
    activePoints.length >= MIN_THREE_COMP_IV_OBSERVATIONS &&
    computeRelativeRms(bestSse, activePoints, sqrtWeights) >= 1e-3
  ) {
    const threeCompCusp = refineInfusionCuspCandidate({
      tPeak,
      tInf1c,
      tLow,
      tHigh,
      activePoints,
      sqrtWeights,
      iterations: 14,
      evaluateSse: (tInf) => {
        const seeds = buildThreeCompInfusionSeeds({
          activePoints,
          tInfBase: tInf,
          feathering: null,
          oneCompBase: { A: best1cFit.A, alpha: best1cFit.k, B: null, beta: null },
          twoCompBase: null,
        });
        return solveIvInfusionThreeCompCore({
          activePoints,
          tInfBase: tInf,
          sqrtWeights,
          seeds,
          maxIterations: 90,
        }).lm.sse;
      },
    });
    if (threeCompCusp.exactAtPeak && threeCompCusp.sse < bestSse * 0.25) {
      return tPeak;
    }
    if (threeCompCusp.sse < bestSse * 0.25) {
      bestTInf = threeCompCusp.tInf;
      bestSse = threeCompCusp.sse;
    }
  }

  // Unconditionally refine 1-Comp MM IV Infusion cusp when linear 1-comp leaves residuals
  const mmCusp = refineInfusionCuspCandidate({
    tPeak,
    tInf1c,
    tLow,
    tHigh,
    activePoints,
    sqrtWeights,
    iterations: 16,
    evaluateSse: (tInf) =>
      solveIvInfusionMichaelisMentenCore({
        activePoints,
        tInfBase: tInf,
        kTermFallback: kInit,
        sqrtWeights,
        maxIterations: 80,
      }).lm.sse,
  });
  if (mmCusp.exactAtPeak && mmCusp.sse < bestSse * 0.25) {
    return tPeak;
  }
  if (mmCusp.sse < bestSse * 0.25) {
    bestTInf = mmCusp.tInf;
  }

  return bestTInf;
}

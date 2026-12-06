import {
  isCandidateMichaelisMenten,
  isMichaelisMentenModelId,
  type ModelCandidateResult,
} from './compartmentalTypes';
import { computeNormalEquations, invertMatrix } from './linearAlgebra';
import { type ModelIdentificationResult } from './modelIdentification';
import { type PeakSummary } from './routeInference';
import { studentTCritical95 } from './statistics';
import { fitLogLinearRegression, type QuantifiablePoint } from './terminalPhase';
import { type AdministrationRoute, type DerivedDisplayUnits } from './types';

export type SemiLogCurvatureClass = 'linear' | 'concave' | 'convex' | 'insufficient';
export type CurvatureSignalStrength = 'strong' | 'moderate' | 'none';

export interface SemiLogCurvatureDiagnostic {
  readonly classification: SemiLogCurvatureClass;
  readonly strength: CurvatureSignalStrength;
  readonly decayPointCount: number;
  readonly decayStartTimeDisplay: number | null;
  readonly decayEndTimeDisplay: number | null;
  readonly quadraticCoeff: number | null;
  readonly linearSlopeNormalized: number | null;
  readonly curvatureRatio: number | null;
  readonly tStatistic: number | null;
  readonly degreesOfFreedom: number;
  readonly linearR2: number | null;
  readonly quadraticR2: number | null;
  readonly deltaR2: number | null;
  readonly earlySlopeBase: number | null;
  readonly lateSlopeBase: number | null;
  readonly earlySlopeDisplay: number | null;
  readonly lateSlopeDisplay: number | null;
  readonly summary: string;
}

const MIN_CURVATURE_POINTS = 4;
const MODERATE_QUADRATIC_COEFF_THRESHOLD = 0.08;
const MODERATE_DELTA_R2_THRESHOLD = 0.004;
const STRONG_QUADRATIC_COEFF_THRESHOLD = 0.18;
const STRONG_DELTA_R2_THRESHOLD = 0.01;

function buildInsufficientDiagnostic(
  decayPointCount: number,
  reason: string,
): SemiLogCurvatureDiagnostic {
  return {
    classification: 'insufficient',
    strength: 'none',
    decayPointCount,
    decayStartTimeDisplay: null,
    decayEndTimeDisplay: null,
    quadraticCoeff: null,
    linearSlopeNormalized: null,
    curvatureRatio: null,
    tStatistic: null,
    degreesOfFreedom: Math.max(0, decayPointCount - 3),
    linearR2: null,
    quadraticR2: null,
    deltaR2: null,
    earlySlopeBase: null,
    lateSlopeBase: null,
    earlySlopeDisplay: null,
    lateSlopeDisplay: null,
    summary: reason,
  };
}

function selectDecaySegment(
  activePoints: readonly QuantifiablePoint[],
  peak: PeakSummary,
  resolvedRoute: AdministrationRoute,
): readonly QuantifiablePoint[] {
  if (peak.trajectoryShape === 'monotonically-declining' || resolvedRoute === 'iv-infusion') {
    return activePoints.slice(peak.peakIndex);
  }
  // For rising-then-declining Extravascular profiles, skip Tmax when >= 4 strictly post-peak
  // observations exist so smooth linear oral peak rounding is not misclassified as MM convexity.
  const strictlyPostPeak = activePoints.slice(peak.peakIndex + 1);
  if (strictlyPostPeak.length >= MIN_CURVATURE_POINTS) {
    return strictlyPostPeak;
  }
  return activePoints.slice(peak.peakIndex);
}

/**
 * Deterministic unit-invariant semi-log curvature diagnostic on the post-peak decay trajectory.
 * Fits ln(C) = c0 + c1*u + c2*u^2 over normalized time u in [-1, 1] and compares early vs. late
 * semi-log slopes:
 *  - c2 > 0 (early slope steeper than late slope): Concave semi-log decay (2-Compartment signal)
 *  - c2 < 0 (late slope steeper than early slope): Convex semi-log decay (Non-Linear Elimination)
 *  - c2 ~ 0: Linear monoexponential decay (1-Compartment Linear)
 */
export function analyzeSemiLogCurvature(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly peak: PeakSummary;
  readonly resolvedRoute: AdministrationRoute;
  readonly displayUnits: DerivedDisplayUnits;
}): SemiLogCurvatureDiagnostic {
  const { activePoints, peak, resolvedRoute, displayUnits } = args;
  const decayPoints = selectDecaySegment(activePoints, peak, resolvedRoute);
  const n = decayPoints.length;

  if (n < MIN_CURVATURE_POINTS) {
    return buildInsufficientDiagnostic(
      n,
      `Semi-log curvature test requires at least ${MIN_CURVATURE_POINTS} post-peak decay Observations (only ${n} available).`,
    );
  }

  const tStart = decayPoints[0]!.timeHours;
  const tEnd = decayPoints[n - 1]!.timeHours;
  const span = tEnd - tStart;
  if (!(span > 0)) {
    return buildInsufficientDiagnostic(
      n,
      'Post-peak decay Observations do not span a positive time interval for curvature analysis.',
    );
  }

  const uVals = decayPoints.map((pt) => (2 * (pt.timeHours - tStart)) / span - 1);
  const yVals = decayPoints.map((pt) => pt.lnConcBase);

  // Linear baseline fit ln(C) = a0 + a1 * u
  let sumU = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumU += uVals[i]!;
    sumY += yVals[i]!;
  }
  const meanU = sumU / n;
  const meanY = sumY / n;

  let sUU = 0;
  let sUY = 0;
  let sst = 0;
  for (let i = 0; i < n; i += 1) {
    const du = uVals[i]! - meanU;
    const dy = yVals[i]! - meanY;
    sUU += du * du;
    sUY += du * dy;
    sst += dy * dy;
  }
  const a1 = sUU > 0 ? sUY / sUU : 0;
  const a0 = meanY - a1 * meanU;

  let sseLin = 0;
  for (let i = 0; i < n; i += 1) {
    const err = yVals[i]! - (a0 + a1 * uVals[i]!);
    sseLin += err * err;
  }
  const linearR2 = sst > 0 ? Math.max(0, Math.min(1, 1 - sseLin / sst)) : 1;

  // Quadratic OLS fit ln(C) = c0 + c1*u + c2*u^2 via exact normal equations
  const design = uVals.map((u) => [1, u, u * u]);
  const { jtj, gradient: xty } = computeNormalEquations(design, yVals);
  const inverted = invertMatrix(jtj, 1e-12);
  if (!inverted) {
    return buildInsufficientDiagnostic(
      n,
      'Quadratic semi-log curvature matrix is singular for the available decay timestamps.',
    );
  }

  const coeffs = [0, 0, 0];
  for (let r = 0; r < 3; r += 1) {
    let acc = 0;
    for (let c = 0; c < 3; c += 1) {
      acc += inverted.inverse[r]![c]! * xty[c]!;
    }
    coeffs[r] = acc;
  }
  const [c0, c1, c2] = [coeffs[0]!, coeffs[1]!, coeffs[2]!];

  let sseQuad = 0;
  for (let i = 0; i < n; i += 1) {
    const u = uVals[i]!;
    const pred = c0 + c1 * u + c2 * u * u;
    const err = yVals[i]! - pred;
    sseQuad += err * err;
  }
  const quadraticR2 = sst > 0 ? Math.max(0, Math.min(1, 1 - sseQuad / sst)) : 1;
  const deltaR2 = Math.max(0, quadraticR2 - linearR2);
  const df = n - 3;

  const varC2 = (sseQuad / df) * inverted.inverse[2]![2]!;
  const seC2 = Number.isFinite(varC2) ? Math.sqrt(Math.max(0, varC2)) : Number.NaN;
  const tStatistic =
    Number.isFinite(seC2) && seC2 > 1e-12
      ? c2 / seC2
      : Math.abs(c2) > 1e-6
        ? Math.sign(c2) * 1e6
        : 0;
  const tCrit = studentTCritical95(df);

  // Compare early-half vs. late-half log-linear slopes for intuitive clinical proof
  const mid = Math.floor(n / 2);
  const earlySlice = n % 2 === 0 ? decayPoints.slice(0, mid) : decayPoints.slice(0, mid + 1);
  const lateSlice = decayPoints.slice(mid);
  const earlyReg = fitLogLinearRegression(earlySlice);
  const lateReg = fitLogLinearRegression(lateSlice);
  const earlySlopeBase = earlyReg ? earlyReg.slope : null;
  const lateSlopeBase = lateReg ? lateReg.slope : null;
  const earlySlopeDisplay =
    earlySlopeBase !== null ? displayUnits.rateConstant.fromBase(earlySlopeBase) : null;
  const lateSlopeDisplay =
    lateSlopeBase !== null ? displayUnits.rateConstant.fromBase(lateSlopeBase) : null;

  const curvatureRatio = Math.abs(c1) > 1e-9 ? c2 / Math.abs(c1) : null;
  const isSignificant = tCrit !== null && Math.abs(tStatistic) > tCrit;
  const meetsPracticalMagnitude =
    Math.abs(c2) >= MODERATE_QUADRATIC_COEFF_THRESHOLD && deltaR2 >= MODERATE_DELTA_R2_THRESHOLD;

  let classification: SemiLogCurvatureClass = 'linear';
  let strength: CurvatureSignalStrength = 'none';

  if (isSignificant && meetsPracticalMagnitude) {
    if (c2 < 0 && (earlySlopeBase === null || lateSlopeBase === null || lateSlopeBase < earlySlopeBase)) {
      classification = 'convex';
    } else if (
      c2 > 0 &&
      (earlySlopeBase === null || lateSlopeBase === null || earlySlopeBase < lateSlopeBase)
    ) {
      classification = 'concave';
    }
    if (classification !== 'linear') {
      strength =
        Math.abs(c2) >= STRONG_QUADRATIC_COEFF_THRESHOLD && deltaR2 >= STRONG_DELTA_R2_THRESHOLD
          ? 'strong'
          : 'moderate';
    }
  }

  const rateUnit = displayUnits.rateConstant.label;
  const slopeNote =
    earlySlopeDisplay !== null && lateSlopeDisplay !== null
      ? ` (early slope ${earlySlopeDisplay.toPrecision(3)} vs. late slope ${lateSlopeDisplay.toPrecision(3)} ${rateUnit})`
      : '';

  const summary =
    classification === 'convex'
      ? `Convex semi-log decay detected (c₂ = ${c2.toFixed(3)}, ΔR² = +${(deltaR2 * 100).toFixed(2)}%): elimination slope steepens as concentration falls${slopeNote}, characteristic of saturable Non-Linear Elimination (Michaelis–Menten).`
      : classification === 'concave'
        ? `Concave semi-log decay detected (c₂ = +${c2.toFixed(3)}, ΔR² = +${(deltaR2 * 100).toFixed(2)}%): rapid early decline flattens into a slower terminal phase${slopeNote}, characteristic of 2-Compartment distribution kinetics.`
        : `Post-peak semi-log decay is consistent with straight-line monoexponential elimination (c₂ = ${c2.toFixed(3)}, linear R² = ${linearR2.toFixed(4)})${slopeNote}.`;

  return {
    classification,
    strength,
    decayPointCount: n,
    decayStartTimeDisplay: displayUnits.time.fromBase(tStart),
    decayEndTimeDisplay: displayUnits.time.fromBase(tEnd),
    quadraticCoeff: c2,
    linearSlopeNormalized: c1,
    curvatureRatio,
    tStatistic,
    degreesOfFreedom: df,
    linearR2,
    quadraticR2,
    deltaR2,
    earlySlopeBase,
    lateSlopeBase,
    earlySlopeDisplay,
    lateSlopeDisplay,
    summary,
  };
}

export interface NonLinearEliminationAlert {
  readonly active: boolean;
  readonly reason: 'mm-model-won' | 'mm-model-selected' | 'strong-convexity' | null;
  readonly headline: string;
  readonly message: string;
  readonly mmCandidate: ModelCandidateResult | null;
}

/**
 * Pure selector deriving whether the prominent Non-Linear Elimination alert should be surfaced:
 * active whenever a Michaelis–Menten Structural Model wins Model Identification, is selected
 * manually, or strong semi-log convexity is detected in the post-peak decay curve.
 */
export function deriveNonLinearEliminationAlert(
  modeling: ModelIdentificationResult | null,
  activeCandidate: ModelCandidateResult | null,
): NonLinearEliminationAlert {
  if (!modeling) {
    return {
      active: false,
      reason: null,
      headline: '',
      message: '',
      mmCandidate: null,
    };
  }

  const mmWon = isMichaelisMentenModelId(modeling.recommendedModelId);
  const mmSelected = isCandidateMichaelisMenten(activeCandidate);
  const strongConvexity =
    modeling.curvature.classification === 'convex' && modeling.curvature.strength === 'strong';

  if (!mmWon && !mmSelected && !strongConvexity) {
    return {
      active: false,
      reason: null,
      headline: '',
      message: '',
      mmCandidate: null,
    };
  }

  const mmCandidate =
    (mmSelected ? activeCandidate : null) ??
    modeling.candidates.find(
      (c) => c.modelId === modeling.recommendedModelId && isCandidateMichaelisMenten(c),
    ) ??
    modeling.candidates.find((c) => c.status === 'fitted' && isCandidateMichaelisMenten(c)) ??
    null;

  const reason: NonLinearEliminationAlert['reason'] = mmWon
    ? 'mm-model-won'
    : mmSelected
      ? 'mm-model-selected'
      : 'strong-convexity';

  const headline =
    reason === 'mm-model-won'
      ? 'Non-Linear Elimination Identified (Michaelis–Menten Capacity-Limited Kinetics)'
      : reason === 'mm-model-selected'
        ? 'Viewing Non-Linear Elimination Model (Michaelis–Menten Capacity-Limited Kinetics)'
        : 'Strong Semi-Log Convexity Detected (Possible Non-Linear Elimination)';

  const message =
    'Linear clearance (CL) and elimination half-life (t½) are concentration-dependent and not constant because elimination saturates at higher concentrations (CL(C) = Vmax / (Km + C)). Use Vmax and Km for dosing calculations; small dose increases can cause disproportionate rises in plasma concentration.';

  return {
    active: true,
    reason,
    headline,
    message,
    mmCandidate,
  };
}


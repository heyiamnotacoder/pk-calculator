import { updateObservation } from './profile';
import {
  type ConcentrationTimeProfile,
  type DerivedDisplayUnits,
  type NormalizedObservation,
  type TerminalPhaseOverride,
} from './types';

/**
 * Phoenix WinNonlin Best Fit tolerance: if adjusted R^2 of a smaller subset does not exceed
 * a larger subset by more than 0.0001, ties break deterministically in favor of more points.
 */
export const WINNONLIN_ADJ_R2_TOLERANCE = 1e-4;
export const MIN_TERMINAL_PHASE_POINTS = 3;

export type TerminalPhaseWarningCode =
  | 'INSUFFICIENT_TERMINAL_POINTS'
  | 'NON_DECLINING_TERMINAL_SLOPE';

export interface TerminalPhaseWarning {
  readonly code: TerminalPhaseWarningCode;
  readonly severity: 'warning' | 'error';
  readonly message: string;
}

export interface TerminalPhaseCandidate {
  readonly pointCount: number;
  readonly observationIds: readonly string[];
  readonly slopeBase: number;
  readonly interceptBase: number;
  readonly lambdaZBase: number | null;
  readonly rSquared: number | null;
  readonly adjustedRSquared: number | null;
  readonly valid: boolean;
  readonly selected: boolean;
}

export interface TerminalRegressionDisplay {
  /** Natural-log intercept in display concentration units: ln(C_display) = interceptLn - lambdaZ * t_display */
  readonly interceptLn: number;
  /** Terminal elimination rate constant in display time^-1 units */
  readonly lambdaZ: number;
  readonly tStart: number;
  readonly tEnd: number;
}

export interface TerminalPhaseResult {
  readonly mode: 'auto' | 'manual';
  readonly status: 'valid' | 'insufficient-points' | 'non-declining';
  readonly autoSelectedIds: readonly string[];
  readonly selectedIds: readonly string[];
  readonly candidates: readonly TerminalPhaseCandidate[];
  readonly pointCount: number;
  readonly slopeBase: number | null;
  readonly interceptBase: number | null;
  readonly rSquared: number | null;
  readonly adjustedRSquared: number | null;
  readonly timeRangeBase: readonly [number, number] | null;
  readonly timeRangeDisplay: readonly [number, number] | null;
  readonly regressionDisplay: TerminalRegressionDisplay | null;
}

export interface QuantifiablePoint {
  readonly id: string;
  readonly timeHours: number;
  readonly concentrationBase: number;
  readonly lnConcBase: number;
  readonly terminalOverride: NormalizedObservation['flags']['terminalOverride'];
}

interface LogLinearFit {
  readonly slope: number;
  readonly intercept: number;
  readonly rSquared: number;
  readonly adjustedRSquared: number | null;
  readonly validSlope: boolean;
}

export function fitLogLinearRegression(points: readonly QuantifiablePoint[]): LogLinearFit | null {
  const n = points.length;
  if (n < 2) {
    return null;
  }

  let sumX = 0;
  let sumY = 0;
  for (const pt of points) {
    sumX += pt.timeHours;
    sumY += pt.lnConcBase;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const pt of points) {
    const dx = pt.timeHours - meanX;
    const dy = pt.lnConcBase - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  if (sxx <= 0) {
    return null;
  }

  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const validSlope = Number.isFinite(slope) && slope < 0;

  let sse = 0;
  for (const pt of points) {
    const residual = pt.lnConcBase - (intercept + slope * pt.timeHours);
    sse += residual * residual;
  }

  const rawR2 = syy > 0 ? 1 - sse / syy : 1;
  const rSquared = Math.max(0, Math.min(1, rawR2));
  const adjustedRSquared = n > 2 ? 1 - ((1 - rSquared) * (n - 1)) / (n - 2) : null;

  return { slope, intercept, rSquared, adjustedRSquared, validSlope };
}

function buildRegressionDisplay(
  fit: LogLinearFit,
  selectedPoints: readonly QuantifiablePoint[],
  displayUnits: DerivedDisplayUnits,
): TerminalRegressionDisplay | null {
  if (!fit.validSlope || selectedPoints.length === 0) {
    return null;
  }
  const lambdaZBase = -fit.slope;
  const lambdaZDisplay = displayUnits.rateConstant.fromBase(lambdaZBase);
  const concScale = displayUnits.concentration.fromBase(1);
  const interceptLnDisplay = fit.intercept + Math.log(concScale);
  const tStart = displayUnits.time.fromBase(selectedPoints[0]!.timeHours);
  const tEnd = displayUnits.time.fromBase(selectedPoints[selectedPoints.length - 1]!.timeHours);

  return {
    interceptLn: interceptLnDisplay,
    lambdaZ: lambdaZDisplay,
    tStart,
    tEnd,
  };
}

function buildTimeRanges(
  points: readonly QuantifiablePoint[],
  displayUnits: DerivedDisplayUnits,
): {
  readonly timeRangeBase: readonly [number, number] | null;
  readonly timeRangeDisplay: readonly [number, number] | null;
} {
  if (points.length === 0) {
    return { timeRangeBase: null, timeRangeDisplay: null };
  }
  const tStartBase = points[0]!.timeHours;
  const tEndBase = points[points.length - 1]!.timeHours;
  return {
    timeRangeBase: [tStartBase, tEndBase],
    timeRangeDisplay: [
      displayUnits.time.fromBase(tStartBase),
      displayUnits.time.fromBase(tEndBase),
    ],
  };
}

export function selectTerminalPhase(
  activePoints: readonly QuantifiablePoint[],
  tMaxBase: number,
  displayUnits: DerivedDisplayUnits,
): { readonly terminalPhase: TerminalPhaseResult; readonly warnings: readonly TerminalPhaseWarning[] } {
  const warnings: TerminalPhaseWarning[] = [];
  const postCmaxPoints = activePoints.filter((pt) => pt.timeHours > tMaxBase);

  const rawCandidates: Array<{
    readonly pointCount: number;
    readonly points: readonly QuantifiablePoint[];
    readonly fit: LogLinearFit;
  }> = [];

  for (let k = MIN_TERMINAL_PHASE_POINTS; k <= postCmaxPoints.length; k += 1) {
    const slice = postCmaxPoints.slice(postCmaxPoints.length - k);
    const fit = fitLogLinearRegression(slice);
    if (fit) {
      rawCandidates.push({ pointCount: k, points: slice, fit });
    }
  }

  const validAutoCandidates = rawCandidates.filter(
    (candidate) => candidate.fit.validSlope && candidate.fit.adjustedRSquared !== null,
  );

  let bestAutoCandidate: (typeof rawCandidates)[number] | null = null;
  if (validAutoCandidates.length > 0) {
    let maxAdjR2 = -Infinity;
    for (const candidate of validAutoCandidates) {
      const adjR2 = candidate.fit.adjustedRSquared as number;
      if (adjR2 > maxAdjR2) {
        maxAdjR2 = adjR2;
      }
    }

    // WinNonlin Best Fit tie-breaking: among candidates within 1e-4 of max adjusted R^2, prefer more points
    for (const candidate of validAutoCandidates) {
      const adjR2 = candidate.fit.adjustedRSquared as number;
      if (adjR2 >= maxAdjR2 - WINNONLIN_ADJ_R2_TOLERANCE) {
        if (!bestAutoCandidate || candidate.pointCount > bestAutoCandidate.pointCount) {
          bestAutoCandidate = candidate;
        }
      }
    }
  }

  const autoSelectedIds = bestAutoCandidate ? bestAutoCandidate.points.map((pt) => pt.id) : [];
  const hasManualOverride = activePoints.some((pt) => pt.terminalOverride !== null);

  const candidates: TerminalPhaseCandidate[] = rawCandidates.map((candidate) => ({
    pointCount: candidate.pointCount,
    observationIds: candidate.points.map((pt) => pt.id),
    slopeBase: candidate.fit.slope,
    interceptBase: candidate.fit.intercept,
    lambdaZBase: candidate.fit.validSlope ? -candidate.fit.slope : null,
    rSquared: candidate.fit.rSquared,
    adjustedRSquared: candidate.fit.adjustedRSquared,
    valid: candidate.fit.validSlope && candidate.fit.adjustedRSquared !== null,
    selected: !hasManualOverride && bestAutoCandidate === candidate,
  }));

  if (!hasManualOverride) {
    if (postCmaxPoints.length < MIN_TERMINAL_PHASE_POINTS) {
      warnings.push({
        code: 'INSUFFICIENT_TERMINAL_POINTS',
        severity: 'warning',
        message: `Fewer than ${MIN_TERMINAL_PHASE_POINTS} post-Cmax positive Observations available (${postCmaxPoints.length} found); Terminal Phase λz and extrapolated NCA metrics cannot be estimated automatically.`,
      });
      return {
        terminalPhase: {
          mode: 'auto',
          status: 'insufficient-points',
          autoSelectedIds: [],
          selectedIds: [],
          candidates,
          pointCount: 0,
          slopeBase: null,
          interceptBase: null,
          rSquared: null,
          adjustedRSquared: null,
          timeRangeBase: null,
          timeRangeDisplay: null,
          regressionDisplay: null,
        },
        warnings,
      };
    }

    if (!bestAutoCandidate) {
      warnings.push({
        code: 'NON_DECLINING_TERMINAL_SLOPE',
        severity: 'warning',
        message:
          'Post-Cmax Observations do not show a declining log-linear slope (λz ≤ 0); Terminal Phase cannot be estimated automatically.',
      });
      return {
        terminalPhase: {
          mode: 'auto',
          status: 'non-declining',
          autoSelectedIds: [],
          selectedIds: [],
          candidates,
          pointCount: 0,
          slopeBase: null,
          interceptBase: null,
          rSquared: null,
          adjustedRSquared: null,
          timeRangeBase: null,
          timeRangeDisplay: null,
          regressionDisplay: null,
        },
        warnings,
      };
    }

    const ranges = buildTimeRanges(bestAutoCandidate.points, displayUnits);
    return {
      terminalPhase: {
        mode: 'auto',
        status: 'valid',
        autoSelectedIds,
        selectedIds: autoSelectedIds,
        candidates,
        pointCount: bestAutoCandidate.points.length,
        slopeBase: bestAutoCandidate.fit.slope,
        interceptBase: bestAutoCandidate.fit.intercept,
        rSquared: bestAutoCandidate.fit.rSquared,
        adjustedRSquared: bestAutoCandidate.fit.adjustedRSquared,
        ...ranges,
        regressionDisplay: buildRegressionDisplay(
          bestAutoCandidate.fit,
          bestAutoCandidate.points,
          displayUnits,
        ),
      },
      warnings,
    };
  }

  // Manual Terminal Phase override mode
  const autoSet = new Set(autoSelectedIds);
  const manualPoints = activePoints.filter(
    (pt) =>
      pt.terminalOverride === 'include' ||
      (pt.terminalOverride === null && autoSet.has(pt.id)),
  );
  const manualIds = manualPoints.map((pt) => pt.id);
  const ranges = buildTimeRanges(manualPoints, displayUnits);

  if (manualPoints.length < MIN_TERMINAL_PHASE_POINTS) {
    warnings.push({
      code: 'INSUFFICIENT_TERMINAL_POINTS',
      severity: 'warning',
      message: `Select at least ${MIN_TERMINAL_PHASE_POINTS} positive Observations for Terminal Phase regression (${manualPoints.length} currently selected).`,
    });
    return {
      terminalPhase: {
        mode: 'manual',
        status: 'insufficient-points',
        autoSelectedIds,
        selectedIds: manualIds,
        candidates,
        pointCount: manualPoints.length,
        slopeBase: null,
        interceptBase: null,
        rSquared: null,
        adjustedRSquared: null,
        ...ranges,
        regressionDisplay: null,
      },
      warnings,
    };
  }

  const manualFit = fitLogLinearRegression(manualPoints);
  if (!manualFit || !manualFit.validSlope) {
    warnings.push({
      code: 'NON_DECLINING_TERMINAL_SLOPE',
      severity: 'warning',
      message:
        'Manually selected Terminal Phase Observations do not yield a declining log-linear slope (λz ≤ 0).',
    });
    return {
      terminalPhase: {
        mode: 'manual',
        status: 'non-declining',
        autoSelectedIds,
        selectedIds: manualIds,
        candidates,
        pointCount: manualPoints.length,
        slopeBase: manualFit?.slope ?? null,
        interceptBase: manualFit?.intercept ?? null,
        rSquared: manualFit?.rSquared ?? null,
        adjustedRSquared: manualFit?.adjustedRSquared ?? null,
        ...ranges,
        regressionDisplay: null,
      },
      warnings,
    };
  }

  return {
    terminalPhase: {
      mode: 'manual',
      status: 'valid',
      autoSelectedIds,
      selectedIds: manualIds,
      candidates,
      pointCount: manualPoints.length,
      slopeBase: manualFit.slope,
      interceptBase: manualFit.intercept,
      rSquared: manualFit.rSquared,
      adjustedRSquared: manualFit.adjustedRSquared,
      ...ranges,
      regressionDisplay: buildRegressionDisplay(manualFit, manualPoints, displayUnits),
    },
    warnings,
  };
}

export function computeNextTerminalOverride(
  observationId: string,
  currentSelectedIds: readonly string[],
  autoSelectedIds: readonly string[],
): TerminalPhaseOverride {
  const isCurrentlySelected = currentSelectedIds.includes(observationId);
  const isAutoSelected = autoSelectedIds.includes(observationId);
  if (isCurrentlySelected) {
    return isAutoSelected ? 'exclude' : null;
  }
  return isAutoSelected ? null : 'include';
}

export function toggleObservationExclusion(
  profile: ConcentrationTimeProfile,
  observationId: string,
): ConcentrationTimeProfile {
  const target = profile.observations.find((obs) => obs.id === observationId);
  if (!target) {
    return profile;
  }
  return updateObservation(profile, observationId, {
    excluded: !target.flags.excluded,
  });
}

export function toggleObservationTerminalPhase(
  profile: ConcentrationTimeProfile,
  observationId: string,
  currentSelectedIds: readonly string[],
  autoSelectedIds: readonly string[],
): ConcentrationTimeProfile {
  const target = profile.observations.find((obs) => obs.id === observationId);
  if (!target || !target.flags.active || target.flags.blq || target.flags.excluded) {
    return profile;
  }
  return updateObservation(profile, observationId, {
    terminalOverride: computeNextTerminalOverride(
      observationId,
      currentSelectedIds,
      autoSelectedIds,
    ),
  });
}

export function resetTerminalPhaseOverrides(
  profile: ConcentrationTimeProfile,
): ConcentrationTimeProfile {
  const hasAnyOverride = profile.observations.some((obs) => obs.flags.terminalOverride !== null);
  if (!hasAnyOverride) {
    return profile;
  }
  return {
    ...profile,
    observations: profile.observations.map((obs) =>
      obs.flags.terminalOverride === null
        ? obs
        : {
            ...obs,
            flags: {
              ...obs.flags,
              terminalOverride: null,
            },
          },
    ),
  };
}

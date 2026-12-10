import { type ScaleLinear, type ScaleLogarithmic } from 'd3-scale';
import { line } from 'd3-shape';
import {
  evaluateCandidateCurveDisplay,
  getCandidateDosingHistoryDisplay,
  getCandidateInfusionDurationDisplay,
  getCandidateLagTimeDisplay,
  getCandidatePeakHintDisplay,
  postDoseInstant,
  getCandidateSteadyStateIntervalDisplay,
  hasPeeledFeathering,
  type FeatheringLineDisplay,
  type FeatheringResult,
  type ModelCandidateResult,
} from '../../pk';
import { type PlotScaleMode } from './plotScales';

export interface PlotModelOverlay {
  readonly activeCandidate: ModelCandidateResult | null;
  readonly feathering?: FeatheringResult | null;
  readonly showFeathering?: boolean;
}

export interface PlottedPeeledPoint {
  readonly observationId: string;
  readonly phase?: 'distribution' | 'intermediate' | 'absorption';
  readonly timeDisplay: number;
  readonly residualDisplay: number;
  readonly cx: number;
  readonly cy: number;
}

export interface PlotModelOverlayGeometry {
  readonly fittedCurvePath: string | null;
  readonly featheringTerminalPath: string | null;
  readonly featheringIntermediatePath: string | null;
  readonly featheringDistributionPath: string | null;
  readonly featheringAbsorptionPath: string | null;
  readonly featheringPeeledPoints: readonly PlottedPeeledPoint[];
}

const buildCoordPath = line<{ readonly x: number; readonly y: number }>()
  .x((pt) => pt.x)
  .y((pt) => pt.y);

function buildExponentialSemiLogPath(
  expLine: FeatheringLineDisplay | null,
  xScale: ScaleLinear<number, number>,
  yScale: ScaleLinear<number, number> | ScaleLogarithmic<number, number>,
): string | null {
  if (!expLine) {
    return null;
  }
  const { interceptDisplay, rateDisplay, tStartDisplay, tEndDisplay } = expLine;
  if (
    !Number.isFinite(interceptDisplay) ||
    interceptDisplay <= 0 ||
    !Number.isFinite(rateDisplay) ||
    rateDisplay <= 0 ||
    !Number.isFinite(tStartDisplay) ||
    !Number.isFinite(tEndDisplay) ||
    tEndDisplay <= tStartDisplay
  ) {
    return null;
  }

  const cStart = interceptDisplay * Math.exp(-rateDisplay * tStartDisplay);
  const cEnd = interceptDisplay * Math.exp(-rateDisplay * tEndDisplay);
  if (cStart <= 0 || cEnd <= 0 || !Number.isFinite(cStart) || !Number.isFinite(cEnd)) {
    return null;
  }

  const coords = [
    { x: xScale(tStartDisplay), y: yScale(cStart) },
    { x: xScale(tEndDisplay), y: yScale(cEnd) },
  ];
  if (coords.some((pt) => !Number.isFinite(pt.x) || !Number.isFinite(pt.y))) {
    return null;
  }

  return buildCoordPath(coords) ?? null;
}

export function getFittedLinearUpperHint(
  modelOverlay: PlotModelOverlay | null | undefined,
  observedMax: number,
): number {
  const candidate = modelOverlay?.activeCandidate;
  if (!candidate || candidate.status !== 'fitted') {
    return observedMax;
  }
  const peak = getCandidatePeakHintDisplay(candidate);
  if (peak !== null && Number.isFinite(peak) && peak > observedMax && peak <= observedMax * 2.5) {
    return peak;
  }
  return observedMax;
}

export function getOverlaySemiLogBounds(
  modelOverlay: PlotModelOverlay | null | undefined,
  observedMin: number,
  observedMax: number,
): { readonly minConc: number; readonly maxConc: number } {
  let minConc = observedMin;
  let maxConc = observedMax;

  if (!modelOverlay) {
    return { minConc, maxConc };
  }

  const candidate = modelOverlay.activeCandidate;
  if (candidate && candidate.status === 'fitted') {
    const peak = getCandidatePeakHintDisplay(candidate);
    if (peak !== null && Number.isFinite(peak) && peak > maxConc && peak <= observedMax * 2.5) {
      maxConc = peak;
    }
  }

  const feathering = modelOverlay.feathering;
  if (modelOverlay.showFeathering && hasPeeledFeathering(feathering) && feathering) {
    const floor = observedMin * 0.05;
    for (const pt of feathering.peeledPoints) {
      if (pt.residualDisplay > 0 && Number.isFinite(pt.residualDisplay)) {
        if (pt.residualDisplay < minConc && pt.residualDisplay >= floor) {
          minConc = pt.residualDisplay;
        }
        if (pt.residualDisplay > maxConc && pt.residualDisplay <= observedMax * 2.5) {
          maxConc = pt.residualDisplay;
        }
      }
    }
  }

  return { minConc, maxConc };
}

const HISTORY_INTERVAL_SAMPLES = 24;

/**
 * Dosing History breakpoints of the superposed curve: each dose timestamp (pre-dose trough) and the
 * instant after (bolus jump), its infusion end, its absorption onset, and a dense grid packed toward
 * the dose so every interval's rise is drawn.
 */
function buildDosingHistorySampleTimes(maxTime: number, candidate: ModelCandidateResult): number[] {
  const doses = getCandidateDosingHistoryDisplay(candidate);
  const modelTInf = getCandidateInfusionDurationDisplay(candidate);
  const tLag = getCandidateLagTimeDisplay(candidate) ?? 0;
  const times: number[] = [];
  doses.forEach((dose, i) => {
    const end = Math.min(doses[i + 1]?.time ?? maxTime, maxTime);
    if (dose.time >= maxTime) return;
    times.push(dose.time, postDoseInstant(dose.time));
    const tInf = dose.infusionDuration ?? modelTInf;
    if (tInf !== null && dose.time + tInf < end) times.push(dose.time + tInf);
    if (tLag > 0 && dose.time + tLag < end) times.push(dose.time + tLag);
    const onset = dose.time + tLag;
    for (let k = 1; k <= HISTORY_INTERVAL_SAMPLES; k += 1) {
      times.push(onset + (end - onset) * (k / HISTORY_INTERVAL_SAMPLES) ** 2);
    }
  });
  return times;
}

/** Display times at which the fitted curve is sampled for drawing. */
export function buildSampleTimes(
  maxTime: number,
  candidate: ModelCandidateResult,
): readonly number[] {
  const sampleCount = 96;
  const times: number[] = [];
  for (let i = 0; i < sampleCount; i += 1) {
    times.push((i / (sampleCount - 1)) * maxTime);
  }
  const historyTimes = buildDosingHistorySampleTimes(maxTime, candidate);
  if (historyTimes.length > 0) {
    return [...times, ...historyTimes].sort((a, b) => a - b);
  }
  let needsSort = false;
  // For steady-state IV Bolus, sample immediately after t = 0 so the fitted curve renders the exact
  // vertical bolus step from pre-dose trough C_ss(0^-) to post-bolus peak C_ss(0^+) on [0, tau].
  const ssTau = getCandidateSteadyStateIntervalDisplay(candidate);
  if (ssTau !== null && candidate.route === 'iv-bolus' && maxTime > 0) {
    times.push(Math.min(1e-6 * maxTime, 1e-6));
    needsSort = true;
  }
  // Ensure the sharp IV infusion cusp at t = T_inf is sampled explicitly
  const tInf = getCandidateInfusionDurationDisplay(candidate);
  if (tInf !== null && Number.isFinite(tInf) && tInf > 0 && tInf < maxTime) {
    times.push(tInf);
    needsSort = true;
  }
  // Ensure the flat zero-concentration plateau through t = t_lag and sharp onset immediately after are sampled explicitly
  const tLag = getCandidateLagTimeDisplay(candidate);
  if (tLag !== null && Number.isFinite(tLag) && tLag > 0 && tLag < maxTime) {
    times.push(tLag);
    const remaining = maxTime - tLag;
    for (const frac of [0.002, 0.008, 0.02]) {
      const tPost = tLag + remaining * frac;
      if (tPost < maxTime) {
        times.push(tPost);
      }
    }
    needsSort = true;
  }
  if (needsSort) {
    times.sort((a, b) => a - b);
  }
  return times;
}

export function computePlotModelOverlayGeometry(args: {
  readonly modelOverlay?: PlotModelOverlay | null;
  readonly scale: PlotScaleMode;
  readonly maxTime: number;
  readonly xScale: ScaleLinear<number, number>;
  readonly yScale: ScaleLinear<number, number> | ScaleLogarithmic<number, number>;
}): PlotModelOverlayGeometry {
  const { modelOverlay, scale, maxTime, xScale, yScale } = args;
  if (!modelOverlay) {
    return {
      fittedCurvePath: null,
      featheringTerminalPath: null,
      featheringIntermediatePath: null,
      featheringDistributionPath: null,
      featheringAbsorptionPath: null,
      featheringPeeledPoints: [],
    };
  }

  let fittedCurvePath: string | null = null;
  const candidate = modelOverlay.activeCandidate;
  if (candidate && candidate.status === 'fitted' && maxTime > 0) {
    const sampleTimes = buildSampleTimes(maxTime, candidate);
    const predictedValues = evaluateCandidateCurveDisplay(candidate, sampleTimes);
    const coords: Array<{ readonly x: number; readonly y: number }> = [];
    for (let i = 0; i < sampleTimes.length; i += 1) {
      const t = sampleTimes[i]!;
      const predicted = predictedValues[i] ?? null;
      if (predicted === null || (scale === 'semi-log' ? predicted <= 0 : predicted < 0)) {
        continue;
      }
      const px = xScale(t);
      const py = yScale(predicted);
      if (Number.isFinite(px) && Number.isFinite(py)) {
        coords.push({ x: px, y: py });
      }
    }
    if (coords.length >= 2) {
      fittedCurvePath = buildCoordPath(coords) ?? null;
    }
  }

  let featheringTerminalPath: string | null = null;
  let featheringIntermediatePath: string | null = null;
  let featheringDistributionPath: string | null = null;
  let featheringAbsorptionPath: string | null = null;
  const featheringPeeledPoints: PlottedPeeledPoint[] = [];

  if (scale === 'semi-log' && modelOverlay.showFeathering && modelOverlay.feathering) {
    featheringTerminalPath = buildExponentialSemiLogPath(
      modelOverlay.feathering.terminalLineDisplay,
      xScale,
      yScale,
    );
    featheringIntermediatePath = buildExponentialSemiLogPath(
      modelOverlay.feathering.intermediateLineDisplay,
      xScale,
      yScale,
    );
    featheringDistributionPath = buildExponentialSemiLogPath(
      modelOverlay.feathering.distributionLineDisplay,
      xScale,
      yScale,
    );
    featheringAbsorptionPath = buildExponentialSemiLogPath(
      modelOverlay.feathering.absorptionLineDisplay,
      xScale,
      yScale,
    );

    if (hasPeeledFeathering(modelOverlay.feathering)) {
      for (const pt of modelOverlay.feathering.peeledPoints) {
        if (pt.residualDisplay <= 0 || !Number.isFinite(pt.residualDisplay)) {
          continue;
        }
        const cx = xScale(pt.timeDisplay);
        const cy = yScale(pt.residualDisplay);
        if (Number.isFinite(cx) && Number.isFinite(cy)) {
          featheringPeeledPoints.push({
            observationId: pt.observationId,
            phase: pt.phase,
            timeDisplay: pt.timeDisplay,
            residualDisplay: pt.residualDisplay,
            cx,
            cy,
          });
        }
      }
    }
  }

  return {
    fittedCurvePath,
    featheringTerminalPath,
    featheringIntermediatePath,
    featheringDistributionPath,
    featheringAbsorptionPath,
    featheringPeeledPoints,
  };
}

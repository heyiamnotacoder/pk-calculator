import { type ScaleLinear, type ScaleLogarithmic } from 'd3-scale';
import { line } from 'd3-shape';
import {
  evaluateCandidateDisplay,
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
  readonly timeDisplay: number;
  readonly residualDisplay: number;
  readonly cx: number;
  readonly cy: number;
}

export interface PlotModelOverlayGeometry {
  readonly fittedCurvePath: string | null;
  readonly featheringTerminalPath: string | null;
  readonly featheringDistributionPath: string | null;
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
  const c0 = evaluateCandidateDisplay(candidate, 0);
  if (c0 !== null && Number.isFinite(c0) && c0 > observedMax && c0 <= observedMax * 2.5) {
    return c0;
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
    const c0 = evaluateCandidateDisplay(candidate, 0);
    if (c0 !== null && Number.isFinite(c0) && c0 > maxConc && c0 <= observedMax * 2.5) {
      maxConc = c0;
    }
  }

  if (modelOverlay.showFeathering && modelOverlay.feathering?.status === 'valid-2comp') {
    const floor = observedMin * 0.05;
    for (const pt of modelOverlay.feathering.peeledPoints) {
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
      featheringDistributionPath: null,
      featheringPeeledPoints: [],
    };
  }

  let fittedCurvePath: string | null = null;
  const candidate = modelOverlay.activeCandidate;
  if (candidate && candidate.status === 'fitted' && maxTime > 0) {
    const sampleCount = 96;
    const coords: Array<{ readonly x: number; readonly y: number }> = [];
    for (let i = 0; i < sampleCount; i += 1) {
      const t = (i / (sampleCount - 1)) * maxTime;
      const predicted = evaluateCandidateDisplay(candidate, t);
      if (predicted === null || predicted <= 0) {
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
  let featheringDistributionPath: string | null = null;
  const featheringPeeledPoints: PlottedPeeledPoint[] = [];

  if (scale === 'semi-log' && modelOverlay.showFeathering && modelOverlay.feathering) {
    featheringTerminalPath = buildExponentialSemiLogPath(
      modelOverlay.feathering.terminalLineDisplay,
      xScale,
      yScale,
    );
    featheringDistributionPath = buildExponentialSemiLogPath(
      modelOverlay.feathering.distributionLineDisplay,
      xScale,
      yScale,
    );

    if (modelOverlay.feathering.status === 'valid-2comp') {
      for (const pt of modelOverlay.feathering.peeledPoints) {
        if (pt.residualDisplay <= 0 || !Number.isFinite(pt.residualDisplay)) {
          continue;
        }
        const cx = xScale(pt.timeDisplay);
        const cy = yScale(pt.residualDisplay);
        if (Number.isFinite(cx) && Number.isFinite(cy)) {
          featheringPeeledPoints.push({
            observationId: pt.observationId,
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
    featheringDistributionPath,
    featheringPeeledPoints,
  };
}

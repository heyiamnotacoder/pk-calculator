import { type ScaleLinear, type ScaleLogarithmic } from 'd3-scale';
import { line } from 'd3-shape';
import { formatDisplayNumber, type TerminalPhaseResult } from '../../pk';

export interface TerminalLabelAnchor {
  readonly x: number;
  readonly y: number;
  readonly textAnchor: 'start' | 'end';
}

export function formatTerminalWindow(
  terminalPhase: TerminalPhaseResult | null | undefined,
  timeUnit: string,
): string | null {
  if (
    !terminalPhase ||
    terminalPhase.status !== 'valid' ||
    terminalPhase.timeRangeDisplay === null ||
    terminalPhase.pointCount <= 0
  ) {
    return null;
  }
  const [tStart, tEnd] = terminalPhase.timeRangeDisplay;
  if (!Number.isFinite(tStart) || !Number.isFinite(tEnd)) {
    return null;
  }
  const ptLabel = terminalPhase.pointCount === 1 ? 'pt' : 'pts';
  return `${terminalPhase.pointCount} ${ptLabel}, ${formatDisplayNumber(tStart)}–${formatDisplayNumber(tEnd)} ${timeUnit}, ${terminalPhase.mode}`;
}

export function computeTerminalLineGeometry(args: {
  readonly terminalPhase: TerminalPhaseResult | null | undefined;
  readonly scale: 'linear' | 'semi-log';
  readonly xScale: ScaleLinear<number, number>;
  readonly yScale: ScaleLinear<number, number> | ScaleLogarithmic<number, number>;
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly hasBlqPoints: boolean;
}): {
  readonly terminalLinePath: string | null;
  readonly terminalLabelAnchor: TerminalLabelAnchor | null;
} {
  const { terminalPhase, scale, xScale, yScale, innerWidth, innerHeight, hasBlqPoints } = args;
  if (terminalPhase?.status !== 'valid' || terminalPhase.regressionDisplay === null) {
    return { terminalLinePath: null, terminalLabelAnchor: null };
  }

  const { interceptLn, lambdaZ, tStart, tEnd } = terminalPhase.regressionDisplay;
  if (!Number.isFinite(tStart) || !Number.isFinite(tEnd) || tEnd <= tStart) {
    return { terminalLinePath: null, terminalLabelAnchor: null };
  }

  const sampleCount = scale === 'semi-log' ? 2 : 36;
  const coords: Array<{ readonly x: number; readonly y: number }> = [];
  for (let i = 0; i < sampleCount; i += 1) {
    const frac = i / (sampleCount - 1);
    const t = tStart + frac * (tEnd - tStart);
    const predictedConc = Math.exp(interceptLn - lambdaZ * t);
    if (!Number.isFinite(predictedConc) || predictedConc <= 0) {
      continue;
    }
    const px = xScale(t);
    const py = yScale(predictedConc);
    if (Number.isFinite(px) && Number.isFinite(py)) {
      coords.push({ x: px, y: py });
    }
  }

  if (coords.length < 2) {
    return { terminalLinePath: null, terminalLabelAnchor: null };
  }

  const terminalLinePath =
    line<{ readonly x: number; readonly y: number }>()
      .x((pt) => pt.x)
      .y((pt) => pt.y)(coords) ?? null;

  const endPt = coords[coords.length - 1]!;
  const maxAnchorY = scale === 'semi-log' && hasBlqPoints ? innerHeight - 22 : innerHeight - 10;
  const anchorY = Math.max(14, Math.min(maxAnchorY, endPt.y - 10));
  const alignStart = endPt.x < 140;

  return {
    terminalLinePath,
    terminalLabelAnchor: {
      x: alignStart ? Math.max(4, endPt.x) : Math.min(innerWidth - 4, endPt.x),
      y: anchorY,
      textAnchor: alignStart ? 'start' : 'end',
    },
  };
}

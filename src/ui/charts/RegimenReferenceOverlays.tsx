import { type ScaleLinear } from 'd3-scale';
import { type RegimenTargetOverlay } from '../../pk';
import { formatNumericValue } from '../format';

export interface RegimenReferenceOverlaysProps {
  readonly targetOverlay: RegimenTargetOverlay;
  readonly yScale: ScaleLinear<number, number>;
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly concentrationUnit: string;
  readonly clipId: string;
}

export function RegimenReferenceOverlays({
  targetOverlay,
  yScale,
  innerWidth,
  innerHeight,
  concentrationUnit,
  clipId,
}: RegimenReferenceOverlaysProps) {
  return (
    <g clipPath={`url(#${clipId})`}>
      {targetOverlay.kind === 'window' &&
        targetOverlay.peakTargetDisplay !== undefined &&
        targetOverlay.troughTargetDisplay !== undefined && (
          <>
            <rect
              data-testid="regimen-window-band"
              className="pk-regimen-window-band"
              x={0}
              y={yScale(targetOverlay.peakTargetDisplay)}
              width={innerWidth}
              height={Math.max(
                0,
                yScale(targetOverlay.troughTargetDisplay) -
                  yScale(targetOverlay.peakTargetDisplay),
              )}
            />
            <line
              data-testid="regimen-peak-target-line"
              className="pk-regimen-window-bound"
              x1={0}
              x2={innerWidth}
              y1={yScale(targetOverlay.peakTargetDisplay)}
              y2={yScale(targetOverlay.peakTargetDisplay)}
            />
            <line
              data-testid="regimen-trough-target-line"
              className="pk-regimen-window-bound"
              x1={0}
              x2={innerWidth}
              y1={yScale(targetOverlay.troughTargetDisplay)}
              y2={yScale(targetOverlay.troughTargetDisplay)}
            />
            <text
              className="pk-regimen-ref-label"
              x={innerWidth - 6}
              y={Math.max(12, yScale(targetOverlay.peakTargetDisplay) - 4)}
              textAnchor="end"
            >
              Peak {formatNumericValue(targetOverlay.peakTargetDisplay)} {concentrationUnit}
            </text>
            <text
              className="pk-regimen-ref-label"
              x={innerWidth - 6}
              y={Math.min(innerHeight - 4, yScale(targetOverlay.troughTargetDisplay) + 12)}
              textAnchor="end"
            >
              Trough {formatNumericValue(targetOverlay.troughTargetDisplay)} {concentrationUnit}
            </text>
          </>
        )}

      {targetOverlay.kind === 'single-target' &&
        targetOverlay.bandLowDisplay !== undefined &&
        targetOverlay.bandHighDisplay !== undefined && (
          <>
            <rect
              data-testid="regimen-target-band"
              className="pk-regimen-window-band"
              x={0}
              y={yScale(targetOverlay.bandHighDisplay)}
              width={innerWidth}
              height={Math.max(
                0,
                yScale(targetOverlay.bandLowDisplay) - yScale(targetOverlay.bandHighDisplay),
              )}
            />
            <line
              className="pk-regimen-window-bound"
              x1={0}
              x2={innerWidth}
              y1={yScale(targetOverlay.bandHighDisplay)}
              y2={yScale(targetOverlay.bandHighDisplay)}
            />
            <line
              className="pk-regimen-window-bound"
              x1={0}
              x2={innerWidth}
              y1={yScale(targetOverlay.bandLowDisplay)}
              y2={yScale(targetOverlay.bandLowDisplay)}
            />
            <text
              className="pk-regimen-ref-label"
              x={6}
              y={Math.max(12, yScale(targetOverlay.bandHighDisplay) - 4)}
              textAnchor="start"
            >
              {targetOverlay.bandLabel ?? 'Target Band'} (
              {formatNumericValue(targetOverlay.bandLowDisplay)}–
              {formatNumericValue(targetOverlay.bandHighDisplay)} {concentrationUnit})
            </text>
          </>
        )}

      {targetOverlay.kind === 'single-target' &&
        targetOverlay.observedDisplay !== undefined && (
          <>
            <line
              data-testid="regimen-observed-line"
              className="pk-regimen-observed-line"
              x1={0}
              x2={innerWidth}
              y1={yScale(targetOverlay.observedDisplay)}
              y2={yScale(targetOverlay.observedDisplay)}
            />
            <text
              className="pk-regimen-obs-label"
              x={innerWidth - 6}
              y={Math.min(innerHeight - 4, yScale(targetOverlay.observedDisplay) + 12)}
              textAnchor="end"
            >
              Observed {formatNumericValue(targetOverlay.observedDisplay)} {concentrationUnit}
            </text>
          </>
        )}

      {targetOverlay.kind === 'single-target' &&
        targetOverlay.targetDisplay !== undefined && (
          <>
            <line
              data-testid="regimen-target-line"
              className="pk-regimen-target-line"
              x1={0}
              x2={innerWidth}
              y1={yScale(targetOverlay.targetDisplay)}
              y2={yScale(targetOverlay.targetDisplay)}
            />
            <text
              className="pk-regimen-ref-label"
              x={innerWidth - 6}
              y={Math.max(12, yScale(targetOverlay.targetDisplay) - 4)}
              textAnchor="end"
            >
              Target {formatNumericValue(targetOverlay.targetDisplay)} {concentrationUnit}
            </text>
          </>
        )}
    </g>
  );
}

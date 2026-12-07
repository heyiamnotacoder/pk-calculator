import { bisector } from 'd3-array';
import { scaleLinear } from 'd3-scale';
import { line } from 'd3-shape';
import { useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import {
  type RegimenSimulationPoint,
  type RegimenSimulationResult,
} from '../../pk';
import { formatNumericValue } from '../format';
import { PlotExportActions } from './PlotExportActions';
import { RegimenReferenceOverlays } from './RegimenReferenceOverlays';
import { formatScientificTick } from './plotScales';

export interface RegimenPreviewPlotProps {
  readonly simulation: RegimenSimulationResult;
  readonly title?: string;
}

const PLOT_WIDTH = 640;
const PLOT_HEIGHT = 310;
const MARGIN = { top: 20, right: 26, bottom: 50, left: 66 };
const INNER_WIDTH = PLOT_WIDTH - MARGIN.left - MARGIN.right;
const INNER_HEIGHT = PLOT_HEIGHT - MARGIN.top - MARGIN.bottom;

const timeBisector = bisector<RegimenSimulationPoint, number>((d) => d.timeDisplay);

export function RegimenPreviewPlot({
  simulation,
  title = 'Regimen Preview Plot (Multi-Dose Simulation)',
}: RegimenPreviewPlotProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const clipId = useId();
  const tooltipId = useId();

  const geometry = useMemo(() => {
    const { points, targetOverlay, horizonDisplay } = simulation;
    const xMax = Math.max(horizonDisplay, 1e-6);

    const candidateYValues: number[] = points.map((p) => p.concentrationDisplay);
    if (targetOverlay.targetDisplay !== undefined) {
      candidateYValues.push(targetOverlay.targetDisplay);
    }
    if (targetOverlay.observedDisplay !== undefined) {
      candidateYValues.push(targetOverlay.observedDisplay);
    }
    if (targetOverlay.peakTargetDisplay !== undefined) {
      candidateYValues.push(targetOverlay.peakTargetDisplay);
    }
    if (targetOverlay.troughTargetDisplay !== undefined) {
      candidateYValues.push(targetOverlay.troughTargetDisplay);
    }
    if (targetOverlay.bandLowDisplay !== undefined) {
      candidateYValues.push(targetOverlay.bandLowDisplay);
    }
    if (targetOverlay.bandHighDisplay !== undefined) {
      candidateYValues.push(targetOverlay.bandHighDisplay);
    }
    const rawMaxY = Math.max(...candidateYValues, 0);
    const maxY = rawMaxY > 0 ? rawMaxY : 1;

    const xScale = scaleLinear().domain([0, xMax]).range([0, INNER_WIDTH]);
    const yScale = scaleLinear().domain([0, maxY * 1.12]).nice().range([INNER_HEIGHT, 0]);

    const curveGenerator = line<RegimenSimulationPoint>()
      .x((d) => xScale(d.timeDisplay))
      .y((d) => yScale(d.concentrationDisplay));

    return {
      xScale,
      yScale,
      xTicks: xScale.ticks(6),
      yTicks: yScale.ticks(5),
      curvePath: curveGenerator(points) ?? '',
    };
  }, [simulation]);

  const { xScale, yScale, xTicks, yTicks, curvePath } = geometry;
  const { targetOverlay, points } = simulation;
  const hovered =
    activeIndex !== null && activeIndex >= 0 && activeIndex < points.length
      ? points[activeIndex]!
      : null;

  const handleMouseMove = (event: MouseEvent<SVGRectElement>) => {
    if (points.length === 0) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    const relX = ((event.clientX - rect.left) / rect.width) * INNER_WIDTH;
    const hoveredTime = xScale.invert(Math.max(0, Math.min(INNER_WIDTH, relX)));
    const idx = timeBisector.center(points, hoveredTime);
    setActiveIndex(Math.max(0, Math.min(points.length - 1, idx)));
  };

  const handleKeyDown = (event: KeyboardEvent<SVGRectElement>) => {
    if (points.length === 0) {
      return;
    }
    const step = Math.max(1, Math.round(points.length / 24));
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setActiveIndex((prev) => (prev === null ? 0 : Math.min(points.length - 1, prev + step)));
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setActiveIndex((prev) => (prev === null ? points.length - 1 : Math.max(0, prev - step)));
    } else if (event.key === 'Escape') {
      setActiveIndex(null);
    }
  };

  const hoveredCx = hovered ? xScale(hovered.timeDisplay) : null;
  const hoveredCy = hovered ? yScale(hovered.concentrationDisplay) : null;
  const tooltipPos =
    hoveredCx !== null && hoveredCy !== null
      ? {
          leftPct: Math.min(82, Math.max(18, ((MARGIN.left + hoveredCx) / PLOT_WIDTH) * 100)),
          topPct: Math.min(76, Math.max(12, ((MARGIN.top + hoveredCy) / PLOT_HEIGHT) * 100)),
        }
      : null;

  return (
    <figure className="pk-plot-card" aria-label={title} data-testid="regimen-preview-plot">
      <figcaption className="pk-plot-header">
        <span className="pk-plot-title">{title}</span>
        <div className="pk-plot-header-meta">
          <span className="pk-plot-subtitle">
            {simulation.subtitleNote ? `${simulation.subtitleNote} · ` : ''}
            {simulation.usedLoadingDose ? 'With Loading Dose' : 'Maintenance Only'} · SS Avg{' '}
            {formatNumericValue(simulation.steadyStateAvgDisplay)} {simulation.concentrationUnit}
          </span>
          <PlotExportActions
            svgRef={svgRef}
            filenameBase="pk-regimen-preview"
            plotLabel={title}
          />
        </div>
      </figcaption>

      <div className="pk-plot-canvas-wrap">
        <svg
          ref={svgRef}
          className="pk-plot-svg"
          viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
          role="group"
          aria-roledescription="chart"
          aria-label={title}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={0} y={0} width={INNER_WIDTH} height={INNER_HEIGHT} />
            </clipPath>
          </defs>

          <g transform={`translate(${MARGIN.left}, ${MARGIN.top})`}>
            <rect
              className="pk-plot-bg"
              x={0}
              y={0}
              width={INNER_WIDTH}
              height={INNER_HEIGHT}
              rx={4}
            />

            {yTicks.map((tick) => (
              <line
                key={`y-grid-${tick}`}
                className="pk-plot-grid-major"
                x1={0}
                x2={INNER_WIDTH}
                y1={yScale(tick)}
                y2={yScale(tick)}
              />
            ))}

            {xTicks.map((tick) => (
              <line
                key={`x-grid-${tick}`}
                className="pk-plot-grid-major"
                x1={xScale(tick)}
                x2={xScale(tick)}
                y1={0}
                y2={INNER_HEIGHT}
              />
            ))}

            <RegimenReferenceOverlays
              targetOverlay={targetOverlay}
              yScale={yScale}
              innerWidth={INNER_WIDTH}
              innerHeight={INNER_HEIGHT}
              concentrationUnit={simulation.concentrationUnit}
              clipId={clipId}
            />

            {simulation.doseTimesDisplay.map((tDose, idx) => {
              const x = xScale(tDose);
              return (
                <polygon
                  key={`dose-tick-${idx}`}
                  className={
                    idx === 0 && simulation.usedLoadingDose
                      ? 'pk-regimen-dose-tick pk-regimen-dose-tick-ld'
                      : 'pk-regimen-dose-tick'
                  }
                  points={`${x},${INNER_HEIGHT - 7} ${x - 3.5},${INNER_HEIGHT} ${x + 3.5},${INNER_HEIGHT}`}
                />
              );
            })}

            {curvePath && (
              <g clipPath={`url(#${clipId})`}>
                <path
                  data-testid="regimen-preview-curve"
                  className="pk-regimen-curve"
                  d={curvePath}
                  fill="none"
                />
              </g>
            )}

            {hovered && hoveredCx !== null && hoveredCy !== null && (
              <g className="pk-plot-crosshair" pointerEvents="none">
                <line x1={hoveredCx} x2={hoveredCx} y1={0} y2={INNER_HEIGHT} />
                <line x1={0} x2={INNER_WIDTH} y1={hoveredCy} y2={hoveredCy} />
                <circle className="pk-regimen-hover-dot" cx={hoveredCx} cy={hoveredCy} r={4.5} />
              </g>
            )}

            <line
              className="pk-plot-axis-line"
              x1={0}
              x2={INNER_WIDTH}
              y1={INNER_HEIGHT}
              y2={INNER_HEIGHT}
            />
            <line className="pk-plot-axis-line" x1={0} x2={0} y1={0} y2={INNER_HEIGHT} />

            {xTicks.map((tick) => (
              <g key={`x-tick-${tick}`} transform={`translate(${xScale(tick)}, ${INNER_HEIGHT})`}>
                <line className="pk-plot-tick" y2={5} />
                <text className="pk-plot-tick-label" y={18} textAnchor="middle">
                  {formatScientificTick(tick)}
                </text>
              </g>
            ))}

            {yTicks.map((tick) => (
              <g key={`y-tick-${tick}`} transform={`translate(0, ${yScale(tick)})`}>
                <line className="pk-plot-tick" x2={-5} />
                <text className="pk-plot-tick-label" x={-10} dy="0.32em" textAnchor="end">
                  {formatScientificTick(tick)}
                </text>
              </g>
            ))}

            <text
              className="pk-plot-axis-label"
              x={INNER_WIDTH / 2}
              y={INNER_HEIGHT + 40}
              textAnchor="middle"
            >
              Time ({simulation.timeUnit})
            </text>
            <text
              className="pk-plot-axis-label"
              transform={`translate(${-52}, ${INNER_HEIGHT / 2}) rotate(-90)`}
              textAnchor="middle"
            >
              Concentration ({simulation.concentrationUnit})
            </text>

            <rect
              className="pk-regimen-hit-area"
              x={0}
              y={0}
              width={INNER_WIDTH}
              height={INNER_HEIGHT}
              fill="transparent"
              tabIndex={0}
              role="slider"
              aria-label="Inspect simulated concentration–time curve with pointer or arrow keys"
              aria-valuemin={0}
              aria-valuemax={simulation.horizonDisplay}
              aria-valuenow={hovered?.timeDisplay ?? 0}
              onMouseMove={handleMouseMove}
              onMouseLeave={() => setActiveIndex(null)}
              onBlur={() => setActiveIndex(null)}
              onKeyDown={handleKeyDown}
            />
          </g>
        </svg>

        {hovered && tooltipPos && (
          <div
            id={tooltipId}
            className="pk-plot-tooltip"
            role="status"
            style={{ left: `${tooltipPos.leftPct}%`, top: `${tooltipPos.topPct}%` }}
          >
            <div className="pk-plot-tooltip-row">
              <span>Time</span>
              <strong>
                {formatNumericValue(hovered.timeDisplay)} {simulation.timeUnit}
              </strong>
            </div>
            <div className="pk-plot-tooltip-row">
              <span>Predicted C</span>
              <strong>
                {formatNumericValue(hovered.concentrationDisplay)} {simulation.concentrationUnit}
              </strong>
            </div>
          </div>
        )}
      </div>

      <div className="pk-plot-legend" aria-label="Regimen plot legend">
        <span className="pk-legend-item">
          <span className="pk-legend-swatch pk-legend-swatch-regimen" /> Simulated regimen
        </span>
        {targetOverlay.kind === 'window' ? (
          <span className="pk-legend-item">
            <span className="pk-legend-swatch pk-legend-swatch-window" /> Target therapeutic window
          </span>
        ) : (
          <>
            <span className="pk-legend-item">
              <span className="pk-legend-swatch pk-legend-swatch-target" /> Target Css
            </span>
            {targetOverlay.bandLowDisplay !== undefined &&
              targetOverlay.bandHighDisplay !== undefined && (
                <span className="pk-legend-item">
                  <span className="pk-legend-swatch pk-legend-swatch-window" />{' '}
                  {targetOverlay.bandLabel ?? 'Target Band'}
                </span>
              )}
          </>
        )}
        {targetOverlay.observedDisplay !== undefined && (
          <span className="pk-legend-item">
            <span className="pk-legend-swatch pk-legend-swatch-observed" /> Observed Css
          </span>
        )}
      </div>
    </figure>
  );
}

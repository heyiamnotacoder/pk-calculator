import { max } from 'd3-array';
import { scaleLinear } from 'd3-scale';
import { useId, useMemo, useRef, useState } from 'react';
import { sanitizeFilenamePart } from '../../export';
import {
  getWeightedResidualUnitLabel,
  type ModelCandidateResult,
  type ProfileUnits,
  type ResidualPoint,
  type WeightingScheme,
} from '../../pk';
import { formatNumericValue } from '../format';
import { WEIGHTING_SCHEME_LABELS } from '../workbench/modelingLabels';
import { PlotExportActions } from './PlotExportActions';
import { formatScientificTick } from './plotScales';

export interface ResidualDiagnosticsPlotProps {
  readonly candidate: ModelCandidateResult;
  readonly weightingScheme: WeightingScheme;
  readonly units: ProfileUnits;
}

const RESIDUAL_MARGIN = { top: 16, right: 20, bottom: 44, left: 62 } as const;
const SUBPLOT_WIDTH = 460;
const SUBPLOT_HEIGHT = 220;

interface SingleResidualChartProps {
  readonly mode: 'time' | 'predicted';
  readonly modelId: string;
  readonly residuals: readonly ResidualPoint[];
  readonly xAxisLabel: string;
  readonly yUnitLabel: string;
  readonly title: string;
  readonly units: ProfileUnits;
}

function SingleResidualChart({
  mode,
  modelId,
  residuals,
  xAxisLabel,
  yUnitLabel,
  title,
  units,
}: SingleResidualChartProps) {
  const [hovered, setHovered] = useState<ResidualPoint | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const tooltipId = useId();

  const innerWidth = SUBPLOT_WIDTH - RESIDUAL_MARGIN.left - RESIDUAL_MARGIN.right;
  const innerHeight = SUBPLOT_HEIGHT - RESIDUAL_MARGIN.top - RESIDUAL_MARGIN.bottom;

  const { xScale, yScale, xTicks, yTicks, zeroY, points } = useMemo(() => {
    const xValues = residuals.map((r) => (mode === 'time' ? r.timeDisplay : r.predictedDisplay));
    const maxX = max(xValues) ?? 1;
    const xUpper = maxX > 0 ? maxX * 1.06 : 1;
    const xS = scaleLinear().domain([0, xUpper]).range([0, innerWidth]).nice(5);

    const maxAbsY = max(residuals, (r) => Math.abs(r.weightedResidualDisplay)) ?? 0;
    const yLimit = maxAbsY > 1e-12 ? maxAbsY * 1.2 : 1e-3;
    const yS = scaleLinear().domain([-yLimit, yLimit]).range([innerHeight, 0]).nice(4);

    const pts = residuals.map((r) => {
      const xVal = mode === 'time' ? r.timeDisplay : r.predictedDisplay;
      return {
        residual: r,
        cx: xS(xVal),
        cy: yS(r.weightedResidualDisplay),
      };
    });

    return {
      xScale: xS,
      yScale: yS,
      xTicks: xS.ticks(5),
      yTicks: yS.ticks(4),
      zeroY: yS(0),
      points: pts,
    };
  }, [residuals, mode, innerWidth, innerHeight]);

  const hoveredPoint = hovered
    ? points.find((pt) => pt.residual.observationId === hovered.observationId) ?? null
    : null;

  const tooltipPosition = hoveredPoint
    ? {
        leftPct: Math.min(82, Math.max(18, ((RESIDUAL_MARGIN.left + hoveredPoint.cx) / SUBPLOT_WIDTH) * 100)),
        topPct: Math.min(72, Math.max(14, ((RESIDUAL_MARGIN.top + hoveredPoint.cy) / SUBPLOT_HEIGHT) * 100)),
      }
    : null;

  return (
    <figure className="pk-residual-subplot" aria-label={title}>
      <figcaption className="pk-residual-subplot-header">
        <span className="pk-residual-subplot-title">{title}</span>
        <PlotExportActions
          svgRef={svgRef}
          filenameBase={`pk-residuals-${mode}-${sanitizeFilenamePart(modelId)}`}
          plotLabel={title}
        />
      </figcaption>
      <div className="pk-plot-canvas-wrap">
        <svg
          ref={svgRef}
          className="pk-plot-svg"
          viewBox={`0 0 ${SUBPLOT_WIDTH} ${SUBPLOT_HEIGHT}`}
          role="group"
          aria-roledescription="chart"
          aria-label={title}
        >
          <g transform={`translate(${RESIDUAL_MARGIN.left}, ${RESIDUAL_MARGIN.top})`}>
            <rect
              className="pk-plot-bg"
              x={0}
              y={0}
              width={innerWidth}
              height={innerHeight}
              rx={4}
            />

            {yTicks.map((tick) => {
              const y = yScale(tick);
              return (
                <line
                  key={`ry-${tick}`}
                  className="pk-plot-grid-major"
                  x1={0}
                  x2={innerWidth}
                  y1={y}
                  y2={y}
                />
              );
            })}

            {xTicks.map((tick) => {
              const x = xScale(tick);
              return (
                <line
                  key={`rx-${tick}`}
                  className="pk-plot-grid-major"
                  x1={x}
                  x2={x}
                  y1={0}
                  y2={innerHeight}
                />
              );
            })}

            <line
              className="pk-residual-zero-line"
              x1={0}
              x2={innerWidth}
              y1={zeroY}
              y2={zeroY}
            />

            <line
              className="pk-plot-axis-line"
              x1={0}
              x2={innerWidth}
              y1={innerHeight}
              y2={innerHeight}
            />
            <line className="pk-plot-axis-line" x1={0} x2={0} y1={0} y2={innerHeight} />

            {xTicks.map((tick) => (
              <g key={`rxt-${tick}`} transform={`translate(${xScale(tick)}, ${innerHeight})`}>
                <line className="pk-plot-tick" y2={4} />
                <text className="pk-plot-tick-label" y={16} textAnchor="middle">
                  {formatScientificTick(tick)}
                </text>
              </g>
            ))}

            {yTicks.map((tick) => (
              <g key={`ryt-${tick}`} transform={`translate(0, ${yScale(tick)})`}>
                <line className="pk-plot-tick" x2={-4} />
                <text className="pk-plot-tick-label" x={-8} dy="0.32em" textAnchor="end">
                  {formatScientificTick(tick)}
                </text>
              </g>
            ))}

            <text
              className="pk-plot-axis-label"
              x={innerWidth / 2}
              y={innerHeight + 34}
              textAnchor="middle"
            >
              {xAxisLabel}
            </text>
            <text
              className="pk-plot-axis-label"
              transform={`translate(${-46}, ${innerHeight / 2}) rotate(-90)`}
              textAnchor="middle"
            >
              Weighted Residual ({yUnitLabel})
            </text>

            {points.map(({ residual, cx, cy }) => {
              const isHovered = hovered?.observationId === residual.observationId;
              const isPositive = residual.weightedResidualDisplay >= 0;
              return (
                <g
                  key={residual.observationId}
                  data-testid={`residual-point-${mode}-${residual.observationId}`}
                  className="pk-residual-point-group"
                  tabIndex={0}
                  aria-describedby={isHovered ? tooltipId : undefined}
                  aria-label={`Weighted residual at t=${formatNumericValue(residual.timeDisplay)} ${units.time}: ${formatNumericValue(residual.weightedResidualDisplay)} ${yUnitLabel}`}
                  onMouseEnter={() => setHovered(residual)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(residual)}
                  onBlur={() => setHovered(null)}
                >
                  <line
                    className="pk-residual-stem"
                    x1={cx}
                    x2={cx}
                    y1={zeroY}
                    y2={cy}
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 6 : 4.25}
                    className={
                      isPositive
                        ? 'pk-residual-dot pk-residual-dot-pos'
                        : 'pk-residual-dot pk-residual-dot-neg'
                    }
                  />
                </g>
              );
            })}
          </g>
        </svg>

        {hovered && tooltipPosition && (
          <div
            id={tooltipId}
            className="pk-plot-tooltip"
            role="tooltip"
            style={{
              left: `${tooltipPosition.leftPct}%`,
              top: `${tooltipPosition.topPct}%`,
            }}
          >
            <div className="pk-plot-tooltip-status">Residual Diagnostic</div>
            <div className="pk-plot-tooltip-row">
              <span>Time:</span>{' '}
              <strong>
                {formatNumericValue(hovered.timeDisplay)} {units.time}
              </strong>
            </div>
            <div className="pk-plot-tooltip-row">
              <span>Observed / Pred:</span>{' '}
              <strong>
                {formatNumericValue(hovered.observedDisplay)} /{' '}
                {formatNumericValue(hovered.predictedDisplay)} {units.concentration}
              </strong>
            </div>
            <div className="pk-plot-tooltip-row">
              <span>Weighted Residual:</span>{' '}
              <strong>
                {formatNumericValue(hovered.weightedResidualDisplay)} {yUnitLabel}
              </strong>
            </div>
          </div>
        )}
      </div>
    </figure>
  );
}

export function ResidualDiagnosticsPlot({
  candidate,
  weightingScheme,
  units,
}: ResidualDiagnosticsPlotProps) {
  if (candidate.status !== 'fitted' || candidate.residuals.length === 0) {
    return null;
  }

  const yUnitLabel = getWeightedResidualUnitLabel(weightingScheme, units.concentration);
  const runs = candidate.runsTest;
  const runsBadgeClass =
    runs?.status === 'systematic-bias'
      ? 'pk-meta-pill pk-meta-pill-warn'
      : 'pk-meta-pill pk-meta-pill-auto';

  return (
    <section
      className="md-surface-card"
      aria-label="Weighted Residual Diagnostics"
      data-testid="residual-diagnostics-panel"
    >
      <div className="pk-card-header">
        <div>
          <h3 className="pk-card-title">Weighted Residual Diagnostics</h3>
          <p className="pk-card-description">
            {candidate.label} · Weighting Scheme: {WEIGHTING_SCHEME_LABELS[weightingScheme]} ·{' '}
            {runs?.message ?? 'Inspecting weighted residuals around zero.'}
          </p>
        </div>
        {runs && (
          <span className={runsBadgeClass}>
            {runs.status === 'systematic-bias'
              ? `Runs: ${runs.runs} (Systematic bias, p=${runs.pValue?.toFixed(3)})`
              : runs.status === 'noiseless'
                ? 'Exact Fit (Zero Residuals)'
                : runs.status === 'pass'
                  ? `Runs: ${runs.runs} / ${runs.expectedRuns?.toFixed(1)} (Random)`
                  : `Runs: ${runs.runs}`}
          </span>
        )}
      </div>

      <div className="pk-residuals-pair">
        <SingleResidualChart
          mode="time"
          modelId={candidate.modelId}
          residuals={candidate.residuals}
          xAxisLabel={`Time (${units.time})`}
          yUnitLabel={yUnitLabel}
          title="Weighted Residuals vs. Time"
          units={units}
        />
        <SingleResidualChart
          mode="predicted"
          modelId={candidate.modelId}
          residuals={candidate.residuals}
          xAxisLabel={`Predicted Concentration (${units.concentration})`}
          yUnitLabel={yUnitLabel}
          title="Weighted Residuals vs. Predicted Concentration"
          units={units}
        />
      </div>
    </section>
  );
}

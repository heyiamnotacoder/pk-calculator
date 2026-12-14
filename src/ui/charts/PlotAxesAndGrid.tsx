import { formatScientificTick, type PlotGeometry, type PlottedObservation } from './plotScales';

export interface PlotAxesAndGridProps {
  readonly geometry: PlotGeometry;
  readonly isSemiLog: boolean;
  readonly xAxisLabel: string;
  readonly yAxisLabel: string;
  readonly activeHovered: PlottedObservation | null;
}

export function PlotAxesAndGrid({
  geometry,
  isSemiLog,
  xAxisLabel,
  yAxisLabel,
  activeHovered,
}: PlotAxesAndGridProps) {
  const { dimensions, xScale, yScale, xTicks, yMajorTicks, yMinorTicks } = geometry;
  const { innerWidth, innerHeight } = dimensions;

  return (
    <>
      <rect
        className="pk-plot-bg"
        x={0}
        y={0}
        width={innerWidth}
        height={innerHeight}
        rx={10}
      />

      {isSemiLog &&
        yMinorTicks.map((tick) => {
          const y = yScale(tick);
          return (
            <line
              key={`y-minor-${tick}`}
              className="pk-plot-grid-minor"
              x1={0}
              x2={innerWidth}
              y1={y}
              y2={y}
            />
          );
        })}

      {yMajorTicks.map((tick) => {
        const y = yScale(tick);
        return (
          <line
            key={`y-grid-${tick}`}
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
            key={`x-grid-${tick}`}
            className="pk-plot-grid-major"
            x1={x}
            x2={x}
            y1={0}
            y2={innerHeight}
          />
        );
      })}

      {activeHovered && (
        <g className="pk-plot-crosshair" pointerEvents="none">
          <line x1={activeHovered.cx} x2={activeHovered.cx} y1={0} y2={innerHeight} />
          <line x1={0} x2={innerWidth} y1={activeHovered.cy} y2={activeHovered.cy} />
        </g>
      )}

      <line
        className="pk-plot-axis-line"
        x1={0}
        x2={innerWidth}
        y1={innerHeight}
        y2={innerHeight}
      />
      <line className="pk-plot-axis-line" x1={0} x2={0} y1={0} y2={innerHeight} />

      {xTicks.map((tick) => {
        const x = xScale(tick);
        return (
          <g key={`x-tick-${tick}`} transform={`translate(${x}, ${innerHeight})`}>
            <line className="pk-plot-tick" y2={5} />
            <text className="pk-plot-tick-label" y={18} textAnchor="middle">
              {formatScientificTick(tick)}
            </text>
          </g>
        );
      })}

      {yMajorTicks.map((tick) => {
        const y = yScale(tick);
        return (
          <g key={`y-tick-${tick}`} transform={`translate(0, ${y})`}>
            <line className="pk-plot-tick" x2={-5} />
            <text className="pk-plot-tick-label" x={-10} dy="0.32em" textAnchor="end">
              {formatScientificTick(tick)}
            </text>
          </g>
        );
      })}

      <text
        className="pk-plot-axis-label"
        x={innerWidth / 2}
        y={innerHeight + 40}
        textAnchor="middle"
      >
        {xAxisLabel}
      </text>
      <text
        className="pk-plot-axis-label"
        transform={`translate(${-52}, ${innerHeight / 2}) rotate(-90)`}
        textAnchor="middle"
      >
        {yAxisLabel}
      </text>

      {isSemiLog && geometry.hasBlqPoints && (
        <text
          className="pk-plot-blq-note"
          x={innerWidth - 4}
          y={innerHeight - 6}
          textAnchor="end"
        >
          BLQ markers shown on baseline (excluded from log₁₀ scale)
        </text>
      )}
    </>
  );
}

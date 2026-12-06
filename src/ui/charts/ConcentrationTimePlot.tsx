import { Fragment, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { type ConcentrationTimeProfile, type TerminalPhaseResult } from '../../pk';
import { formatNumericValue } from '../format';
import { PlotLegend, PlotTooltip } from './PlotOverlayChrome';
import {
  computePlotGeometry,
  formatScientificTick,
  type PlottedObservation,
  type PlotInteractionMode,
  type PlotScaleMode,
} from './plotScales';

export interface ConcentrationTimePlotProps {
  readonly profile: ConcentrationTimeProfile;
  readonly scale: PlotScaleMode;
  readonly compact?: boolean;
  readonly terminalPhase?: TerminalPhaseResult | null;
  readonly interactionMode?: PlotInteractionMode;
  readonly onClickObservation?: (observationId: string) => void;
}

const STATUS_LABELS: Readonly<Record<PlottedObservation['kind'], string>> = {
  active: 'Active',
  blq: 'BLQ',
  excluded: 'Excluded',
};

export function ConcentrationTimePlot({
  profile,
  scale,
  compact = false,
  terminalPhase = null,
  interactionMode = 'outlier',
  onClickObservation,
}: ConcentrationTimePlotProps) {
  const [hovered, setHovered] = useState<PlottedObservation | null>(null);
  const tooltipId = useId();
  const clipId = useId();

  const width = compact ? 520 : 580;
  const height = compact ? 290 : 340;

  const geometry = useMemo(
    () =>
      computePlotGeometry(
        profile.observations,
        scale,
        width,
        height,
        profile.blqPolicy,
        terminalPhase,
      ),
    [profile.observations, profile.blqPolicy, scale, width, height, terminalPhase],
  );

  const {
    dimensions,
    xScale,
    yScale,
    xTicks,
    yMajorTicks,
    yMinorTicks,
    activeLinePath,
    terminalLinePath,
    points,
  } = geometry;
  const { margin, innerWidth, innerHeight } = dimensions;

  const isSemiLog = scale === 'semi-log';
  const plotTitle = isSemiLog
    ? 'Semi-Log Concentration–Time Plot (log₁₀ C vs. t)'
    : 'Linear Concentration–Time Plot (C vs. t)';
  const yAxisLabel = isSemiLog
    ? `Concentration (${profile.units.concentration}, log₁₀)`
    : `Concentration (${profile.units.concentration})`;
  const xAxisLabel = `Time (${profile.units.time})`;

  const tooltipPosition = hovered
    ? {
        leftPct: Math.min(82, Math.max(18, ((margin.left + hovered.cx) / width) * 100)),
        topPct: Math.min(76, Math.max(12, ((margin.top + hovered.cy) / height) * 100)),
      }
    : null;

  const isPointClickable = (pt: PlottedObservation): boolean => {
    if (!onClickObservation) {
      return false;
    }
    if (interactionMode === 'terminal') {
      return pt.kind === 'active';
    }
    return true;
  };

  const getClickActionHint = (pt: PlottedObservation): string | null => {
    if (!isPointClickable(pt)) {
      return null;
    }
    if (interactionMode === 'terminal') {
      return pt.inTerminalPhase
        ? 'Click to remove from Terminal Phase'
        : 'Click to add to Terminal Phase';
    }
    return pt.kind === 'excluded'
      ? 'Click to re-include Observation'
      : 'Click to exclude as outlier';
  };

  const getMarkerInteractionProps = (pt: PlottedObservation) => {
    const isSelected = hovered?.observation.id === pt.observation.id;
    const clickable = isPointClickable(pt);
    const terminalTag = pt.inTerminalPhase ? ', Terminal Phase' : '';
    const ariaLabel = `Observation at t=${formatNumericValue(pt.observation.time)} ${profile.units.time}, ${
      pt.kind === 'blq'
        ? 'BLQ'
        : `C=${formatNumericValue(pt.observation.concentration ?? 0)} ${profile.units.concentration}`
    }, ${STATUS_LABELS[pt.kind]}${terminalTag}`;

    const handleActivate = () => {
      if (clickable && onClickObservation) {
        onClickObservation(pt.observation.id);
      }
    };

    const handleKeyDown = (event: KeyboardEvent<SVGElement>) => {
      if (!clickable) {
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleActivate();
      }
    };

    return {
      tabIndex: 0,
      role: clickable ? ('button' as const) : undefined,
      'aria-label': ariaLabel,
      'aria-describedby': isSelected ? tooltipId : undefined,
      onMouseEnter: () => setHovered(pt),
      onMouseLeave: () => setHovered(null),
      onFocus: () => setHovered(pt),
      onBlur: () => setHovered(null),
      onClick: clickable ? handleActivate : undefined,
      onKeyDown: clickable ? handleKeyDown : undefined,
    };
  };

  return (
    <figure className="pk-plot-card" aria-label={plotTitle}>
      <figcaption className="pk-plot-header">
        <span className="pk-plot-title">
          {isSemiLog ? 'Semi-Log (log₁₀ C vs. t)' : 'Linear (C vs. t)'}
        </span>
        <span className="pk-plot-subtitle">
          {profile.subjectId} · {profile.units.concentration} / {profile.units.time}
        </span>
      </figcaption>

      <div className="pk-plot-canvas-wrap">
        <svg
          className="pk-plot-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-roledescription="chart"
          aria-label={plotTitle}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={0} y={0} width={innerWidth} height={innerHeight} />
            </clipPath>
          </defs>
          <g transform={`translate(${margin.left}, ${margin.top})`}>
            {/* Subtle plot surface */}
            <rect
              className="pk-plot-bg"
              x={0}
              y={0}
              width={innerWidth}
              height={innerHeight}
              rx={4}
            />

            {/* Minor log gridlines */}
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

            {/* Major horizontal gridlines */}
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

            {/* Major vertical gridlines */}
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

            {/* Hover crosshair */}
            {hovered && (
              <g className="pk-plot-crosshair" pointerEvents="none">
                <line x1={hovered.cx} x2={hovered.cx} y1={0} y2={innerHeight} />
                <line x1={0} x2={innerWidth} y1={hovered.cy} y2={hovered.cy} />
              </g>
            )}

            {/* Axes baselines */}
            <line
              className="pk-plot-axis-line"
              x1={0}
              x2={innerWidth}
              y1={innerHeight}
              y2={innerHeight}
            />
            <line className="pk-plot-axis-line" x1={0} x2={0} y1={0} y2={innerHeight} />

            {/* X-axis ticks */}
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

            {/* Y-axis ticks */}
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

            {/* Axis titles */}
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

            {/* BLQ rail hint when semi-log plot has BLQ points */}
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

            {/* Active Observation connecting polyline */}
            {activeLinePath && (
              <path
                className={isSemiLog ? 'pk-plot-line pk-plot-line-semilog' : 'pk-plot-line'}
                d={activeLinePath}
                fill="none"
              />
            )}

            {/* Terminal Phase regression line */}
            {terminalLinePath && (
              <g clipPath={`url(#${clipId})`}>
                <path
                  data-testid="terminal-regression-line"
                  className="pk-plot-terminal-line"
                  d={terminalLinePath}
                  fill="none"
                />
              </g>
            )}

            {/* Observation markers */}
            {points.map((pt) => {
              const isSelected = hovered?.observation.id === pt.observation.id;
              const interactionProps = getMarkerInteractionProps(pt);

              if (pt.kind === 'blq') {
                const isZeroForAuc = pt.blqDisposition === 'blq-zero-for-auc';
                const blqClassName = [
                  'pk-plot-point-blq',
                  isZeroForAuc ? 'pk-plot-point-blq-zero' : 'pk-plot-point-blq-omitted',
                  isSelected ? 'pk-plot-point-focused' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <g
                    key={pt.observation.id}
                    data-testid={`obs-point-blq-${pt.observation.id}`}
                    data-blq-disposition={pt.blqDisposition}
                    transform={`translate(${pt.cx}, ${pt.cy})`}
                    className={blqClassName}
                    {...interactionProps}
                  >
                    <polygon points="0,-6 6,0 0,6 -6,0" />
                  </g>
                );
              }

              if (pt.kind === 'excluded') {
                return (
                  <g
                    key={pt.observation.id}
                    data-testid={`obs-point-excluded-${pt.observation.id}`}
                    transform={`translate(${pt.cx}, ${pt.cy})`}
                    className={
                      isSelected
                        ? 'pk-plot-point-excluded pk-plot-point-focused'
                        : 'pk-plot-point-excluded'
                    }
                    {...interactionProps}
                  >
                    <circle r={isSelected ? 6.5 : 5} />
                    <line x1={-3.5} y1={-3.5} x2={3.5} y2={3.5} />
                    <line x1={3.5} y1={-3.5} x2={-3.5} y2={3.5} />
                  </g>
                );
              }

              const activePointClass = [
                'pk-plot-point-active',
                isSemiLog ? 'pk-plot-point-semilog' : '',
                pt.inTerminalPhase ? 'pk-plot-point-terminal' : '',
                isSelected ? 'pk-plot-point-focused' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <Fragment key={pt.observation.id}>
                  {pt.inTerminalPhase && (
                    <circle
                      className="pk-plot-point-terminal-ring"
                      cx={pt.cx}
                      cy={pt.cy}
                      r={isSelected ? 9.5 : 8}
                      pointerEvents="none"
                    />
                  )}
                  <circle
                    data-testid={`obs-point-active-${pt.observation.id}`}
                    data-terminal={pt.inTerminalPhase ? 'true' : 'false'}
                    data-terminal-override={pt.observation.flags.terminalOverride ?? 'none'}
                    className={activePointClass}
                    cx={pt.cx}
                    cy={pt.cy}
                    r={isSelected ? 6.5 : 4.5}
                    {...interactionProps}
                  />
                </Fragment>
              );
            })}
          </g>
        </svg>

        {hovered && tooltipPosition && (
          <PlotTooltip
            id={tooltipId}
            hovered={hovered}
            position={tooltipPosition}
            profile={profile}
            isSemiLog={isSemiLog}
            terminalPhase={terminalPhase}
            clickActionHint={getClickActionHint(hovered)}
          />
        )}
      </div>

      <PlotLegend isSemiLog={isSemiLog} showTerminalPhase={terminalPhase !== null} />
    </figure>
  );
}

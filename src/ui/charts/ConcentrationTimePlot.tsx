import { useId, useMemo, useRef, useState } from 'react';
import { area } from 'd3-shape';
import { sanitizeFilenamePart } from '../../export';
import {
  isCandidateFlipFlop,
  type ConcentrationTimeProfile,
  type TerminalPhaseResult,
} from '../../pk';
import { PlotExportActions } from './PlotExportActions';
import { PlotMarkers } from './PlotMarkers';
import { PlotLegend, PlotTooltip } from './PlotOverlayChrome';
import {
  computePlotGeometry,
  formatScientificTick,
  getObservationClickHint,
  type PlottedObservation,
  type PlotInteractionMode,
  type PlotModelOverlay,
  type PlotScaleMode,
} from './plotScales';

export interface ConcentrationTimePlotProps {
  readonly profile: ConcentrationTimeProfile;
  readonly scale: PlotScaleMode;
  readonly compact?: boolean;
  readonly terminalPhase?: TerminalPhaseResult | null;
  readonly modelOverlay?: PlotModelOverlay | null;
  readonly interactionMode?: PlotInteractionMode;
  readonly syncedHoverId?: string | null;
  readonly onHoverObservation?: (observationId: string | null) => void;
  readonly onClickObservation?: (observationId: string) => void;
}

export function ConcentrationTimePlot({
  profile,
  scale,
  compact = false,
  terminalPhase = null,
  modelOverlay = null,
  interactionMode = 'outlier',
  syncedHoverId = null,
  onHoverObservation,
  onClickObservation,
}: ConcentrationTimePlotProps) {
  const [localHovered, setLocalHovered] = useState<PlottedObservation | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const tooltipId = useId();
  const clipId = useId();
  const areaGradId = useId();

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
        modelOverlay,
      ),
    [profile.observations, profile.blqPolicy, scale, width, height, terminalPhase, modelOverlay],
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
    modelOverlayGeometry,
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

  const activeHovered = useMemo(() => {
    if (localHovered) {
      return localHovered;
    }
    if (syncedHoverId) {
      return points.find((pt) => pt.observation.id === syncedHoverId) ?? null;
    }
    return null;
  }, [localHovered, syncedHoverId, points]);

  const handleHover = (point: PlottedObservation | null) => {
    setLocalHovered(point);
    onHoverObservation?.(point?.observation.id ?? null);
  };

  // Subtle AUC gradient area fill under linear trajectory (visualizes AUC directly)
  const linearAreaPath = useMemo(() => {
    if (isSemiLog) {
      return null;
    }
    const connected = points.filter(
      (pt) =>
        pt.kind === 'active' ||
        (pt.kind === 'blq' && pt.blqDisposition === 'blq-zero-for-auc'),
    );
    if (connected.length < 2) {
      return null;
    }
    return (
      area<PlottedObservation>()
        .x((pt) => pt.cx)
        .y0(innerHeight)
        .y1((pt) => pt.cy)(connected) ?? null
    );
  }, [isSemiLog, points, innerHeight]);
  const hasFittedCurve = Boolean(modelOverlayGeometry.fittedCurvePath);

  const tooltipPosition = localHovered
    ? {
        leftPct: Math.min(82, Math.max(18, ((margin.left + localHovered.cx) / width) * 100)),
        topPct: Math.min(76, Math.max(12, ((margin.top + localHovered.cy) / height) * 100)),
      }
    : null;

  return (
    <figure className="pk-plot-card" aria-label={plotTitle}>
      <figcaption className="pk-plot-header">
        <span className="pk-plot-title">
          <span
            className={
              isSemiLog
                ? 'pk-metric-dot pk-metric-dot-secondary'
                : 'pk-metric-dot pk-metric-dot-primary'
            }
            aria-hidden="true"
          />
          {isSemiLog ? 'Semi-Log (log₁₀ C vs. t)' : 'Linear (C vs. t)'}
        </span>
        <div className="pk-plot-header-meta">
          <span className="pk-plot-subtitle">
            {profile.subjectId} · {profile.units.concentration} / {profile.units.time}
          </span>
          <PlotExportActions
            svgRef={svgRef}
            filenameBase={`pk-plot-${scale}-${sanitizeFilenamePart(profile.subjectId)}`}
            plotLabel={plotTitle}
          />
        </div>
      </figcaption>

      <div className="pk-plot-canvas-wrap">
        <svg
          ref={svgRef}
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
            <linearGradient
              id={areaGradId}
              className="pk-plot-area-gradient"
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop
                offset="0%"
                className={
                  hasFittedCurve ? 'pk-area-stop-fitted-start' : 'pk-area-stop-linear-start'
                }
              />
              <stop
                offset="100%"
                className={
                  hasFittedCurve ? 'pk-area-stop-fitted-end' : 'pk-area-stop-linear-end'
                }
              />
            </linearGradient>
          </defs>
          <g transform={`translate(${margin.left}, ${margin.top})`}>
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

            {linearAreaPath && (
              <path
                className="pk-plot-area-fill"
                d={linearAreaPath}
                fill={`url(#${areaGradId})`}
                pointerEvents="none"
              />
            )}

            {activeLinePath && (
              <path
                className={
                  modelOverlayGeometry.fittedCurvePath
                    ? 'pk-plot-line pk-plot-line-observed-muted'
                    : isSemiLog
                      ? 'pk-plot-line pk-plot-line-semilog'
                      : 'pk-plot-line'
                }
                d={activeLinePath}
                fill="none"
              />
            )}

            {terminalLinePath && !modelOverlayGeometry.featheringTerminalPath && (
              <g clipPath={`url(#${clipId})`}>
                <path
                  data-testid="terminal-regression-line"
                  className="pk-plot-terminal-line"
                  d={terminalLinePath}
                  fill="none"
                />
              </g>
            )}

            {modelOverlayGeometry.featheringTerminalPath && (
              <g clipPath={`url(#${clipId})`}>
                <path
                  data-testid="feathering-terminal-line"
                  className="pk-plot-feathering-terminal"
                  d={modelOverlayGeometry.featheringTerminalPath}
                  fill="none"
                />
              </g>
            )}

            {modelOverlayGeometry.featheringDistributionPath && (
              <g clipPath={`url(#${clipId})`}>
                <path
                  data-testid="feathering-distribution-line"
                  className="pk-plot-feathering-distribution"
                  d={modelOverlayGeometry.featheringDistributionPath}
                  fill="none"
                />
              </g>
            )}

            {modelOverlayGeometry.featheringAbsorptionPath && (
              <g clipPath={`url(#${clipId})`}>
                <path
                  data-testid="feathering-absorption-line"
                  className="pk-plot-feathering-absorption"
                  d={modelOverlayGeometry.featheringAbsorptionPath}
                  fill="none"
                />
              </g>
            )}

            {modelOverlayGeometry.featheringPeeledPoints.length > 0 && (
              <g clipPath={`url(#${clipId})`}>
                {modelOverlayGeometry.featheringPeeledPoints.map((pt) => (
                  <polygon
                    key={`peeled-${pt.observationId}`}
                    data-testid={`feathering-peeled-point-${pt.observationId}`}
                    className="pk-plot-peeled-point"
                    points={`${pt.cx},${pt.cy - 4.5} ${pt.cx + 4.5},${pt.cy} ${pt.cx},${pt.cy + 4.5} ${pt.cx - 4.5},${pt.cy}`}
                  />
                ))}
              </g>
            )}

            {modelOverlayGeometry.fittedCurvePath && (
              <g clipPath={`url(#${clipId})`}>
                <path
                  data-testid="fitted-curve-line"
                  className="pk-plot-fitted-curve"
                  d={modelOverlayGeometry.fittedCurvePath}
                  fill="none"
                />
              </g>
            )}

            <PlotMarkers
              points={points}
              profile={profile}
              isSemiLog={isSemiLog}
              hoveredId={activeHovered?.observation.id ?? null}
              tooltipId={tooltipId}
              interactionMode={interactionMode}
              onHover={handleHover}
              onClickObservation={onClickObservation}
            />
          </g>
        </svg>

        {localHovered && tooltipPosition && (
          <PlotTooltip
            id={tooltipId}
            hovered={localHovered}
            position={tooltipPosition}
            profile={profile}
            isSemiLog={isSemiLog}
            terminalPhase={terminalPhase}
            clickActionHint={getObservationClickHint(
              localHovered,
              interactionMode,
              Boolean(onClickObservation),
            )}
          />
        )}
      </div>

      <PlotLegend
        isSemiLog={isSemiLog}
        showTerminalPhase={terminalPhase !== null}
        fittedModelLabel={
          modelOverlayGeometry.fittedCurvePath
            ? modelOverlay?.activeCandidate?.shortLabel ?? null
            : null
        }
        showFeathering={Boolean(
          modelOverlayGeometry.featheringTerminalPath ||
            modelOverlayGeometry.featheringDistributionPath ||
            modelOverlayGeometry.featheringAbsorptionPath,
        )}
        hasPeeledDistribution={Boolean(modelOverlayGeometry.featheringDistributionPath)}
        hasPeeledAbsorption={Boolean(modelOverlayGeometry.featheringAbsorptionPath)}
        isFlipFlop={isCandidateFlipFlop(modelOverlay?.activeCandidate ?? null)}
      />
    </figure>
  );
}

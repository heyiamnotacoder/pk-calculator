import { useId, useMemo, useRef, useState } from 'react';
import { area } from 'd3-shape';
import { sanitizeFilenamePart } from '../../export';
import {
  isCandidateFlipFlop,
  type ConcentrationTimeProfile,
  type TerminalPhaseResult,
} from '../../pk';
import { formatNumericValue } from '../format';
import { PlotAxesAndGrid } from './PlotAxesAndGrid';
import { PlotCurveOverlays } from './PlotCurveOverlays';
import { PlotDosingMarkers } from './PlotDosingMarkers';
import { PlotExportActions } from './PlotExportActions';
import { PlotMarkers } from './PlotMarkers';
import { PlotDoseTooltip, PlotLegend, PlotTooltip } from './PlotOverlayChrome';
import {
  computePlotGeometry,
  formatTerminalWindow,
  getObservationClickHint,
  type PlottedDosingEventMarker,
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
  const [hoveredDoseMarker, setHoveredDoseMarker] = useState<PlottedDosingEventMarker | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const tooltipId = useId();
  const doseTooltipId = useId();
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
        {
          dosingMode: profile.dosingMode,
          steadyStateInterval: profile.steadyStateInterval,
          dosingEvents: profile.dosingEvents,
        },
      ),
    [
      profile.observations,
      profile.blqPolicy,
      profile.dosingMode,
      profile.steadyStateInterval,
      profile.dosingEvents,
      scale,
      width,
      height,
      terminalPhase,
      modelOverlay,
    ],
  );

  const {
    dimensions,
    modelOverlayGeometry,
    points,
    dosingMarkers,
    steadyStateAnchorTau,
  } = geometry;
  const { margin, innerWidth, innerHeight } = dimensions;
  const terminalWindowText = formatTerminalWindow(terminalPhase, profile.units.time);
  const terminalLabel =
    geometry.terminalLabelAnchor && terminalWindowText
      ? { anchor: geometry.terminalLabelAnchor, text: terminalWindowText }
      : null;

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
    if (point !== null) {
      setHoveredDoseMarker(null);
    }
    onHoverObservation?.(point?.observation.id ?? null);
  };

  const handleHoverDoseMarker = (marker: PlottedDosingEventMarker | null) => {
    setHoveredDoseMarker(marker);
    if (marker !== null) {
      setLocalHovered(null);
      onHoverObservation?.(null);
    }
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

  const doseTooltipPosition = hoveredDoseMarker
    ? {
        leftPct: Math.min(82, Math.max(18, ((margin.left + hoveredDoseMarker.x) / width) * 100)),
        topPct: 24,
      }
    : null;

  const steadyStateSubtitle =
    steadyStateAnchorTau !== null
      ? ` · SS [0, ${formatNumericValue(steadyStateAnchorTau)} ${profile.units.time}]`
      : '';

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
            {profile.subjectId}
            {steadyStateSubtitle} · {profile.units.concentration} / {profile.units.time}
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
            <PlotAxesAndGrid
              geometry={geometry}
              isSemiLog={isSemiLog}
              xAxisLabel={xAxisLabel}
              yAxisLabel={yAxisLabel}
              activeHovered={activeHovered}
            />

            <PlotDosingMarkers
              markers={dosingMarkers}
              profile={profile}
              innerHeight={innerHeight}
              hoveredEventId={hoveredDoseMarker?.event.id ?? null}
              tooltipId={doseTooltipId}
              onHoverMarker={handleHoverDoseMarker}
            />

            <PlotCurveOverlays
              clipId={clipId}
              areaGradId={areaGradId}
              isSemiLog={isSemiLog}
              linearAreaPath={linearAreaPath}
              geometry={geometry}
              terminalLabel={terminalLabel}
            />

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

        {hoveredDoseMarker && doseTooltipPosition && (
          <PlotDoseTooltip
            id={doseTooltipId}
            marker={hoveredDoseMarker}
            position={doseTooltipPosition}
            profile={profile}
          />
        )}
      </div>

      <PlotLegend
        isSemiLog={isSemiLog}
        showTerminalPhase={terminalPhase !== null}
        showDosingMarkers={dosingMarkers.length > 0}
        fittedModelLabel={
          modelOverlayGeometry.fittedCurvePath
            ? modelOverlay?.activeCandidate?.shortLabel ?? null
            : null
        }
        showFeathering={Boolean(
          modelOverlayGeometry.featheringTerminalPath ||
            modelOverlayGeometry.featheringIntermediatePath ||
            modelOverlayGeometry.featheringDistributionPath ||
            modelOverlayGeometry.featheringAbsorptionPath,
        )}
        hasPeeledIntermediate={Boolean(modelOverlayGeometry.featheringIntermediatePath)}
        hasPeeledDistribution={Boolean(modelOverlayGeometry.featheringDistributionPath)}
        hasPeeledAbsorption={Boolean(modelOverlayGeometry.featheringAbsorptionPath)}
        isFlipFlop={isCandidateFlipFlop(modelOverlay?.activeCandidate ?? null)}
      />
    </figure>
  );
}

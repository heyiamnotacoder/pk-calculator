import { type PlotGeometry, type TerminalLabelAnchor } from './plotScales';

export interface TerminalWindowOverlayLabel {
  readonly anchor: TerminalLabelAnchor;
  readonly text: string;
}

export interface ActiveNcaAreaMeta {
  readonly label: string;
  readonly startDisplay: number;
  readonly endDisplay: number;
}

export interface PlotCurveOverlaysProps {
  readonly clipId: string;
  readonly areaGradId: string;
  readonly isSemiLog: boolean;
  readonly linearAreaPath: string | null;
  readonly activeNcaAreaMeta?: ActiveNcaAreaMeta | null;
  readonly geometry: Pick<PlotGeometry, 'activeLinePath' | 'terminalLinePath' | 'modelOverlayGeometry'>;
  readonly terminalLabel: TerminalWindowOverlayLabel | null;
}

export function PlotCurveOverlays({
  clipId,
  areaGradId,
  isSemiLog,
  linearAreaPath,
  activeNcaAreaMeta = null,
  geometry,
  terminalLabel,
}: PlotCurveOverlaysProps) {
  const { activeLinePath, terminalLinePath, modelOverlayGeometry } = geometry;
  return (
    <>
      {linearAreaPath && (
        <path
          className={
            activeNcaAreaMeta ? 'pk-plot-area-fill pk-plot-area-fill-active-interval' : 'pk-plot-area-fill'
          }
          data-testid={activeNcaAreaMeta ? 'active-nca-interval-auc-fill' : 'single-dose-auc-fill'}
          data-interval-label={activeNcaAreaMeta?.label}
          data-interval-start={
            activeNcaAreaMeta ? String(activeNcaAreaMeta.startDisplay) : undefined
          }
          data-interval-end={activeNcaAreaMeta ? String(activeNcaAreaMeta.endDisplay) : undefined}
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

      {modelOverlayGeometry.featheringIntermediatePath && (
        <g clipPath={`url(#${clipId})`}>
          <path
            data-testid="feathering-intermediate-line"
            className="pk-plot-feathering-intermediate"
            d={modelOverlayGeometry.featheringIntermediatePath}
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
              key={`peeled-${pt.phase ?? 'default'}-${pt.observationId}`}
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

      {terminalLabel && (
        <text
          data-testid="terminal-window-label"
          className="pk-plot-terminal-label"
          x={terminalLabel.anchor.x}
          y={terminalLabel.anchor.y}
          textAnchor={terminalLabel.anchor.textAnchor}
          pointerEvents="none"
        >
          {terminalLabel.text}
        </text>
      )}
    </>
  );
}

import { type PlotGeometry } from './plotScales';

export interface PlotCurveOverlaysProps {
  readonly clipId: string;
  readonly areaGradId: string;
  readonly isSemiLog: boolean;
  readonly linearAreaPath: string | null;
  readonly geometry: Pick<
    PlotGeometry,
    'activeLinePath' | 'terminalLinePath' | 'terminalLabelAnchor' | 'modelOverlayGeometry'
  >;
  readonly terminalWindowLabel: string | null;
}

export function PlotCurveOverlays({
  clipId,
  areaGradId,
  isSemiLog,
  linearAreaPath,
  geometry,
  terminalWindowLabel,
}: PlotCurveOverlaysProps) {
  const { activeLinePath, terminalLinePath, terminalLabelAnchor, modelOverlayGeometry } = geometry;
  return (
    <>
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

      {terminalLabelAnchor && terminalWindowLabel && (
        <text
          data-testid="terminal-window-label"
          className="pk-plot-terminal-label"
          x={terminalLabelAnchor.x}
          y={terminalLabelAnchor.y}
          textAnchor={terminalLabelAnchor.textAnchor}
          pointerEvents="none"
        >
          {terminalWindowLabel}
        </text>
      )}
    </>
  );
}

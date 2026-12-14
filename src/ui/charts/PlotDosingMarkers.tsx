import { type ConcentrationTimeProfile } from '../../pk';
import { formatNumericValue } from '../format';
import { type PlottedDosingEventMarker } from './plotScales';

export interface PlotDosingMarkersProps {
  readonly markers: readonly PlottedDosingEventMarker[];
  readonly profile: ConcentrationTimeProfile;
  readonly innerHeight: number;
  readonly hoveredEventId: string | null;
  readonly tooltipId: string;
  readonly onHoverMarker: (marker: PlottedDosingEventMarker | null) => void;
}

export function PlotDosingMarkers({
  markers,
  profile,
  innerHeight,
  hoveredEventId,
  tooltipId,
  onHoverMarker,
}: PlotDosingMarkersProps) {
  if (markers.length === 0) {
    return null;
  }

  return (
    <g className="pk-plot-dose-markers" aria-label="Dosing Event markers">
      {markers.map((marker) => {
        const isHovered = hoveredEventId === marker.event.id;
        const amountStr =
          marker.event.amount !== null ? formatNumericValue(marker.event.amount) : '—';
        const timeStr = formatNumericValue(marker.event.time);
        const infSuffix =
          marker.event.infusionDuration !== undefined
            ? `, T_inf=${formatNumericValue(marker.event.infusionDuration)} ${profile.units.time}`
            : '';
        const summaryLabel = `Dosing Event ${marker.label}: ${amountStr} ${profile.units.dose} at t=${timeStr} ${profile.units.time}${infSuffix}`;

        return (
          <g
            key={marker.event.id}
            data-testid={`dose-marker-${marker.event.id}`}
            data-dose-label={marker.label}
            className={
              isHovered ? 'pk-plot-dose-marker pk-plot-dose-marker-focused' : 'pk-plot-dose-marker'
            }
            tabIndex={0}
            aria-label={summaryLabel}
            aria-describedby={isHovered ? tooltipId : undefined}
            onMouseEnter={() => onHoverMarker(marker)}
            onMouseLeave={() => onHoverMarker(null)}
            onFocus={() => onHoverMarker(marker)}
            onBlur={() => onHoverMarker(null)}
          >
            <title>{summaryLabel}</title>
            <line
              className="pk-plot-dose-marker-line"
              x1={marker.x}
              x2={marker.x}
              y1={0}
              y2={innerHeight}
              pointerEvents="none"
            />
            <rect
              className="pk-plot-dose-marker-hit"
              x={marker.x - 8}
              y={-14}
              width={16}
              height={innerHeight + 14}
              fill="transparent"
            />
            <text
              className="pk-plot-dose-marker-label"
              x={marker.x}
              y={-5}
              textAnchor="middle"
              pointerEvents="none"
            >
              {marker.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

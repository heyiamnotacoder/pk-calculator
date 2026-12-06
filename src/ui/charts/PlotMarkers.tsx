import { Fragment, type KeyboardEvent } from 'react';
import { type ConcentrationTimeProfile } from '../../pk';
import { formatNumericValue } from '../format';
import {
  OBSERVATION_STATUS_LABELS,
  isObservationClickable,
  type PlottedObservation,
  type PlotInteractionMode,
} from './plotScales';

export interface PlotMarkersProps {
  readonly points: readonly PlottedObservation[];
  readonly profile: ConcentrationTimeProfile;
  readonly isSemiLog: boolean;
  readonly hoveredId: string | null;
  readonly tooltipId: string;
  readonly interactionMode: PlotInteractionMode;
  readonly onHover: (point: PlottedObservation | null) => void;
  readonly onClickObservation?: (observationId: string) => void;
}

export function PlotMarkers({
  points,
  profile,
  isSemiLog,
  hoveredId,
  tooltipId,
  interactionMode,
  onHover,
  onClickObservation,
}: PlotMarkersProps) {
  const getInteractionProps = (pt: PlottedObservation) => {
    const isSelected = hoveredId === pt.observation.id;
    const clickable = isObservationClickable(pt, interactionMode, Boolean(onClickObservation));
    const terminalTag = pt.inTerminalPhase ? ', Terminal Phase' : '';
    const ariaLabel = `Observation at t=${formatNumericValue(pt.observation.time)} ${profile.units.time}, ${
      pt.kind === 'blq'
        ? 'BLQ'
        : `C=${formatNumericValue(pt.observation.concentration ?? 0)} ${profile.units.concentration}`
    }, ${OBSERVATION_STATUS_LABELS[pt.kind]}${terminalTag}`;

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
      onMouseEnter: () => onHover(pt),
      onMouseLeave: () => onHover(null),
      onFocus: () => onHover(pt),
      onBlur: () => onHover(null),
      onClick: clickable ? handleActivate : undefined,
      onKeyDown: clickable ? handleKeyDown : undefined,
    };
  };

  return (
    <>
      {points.map((pt) => {
        const isSelected = hoveredId === pt.observation.id;
        const interactionProps = getInteractionProps(pt);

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
    </>
  );
}

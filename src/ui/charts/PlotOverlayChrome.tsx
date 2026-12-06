import { type ConcentrationTimeProfile, type TerminalPhaseResult } from '../../pk';
import { formatNumericValue } from '../format';
import { type PlottedObservation } from './plotScales';

const STATUS_LABELS: Readonly<Record<PlottedObservation['kind'], string>> = {
  active: 'Active',
  blq: 'BLQ',
  excluded: 'Excluded',
};

export interface PlotTooltipProps {
  readonly id: string;
  readonly hovered: PlottedObservation;
  readonly position: { readonly leftPct: number; readonly topPct: number };
  readonly profile: ConcentrationTimeProfile;
  readonly isSemiLog: boolean;
  readonly terminalPhase: TerminalPhaseResult | null;
  readonly clickActionHint: string | null;
}

export function PlotTooltip({
  id,
  hovered,
  position,
  profile,
  isSemiLog,
  terminalPhase,
  clickActionHint,
}: PlotTooltipProps) {
  return (
    <div
      id={id}
      className="pk-plot-tooltip"
      role="tooltip"
      style={{
        left: `${position.leftPct}%`,
        top: `${position.topPct}%`,
      }}
    >
      <div className="pk-plot-tooltip-status">{STATUS_LABELS[hovered.kind]} Observation</div>
      <div className="pk-plot-tooltip-row">
        <span>Time:</span>{' '}
        <strong>
          {formatNumericValue(hovered.observation.time)} {profile.units.time}
        </strong>
      </div>
      <div className="pk-plot-tooltip-row">
        <span>Concentration:</span>{' '}
        <strong>
          {hovered.kind === 'blq'
            ? hovered.observation.rawConcentration || 'BLQ'
            : `${formatNumericValue(hovered.observation.concentration ?? 0)} ${profile.units.concentration}`}
        </strong>
      </div>
      {hovered.kind === 'blq' && hovered.blqReason && (
        <div className="pk-plot-tooltip-note">{hovered.blqReason}</div>
      )}
      {hovered.inTerminalPhase && (
        <div className="pk-plot-tooltip-row">
          <span>Terminal Phase:</span>{' '}
          <strong>
            {terminalPhase?.mode === 'manual' ? 'Included (Manual)' : 'Included (Auto)'}
          </strong>
        </div>
      )}
      {isSemiLog &&
        hovered.kind !== 'blq' &&
        hovered.observation.concentration !== null &&
        hovered.observation.concentration > 0 && (
          <div className="pk-plot-tooltip-row">
            <span>log₁₀(C):</span>{' '}
            <strong>{Math.log10(hovered.observation.concentration).toFixed(3)}</strong>
          </div>
        )}
      {clickActionHint && <div className="pk-plot-tooltip-note">{clickActionHint}</div>}
    </div>
  );
}

export interface PlotLegendProps {
  readonly isSemiLog: boolean;
  readonly showTerminalPhase: boolean;
}

export function PlotLegend({ isSemiLog, showTerminalPhase }: PlotLegendProps) {
  return (
    <div className="pk-plot-legend" aria-label="Plot legend">
      <span className="pk-legend-item">
        <span
          className={
            isSemiLog
              ? 'pk-legend-swatch pk-legend-swatch-semilog'
              : 'pk-legend-swatch pk-legend-swatch-active'
          }
        />
        Active
      </span>
      {showTerminalPhase && (
        <span className="pk-legend-item">
          <span className="pk-legend-swatch pk-legend-swatch-terminal" />
          Terminal Phase (λz)
        </span>
      )}
      <span className="pk-legend-item">
        <span className="pk-legend-swatch pk-legend-swatch-blq-zero" />
        BLQ (0 AUC)
      </span>
      <span className="pk-legend-item">
        <span className="pk-legend-swatch pk-legend-swatch-blq" />
        BLQ (Omit)
      </span>
      <span className="pk-legend-item">
        <span className="pk-legend-swatch pk-legend-swatch-excluded" />
        Excluded
      </span>
    </div>
  );
}

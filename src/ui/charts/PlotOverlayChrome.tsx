import { type ConcentrationTimeProfile, type TerminalPhaseResult } from '../../pk';
import { formatNumericValue } from '../format';
import {
  OBSERVATION_STATUS_LABELS,
  type PlottedDosingEventMarker,
  type PlottedObservation,
} from './plotScales';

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
      <div className="pk-plot-tooltip-status">
        {OBSERVATION_STATUS_LABELS[hovered.kind]} Observation
      </div>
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

export interface PlotDoseTooltipProps {
  readonly id: string;
  readonly marker: PlottedDosingEventMarker;
  readonly position: { readonly leftPct: number; readonly topPct: number };
  readonly profile: ConcentrationTimeProfile;
}

export function PlotDoseTooltip({ id, marker, position, profile }: PlotDoseTooltipProps) {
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
      <div className="pk-plot-tooltip-status">Dosing Event {marker.label}</div>
      <div className="pk-plot-tooltip-row">
        <span>Time:</span>{' '}
        <strong>
          {formatNumericValue(marker.event.time)} {profile.units.time}
        </strong>
      </div>
      <div className="pk-plot-tooltip-row">
        <span>Dose:</span>{' '}
        <strong>
          {marker.event.amount !== null ? formatNumericValue(marker.event.amount) : '—'}{' '}
          {profile.units.dose}
        </strong>
      </div>
      {marker.event.infusionDuration !== undefined && (
        <div className="pk-plot-tooltip-row">
          <span>Infusion T_inf:</span>{' '}
          <strong>
            {formatNumericValue(marker.event.infusionDuration)} {profile.units.time}
          </strong>
        </div>
      )}
    </div>
  );
}

export interface PlotLegendProps {
  readonly isSemiLog: boolean;
  readonly showTerminalPhase: boolean;
  readonly showDosingMarkers?: boolean;
  readonly fittedModelLabel?: string | null;
  readonly showFeathering?: boolean;
  readonly hasPeeledIntermediate?: boolean;
  readonly hasPeeledDistribution?: boolean;
  readonly hasPeeledAbsorption?: boolean;
  readonly isFlipFlop?: boolean;
}

export function PlotLegend({
  isSemiLog,
  showTerminalPhase,
  showDosingMarkers = false,
  fittedModelLabel = null,
  showFeathering = false,
  hasPeeledIntermediate = false,
  hasPeeledDistribution = false,
  hasPeeledAbsorption = false,
  isFlipFlop = false,
}: PlotLegendProps) {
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
      {fittedModelLabel && (
        <span className="pk-legend-item">
          <span className="pk-legend-swatch pk-legend-swatch-fitted" />
          Fitted ({fittedModelLabel})
        </span>
      )}
      {showTerminalPhase && (
        <span className="pk-legend-item">
          <span className="pk-legend-swatch pk-legend-swatch-terminal" />
          Terminal Phase (λz)
        </span>
      )}
      {showFeathering && (
        <span className="pk-legend-item">
          <span className="pk-legend-swatch pk-legend-swatch-feather-term" />
          {hasPeeledIntermediate
            ? 'Extrapolated Terminal (C·e⁻ᵞᵗ)'
            : hasPeeledAbsorption && !hasPeeledDistribution
              ? isFlipFlop
                ? 'Extrapolated Terminal (I·e⁻ᵏᵃᵗ)'
                : 'Extrapolated Terminal (I·e⁻ᵏᵉᵗ)'
              : 'Extrapolated Terminal (B·e⁻ᵝᵗ)'}
        </span>
      )}
      {showFeathering && hasPeeledIntermediate && (
        <span className="pk-legend-item">
          <span className="pk-legend-swatch pk-legend-swatch-feather-inter" />
          Peeled Intermediate (B·e⁻ᵝᵗ)
        </span>
      )}
      {showFeathering && hasPeeledDistribution && (
        <span className="pk-legend-item">
          <span className="pk-legend-swatch pk-legend-swatch-feather-dist" />
          {hasPeeledIntermediate ? 'Peeled Rapid (A·e⁻ᵅᵗ)' : 'Peeled Distribution (A·e⁻ᵅᵗ)'}
        </span>
      )}
      {showFeathering && hasPeeledAbsorption && (
        <span className="pk-legend-item">
          <span className="pk-legend-swatch pk-legend-swatch-feather-abs" />
          {isFlipFlop && !hasPeeledDistribution
            ? 'Peeled Elimination (I·e⁻ᵏᵉᵗ)'
            : 'Peeled Absorption (I·e⁻ᵏᵃᵗ)'}
        </span>
      )}
      {showDosingMarkers && (
        <span className="pk-legend-item">
          <span className="pk-legend-swatch pk-legend-swatch-dose" />
          Dosing Event (D1, D2…)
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

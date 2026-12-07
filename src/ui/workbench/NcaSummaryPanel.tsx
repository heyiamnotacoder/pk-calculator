import { AlertTriangle, RotateCcw } from 'lucide-react';
import {
  type NcaMetricValue,
  type NcaResult,
  type TrapezoidalRule,
} from '../../pk';
import { formatNumericValue } from '../format';

export interface NcaSummaryPanelProps {
  readonly nca: NcaResult;
  readonly onChangeTrapezoidalRule?: (rule: TrapezoidalRule) => void;
  readonly onResetTerminalPhase?: () => void;
}

interface MetricCardSpec {
  readonly key: keyof NcaResult['metrics'];
  readonly symbol: string;
  readonly name: string;
  readonly metric: NcaMetricValue;
  readonly dotClass?: string;
  readonly highlightWarning?: boolean;
}

function formatMetricDisplay(metric: NcaMetricValue): string {
  if (metric.display === null) {
    return '—';
  }
  return formatNumericValue(metric.display);
}

export function NcaSummaryPanel({
  nca,
  onChangeTrapezoidalRule,
  onResetTerminalPhase,
}: NcaSummaryPanelProps) {
  const {
    metrics,
    terminalPhase,
    warnings,
    apparentParameters,
    extravascularRoute,
    infusionMrtAdjusted,
    trapezoidalRule: activeRule,
  } = nca;
  const highExtrap = warnings.some((warning) => warning.code === 'HIGH_AUC_EXTRAPOLATION');

  const cards: readonly MetricCardSpec[] = [
    {
      key: 'cMax',
      symbol: 'Cmax',
      name: 'Peak concentration',
      metric: metrics.cMax,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      key: 'tMax',
      symbol: 'Tmax',
      name: 'Time of peak',
      metric: metrics.tMax,
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
    {
      key: 'aucLast',
      symbol: 'AUC₀→t',
      name: 'Area to Tlast',
      metric: metrics.aucLast,
      dotClass: 'pk-metric-dot',
    },
    {
      key: 'aucInf',
      symbol: 'AUC₀→∞',
      name: 'Total extrapolated AUC',
      metric: metrics.aucInf,
      dotClass: 'pk-metric-dot',
    },
    {
      key: 'percentAucExtrap',
      symbol: '%AUC_extrap',
      name: 'Extrapolated fraction',
      metric: metrics.percentAucExtrap,
      dotClass: highExtrap ? 'pk-metric-dot pk-metric-dot-caution' : 'pk-metric-dot pk-metric-dot-secondary',
      highlightWarning: highExtrap,
    },
    {
      key: 'aumcInf',
      symbol: 'AUMC₀→∞',
      name: 'First moment area',
      metric: metrics.aumcInf,
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
    {
      key: 'mrt',
      symbol: 'MRT',
      name: infusionMrtAdjusted ? 'Mean residence time (Tinf/2 adj.)' : 'Mean residence time',
      metric: metrics.mrt,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      key: 'lambdaZ',
      symbol: 'λz',
      name: 'Terminal rate constant',
      metric: metrics.lambdaZ,
      dotClass: 'pk-metric-dot pk-metric-dot-terminal',
    },
    {
      key: 'halfLife',
      symbol: 't½',
      name: 'Terminal half-life',
      metric: metrics.halfLife,
      dotClass: 'pk-metric-dot pk-metric-dot-terminal',
    },
    {
      key: 'cl',
      symbol: apparentParameters ? 'CL/F' : 'CL',
      name: apparentParameters ? 'Apparent clearance' : 'Total clearance',
      metric: metrics.cl,
      dotClass: 'pk-metric-dot',
    },
    {
      key: 'vz',
      symbol: apparentParameters ? 'Vz/F' : 'Vz',
      name: apparentParameters ? 'Apparent terminal volume' : 'Terminal volume',
      metric: metrics.vz,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      key: 'vss',
      symbol: 'Vss',
      name: extravascularRoute
        ? 'N/A for extravascular (MAT unknown)'
        : 'Steady-state volume',
      metric: metrics.vss,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
  ];

  return (
    <section
      className="md-surface-card pk-nca-card"
      aria-label="Non-Compartmental Analysis (NCA)"
      data-testid="nca-metrics-panel"
    >
      <div className="pk-card-header pk-nca-header">
        <div>
          <h3 className="pk-card-title">Non-Compartmental Analysis (NCA)</h3>
          <p className="pk-card-description">
            Deterministic WinNonlin adjusted-R² Terminal Phase selection and trapezoidal exposure
            integration.
          </p>
        </div>

        {onChangeTrapezoidalRule && (
          <div className="pk-nca-controls">
            <div className="md-segmented" role="group" aria-label="Trapezoidal Rule">
              <button
                type="button"
                aria-pressed={activeRule === 'linear-up-log-down'}
                className={
                  activeRule === 'linear-up-log-down'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                onClick={() => onChangeTrapezoidalRule('linear-up-log-down')}
              >
                Linear-Up / Log-Down
              </button>
              <button
                type="button"
                aria-pressed={activeRule === 'linear'}
                className={
                  activeRule === 'linear'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                onClick={() => onChangeTrapezoidalRule('linear')}
              >
                Linear Trapezoidal
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="pk-terminal-bar">
        <div className="pk-terminal-bar-meta">
          <span
            className={
              terminalPhase.mode === 'manual'
                ? 'pk-meta-pill pk-meta-pill-manual'
                : 'pk-meta-pill pk-meta-pill-auto'
            }
          >
            {terminalPhase.mode === 'manual'
              ? 'Terminal Phase: Manual Override'
              : 'Terminal Phase: Auto (WinNonlin adj-R²)'}
          </span>

          {terminalPhase.status === 'valid' && terminalPhase.timeRangeDisplay && (
            <span className="pk-terminal-stats">
              {terminalPhase.pointCount} pts (
              {formatNumericValue(terminalPhase.timeRangeDisplay[0])}–
              {formatNumericValue(terminalPhase.timeRangeDisplay[1])} {metrics.tMax.unit}) · R² ={' '}
              {terminalPhase.rSquared !== null ? terminalPhase.rSquared.toFixed(4) : '—'} · Adj R² ={' '}
              {terminalPhase.adjustedRSquared !== null
                ? terminalPhase.adjustedRSquared.toFixed(4)
                : '—'}
            </span>
          )}
        </div>

        {terminalPhase.mode === 'manual' && onResetTerminalPhase && (
          <button
            type="button"
            className="md-btn md-btn-outlined md-btn-sm pk-no-print"
            aria-label="Reset Terminal Phase to Auto"
            onClick={onResetTerminalPhase}
          >
            <RotateCcw size={13} aria-hidden="true" />
            Reset Terminal Phase (Auto)
          </button>
        )}
      </div>

      {warnings.length > 0 && (
        <div className="pk-nca-warnings" role="status" data-testid="nca-warnings">
          {warnings.map((warning) => (
            <p key={warning.code} className="pk-nca-warning-item flex items-start gap-2">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <strong>Warning:</strong> {warning.message}
              </span>
            </p>
          ))}
        </div>
      )}

      <div className="pk-open-metrics-grid">
        {cards.map((card) => (
          <div
            key={card.key}
            data-testid={`nca-metric-${card.key}`}
            className={
              card.highlightWarning ? 'pk-open-metric pk-open-metric-warning' : 'pk-open-metric'
            }
          >
            <div className="pk-open-metric-label-row">
              <span className={card.dotClass ?? 'pk-metric-dot'} aria-hidden="true" />
              <span>{card.symbol}</span>
            </div>
            <div className="pk-open-metric-value-row">
              <span className="pk-open-metric-value">{formatMetricDisplay(card.metric)}</span>
              {card.metric.unit && (
                <span className="pk-open-metric-unit">{card.metric.unit}</span>
              )}
            </div>
            <div className="pk-open-metric-name">{card.name}</div>
          </div>
        ))}
      </div>

      {(nca.c0BackExtrapolatedDisplay !== null || nca.zeroAnchorInserted) && (
        <p className="pk-helper-note">
          {nca.c0BackExtrapolatedDisplay !== null
            ? `IV bolus boundary: C₀ back-extrapolated to t = 0 as ${formatNumericValue(nca.c0BackExtrapolatedDisplay)} ${metrics.cMax.unit} from the first two quantifiable Observations (WinNonlin convention).`
            : `Boundary anchor: inserted (t = 0, C = 0 ${metrics.cMax.unit}) for non-bolus trapezoidal integration.`}
        </p>
      )}
    </section>
  );
}

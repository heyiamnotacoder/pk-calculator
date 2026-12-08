import { AlertTriangle, CheckCircle2, RotateCcw, ShieldAlert } from 'lucide-react';
import {
  type NcaMetricValue,
  type NcaResult,
  type TrapezoidalRule,
} from '../../pk';
import { ConnectedButtonGroup, type ConnectedButtonGroupOption } from '../components/ConnectedButtonGroup';
import { formatNumericValue } from '../format';
import {
  buildAccumulationNcaCards,
  buildMultiDoseNcaCards,
  buildSingleDoseNcaCards,
  type NcaMetricCardSpec,
} from './ncaSummaryCards';

const TRAPEZOIDAL_RULE_OPTIONS: readonly ConnectedButtonGroupOption<TrapezoidalRule>[] = [
  { value: 'linear-up-log-down', label: 'Linear-Up / Log-Down' },
  { value: 'linear', label: 'Linear Trapezoidal' },
];

export interface NcaSummaryPanelProps {
  readonly nca: NcaResult;
  readonly onChangeTrapezoidalRule?: (rule: TrapezoidalRule) => void;
  readonly onResetTerminalPhase?: () => void;
  readonly onSelectInterval?: (intervalIndex: number) => void;
  readonly onToggleSteadyStateConfirmation?: () => void;
}

function formatMetricDisplay(metric: NcaMetricValue): string {
  if (metric.display === null) {
    return '—';
  }
  return formatNumericValue(metric.display);
}

function MetricGrid({ cards }: { readonly cards: readonly NcaMetricCardSpec[] }) {
  return (
    <div className="pk-open-metrics-grid" data-count={cards.length}>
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
            {card.metric.unit && <span className="pk-open-metric-unit">{card.metric.unit}</span>}
          </div>
          <div className="pk-open-metric-name">{card.name}</div>
        </div>
      ))}
    </div>
  );
}

export function NcaSummaryPanel({
  nca,
  onChangeTrapezoidalRule,
  onResetTerminalPhase,
  onSelectInterval,
  onToggleSteadyStateConfirmation,
}: NcaSummaryPanelProps) {
  const { metrics, terminalPhase, warnings, trapezoidalRule: activeRule, multiDose } = nca;
  const cards = multiDose ? buildMultiDoseNcaCards(nca) : buildSingleDoseNcaCards(nca);
  const accumulationCards = multiDose ? buildAccumulationNcaCards(nca) : [];

  const timeUnit = metrics.tMax.unit;
  const steadyStatePill = multiDose
    ? multiDose.steadyStateStatus === 'declared-mode'
      ? { label: 'Steady State (Mode Declared)', className: 'pk-meta-pill pk-meta-pill-auto' }
      : multiDose.steadyStateStatus === 'elapsed-5-half-lives'
        ? {
            label: `Steady State Confirmed (${multiDose.elapsedHalfLives?.toFixed(1) ?? '≥ 5'} t½ ≥ 5 t½)`,
            className: 'pk-meta-pill pk-meta-pill-auto',
          }
        : multiDose.steadyStateStatus === 'user-confirmed'
          ? { label: 'Steady State (User Confirmed)', className: 'pk-meta-pill pk-meta-pill-manual' }
          : { label: 'Non-Steady-State (CLss Guarded)', className: 'pk-meta-pill pk-meta-pill-caution' }
    : null;

  const showSteadyStateToggle =
    Boolean(onToggleSteadyStateConfirmation) &&
    multiDose !== null &&
    multiDose.mode === 'dosing-history' &&
    (multiDose.steadyStateStatus === 'unconfirmed' ||
      multiDose.steadyStateStatus === 'user-confirmed');

  const sampledIntervals = multiDose?.sampledIntervals ?? [];
  const showIntervalSelector =
    Boolean(onSelectInterval) &&
    multiDose !== null &&
    multiDose.mode === 'dosing-history' &&
    sampledIntervals.length > 1;

  return (
    <section
      className="md-surface-card pk-nca-card pk-metrics-host"
      aria-label="Non-Compartmental Analysis (NCA)"
      data-testid="nca-metrics-panel"
    >
      <div className="pk-card-header pk-nca-header">
        <div>
          <h3 className="pk-card-title">
            {multiDose
              ? multiDose.mode === 'steady-state-interval'
                ? 'Steady-State Non-Compartmental Analysis (NCA)'
                : 'Multi-Dose Non-Compartmental Analysis (NCA)'
              : 'Non-Compartmental Analysis (NCA)'}
          </h3>
          <p className="pk-card-description">
            {multiDose
              ? `Dosing-interval exposure (AUC₀→τ), fluctuation (%PTF, Swing), and steady-state-guarded clearance for ${multiDose.activeInterval.label} [${formatNumericValue(multiDose.activeInterval.startTimeDisplay)}–${formatNumericValue(multiDose.activeInterval.endTimeDisplay)} ${timeUnit}, τ = ${formatNumericValue(multiDose.activeInterval.tauDisplay)} ${timeUnit}].`
              : 'Deterministic WinNonlin adjusted-R² Terminal Phase selection and trapezoidal exposure integration.'}
          </p>
        </div>

        {onChangeTrapezoidalRule && (
          <div className="pk-nca-controls">
            <ConnectedButtonGroup
              label="Trapezoidal Rule"
              options={TRAPEZOIDAL_RULE_OPTIONS}
              value={activeRule}
              onChange={onChangeTrapezoidalRule}
            />
          </div>
        )}
      </div>

      {multiDose && (
        <div className="pk-nca-interval-bar" data-testid="nca-interval-bar">
          <div className="pk-nca-interval-meta">
            <span className="pk-meta-pill pk-meta-pill-manual" data-testid="nca-active-interval-pill">
              {multiDose.activeInterval.label} [
              {formatNumericValue(multiDose.activeInterval.startTimeDisplay)}–
              {formatNumericValue(multiDose.activeInterval.endTimeDisplay)} {timeUnit}] ·{' '}
              {multiDose.activeInterval.activeObservationCount} obs
            </span>
            {steadyStatePill && (
              <span className={steadyStatePill.className} data-testid="nca-steady-state-pill">
                {steadyStatePill.label}
              </span>
            )}
          </div>

          <div className="pk-nca-interval-actions pk-no-print">
            {showIntervalSelector && onSelectInterval && (
              sampledIntervals.length <= 5 ? (
                <ConnectedButtonGroup
                  label="NCA Dosing Interval"
                  options={sampledIntervals.map((iv) => ({
                    value: String(iv.index),
                    label: iv.label,
                  }))}
                  value={String(multiDose.activeIntervalIndex)}
                  onChange={(raw) => onSelectInterval(Number(raw))}
                />
              ) : (
                <div
                  className="pk-preset-chips"
                  role="group"
                  aria-label="NCA Dosing Interval"
                >
                  {sampledIntervals.map((iv) => {
                    const selected = iv.index === multiDose.activeIntervalIndex;
                    return (
                      <button
                        key={iv.index}
                        type="button"
                        className={selected ? 'md-chip md-chip-selected' : 'md-chip'}
                        aria-pressed={selected}
                        onClick={() => onSelectInterval(iv.index)}
                      >
                        {iv.label}
                      </button>
                    );
                  })}
                </div>
              )
            )}

            {showSteadyStateToggle && onToggleSteadyStateConfirmation && (
              <button
                type="button"
                className="md-btn md-btn-outlined md-btn-sm"
                aria-pressed={multiDose.steadyStateStatus === 'user-confirmed'}
                onClick={onToggleSteadyStateConfirmation}
              >
                {multiDose.steadyStateStatus === 'user-confirmed' ? (
                  <>
                    <CheckCircle2 size={13} aria-hidden="true" />
                    Steady State Confirmed
                  </>
                ) : (
                  <>
                    <ShieldAlert size={13} aria-hidden="true" />
                    Confirm Steady State
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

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
              {formatNumericValue(terminalPhase.timeRangeDisplay[1])} {timeUnit}) · R² ={' '}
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

      <MetricGrid cards={cards} />

      {accumulationCards.length > 0 && multiDose?.accumulation && (
        <div className="pk-nca-accumulation-section" data-testid="nca-accumulation-panel">
          <div className="pk-nca-accumulation-header">
            <span className="pk-nca-accumulation-title">
              Observed Accumulation Ratios ({multiDose.activeInterval.label} vs. D1)
            </span>
            {multiDose.accumulation.doseMismatch && (
              <span className="pk-terminal-stats">
                Unadjusted ratio (interval dose differs from Dose 1)
              </span>
            )}
          </div>
          <MetricGrid cards={accumulationCards} />
        </div>
      )}

      {(nca.c0BackExtrapolatedDisplay !== null || nca.zeroAnchorInserted) && (
        <p className="pk-helper-note">
          {nca.c0BackExtrapolatedDisplay !== null
            ? `IV bolus boundary: C₀ back-extrapolated as ${formatNumericValue(nca.c0BackExtrapolatedDisplay)} ${metrics.cMax.unit} from the first two quantifiable post-dose Observations (WinNonlin convention).`
            : `Boundary anchor: inserted (C = 0 ${metrics.cMax.unit}) at interval start for non-bolus trapezoidal integration.`}
        </p>
      )}
    </section>
  );
}

import { useState, type Dispatch } from 'react';
import { ArrowRight, CheckCircle2, Syringe } from 'lucide-react';
import {
  CONCENTRATION_UNITS,
  DOSE_UNITS,
  TIME_UNITS,
  isWeightBasedDoseUnit,
  normalizeDoseToMg,
  type ConcentrationTimeProfile,
  type ConcentrationUnit,
  type DoseUnit,
  type NcaResult,
  type ProfileGateResult,
  type TimeUnit,
} from '../../pk';
import { ConcentrationTimePlot } from '../charts/ConcentrationTimePlot';
import { formatNumericValue } from '../format';
import { ObservationsPane } from './ObservationsPane';
import { type TabularImportController } from './TabularImportPanel';
import { type WorkbenchAction, type WorkbenchState } from './workbenchReducer';

export interface InputDoseStageProps {
  readonly state: WorkbenchState;
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly nca: NcaResult | null;
  readonly tabularImport: TabularImportController;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

export function InputDoseStage({
  state,
  profile,
  gate,
  nca,
  tabularImport,
  dispatch,
}: InputDoseStageProps) {
  const [syncedHoverId, setSyncedHoverId] = useState<string | null>(null);
  const requiresWeight = isWeightBasedDoseUnit(profile.units.dose);
  const primaryDose = profile.dosingEvents[0]?.amount ?? null;

  const computedTotalMassMg =
    primaryDose !== null &&
    primaryDose > 0 &&
    (!requiresWeight || (profile.bodyWeightKg !== null && profile.bodyWeightKg > 0))
      ? normalizeDoseToMg(primaryDose, profile.units.dose, profile.bodyWeightKg)
      : null;

  const primaryInputs = (
    <div className="pk-stack">
      <div className="md-surface-card">
        <div className="pk-card-header">
          <div>
            <h2 className="pk-card-title flex items-center gap-2">
              <Syringe
                size={16}
                strokeWidth={2.2}
                className="text-[var(--md-sys-color-primary)]"
                aria-hidden="true"
              />
              Profile &amp; Dose Setup
            </h2>
            <p className="pk-card-description">
              Enter Dose and explicit units. Route, infusion duration, and bioavailability are
              inferred or refined after plotting.
            </p>
          </div>
        </div>

        <div className="pk-dose-ribbon">
          <label className="md-field">
            <span className="md-field-label">Subject ID</span>
            <input
              type="text"
              className="md-input"
              value={profile.subjectId}
              onChange={(event) =>
                dispatch({ type: 'SET_SUBJECT_ID', subjectId: event.target.value })
              }
              placeholder="SUBJ-01"
            />
          </label>

          <label className="md-field">
            <span className="md-field-label">Dose</span>
            <input
              type="text"
              inputMode="decimal"
              className="md-input pk-mono-cell"
              value={state.doseInput}
              onChange={(event) => dispatch({ type: 'SET_DOSE_INPUT', raw: event.target.value })}
              placeholder="e.g. 500"
            />
          </label>

          <label className="md-field">
            <span className="md-field-label">Dose unit</span>
            <select
              className="md-select"
              value={profile.units.dose}
              onChange={(event) =>
                dispatch({
                  type: 'UPDATE_UNITS',
                  patch: { dose: event.target.value as DoseUnit },
                })
              }
            >
              {DOSE_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </label>

          <label className="md-field">
            <span className="md-field-label">Time unit</span>
            <select
              className="md-select"
              value={profile.units.time}
              onChange={(event) =>
                dispatch({
                  type: 'UPDATE_UNITS',
                  patch: { time: event.target.value as TimeUnit },
                })
              }
            >
              {TIME_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </label>

          <label className="md-field">
            <span className="md-field-label">Concentration unit</span>
            <select
              className="md-select"
              value={profile.units.concentration}
              onChange={(event) =>
                dispatch({
                  type: 'UPDATE_UNITS',
                  patch: { concentration: event.target.value as ConcentrationUnit },
                })
              }
            >
              {CONCENTRATION_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </label>
        </div>

        {requiresWeight && (
          <div className="pk-weight-callout">
            <label className="md-field">
              <span className="md-field-label">Body Weight (kg)</span>
              <input
                type="text"
                inputMode="decimal"
                className="md-input pk-mono-cell"
                value={state.bodyWeightInput}
                onChange={(event) =>
                  dispatch({ type: 'SET_BODY_WEIGHT_INPUT', raw: event.target.value })
                }
                placeholder="e.g. 70"
              />
            </label>
            <div className="pk-weight-summary">
              {computedTotalMassMg !== null
                ? `Total dose: ${formatNumericValue(computedTotalMassMg)} mg`
                : 'Required for weight-based dose'}
            </div>
          </div>
        )}

        {!requiresWeight && computedTotalMassMg !== null && (
          <p className="pk-helper-note">
            Normalized administered dose:{' '}
            <strong className="pk-mono-cell">{formatNumericValue(computedTotalMassMg)} mg</strong>
          </p>
        )}
      </div>

      <ObservationsPane
        inputMode={state.observationInputMode}
        profile={profile}
        drafts={state.drafts}
        nca={nca}
        activePresetId={state.activePresetId}
        presetLoadSeq={state.presetLoadSeq}
        tabularImport={tabularImport}
        dispatch={dispatch}
      />
    </div>
  );

  return (
    <section
      data-layout={gate.ready ? 'split' : 'centered'}
      className={gate.ready ? 'pk-input-layout pk-input-layout-split' : 'pk-input-layout'}
      aria-label="Input and Dose"
    >
      <div className="pk-stack pk-input-col" data-testid="input-dose-input-col">
        {!gate.ready && (
          <div data-testid="gate-status-banner" className="pk-gate-banner pk-gate-banner-blocked">
            <h2 className="pk-gate-title">
              Step 1: Enter Dose &amp; Concentration–Time Observations
            </h2>
            <ul className="pk-gate-list">
              {gate.issues.map((issue) => (
                <li key={issue.code}>{issue.message}</li>
              ))}
            </ul>
          </div>
        )}

        {primaryInputs}
      </div>

      {gate.ready && (
        <div
          className="pk-stack pk-sticky-pane pk-input-preview-col"
          data-testid="input-dose-preview-col"
        >
          <div data-testid="gate-status-banner" className="pk-gate-banner pk-gate-banner-ready">
            <div className="flex items-start gap-3">
              <CheckCircle2
                size={20}
                strokeWidth={2.2}
                className="mt-0.5 shrink-0 text-[var(--pk-kinetic)]"
                aria-hidden="true"
              />
              <div>
                <h2 className="pk-gate-title">Concentration–Time Profile Ready</h2>
                <p className="pk-card-description">
                  {gate.activeObservationCount} positive Observations ready for Linear and Semi-Log
                  inspection.
                </p>
              </div>
            </div>

            <button
              type="button"
              className="md-btn md-btn-filled"
              onClick={() => dispatch({ type: 'SELECT_STAGE', stage: 'plot-model-id' })}
            >
              Open Plot &amp; Model ID
              <ArrowRight size={15} strokeWidth={2.3} aria-hidden="true" />
            </button>
          </div>

          {nca && (
            <div className="md-surface-card pk-metrics-host">
              <div className="pk-open-metrics-grid" data-count={4}>
                <div className="pk-open-metric">
                  <span className="pk-open-metric-label-row">
                    <span className="pk-metric-dot pk-metric-dot-primary" aria-hidden="true" />
                    Cmax
                  </span>
                  <div className="pk-open-metric-value-row">
                    <span className="pk-open-metric-value">
                      {nca.metrics.cMax.display !== null
                        ? formatNumericValue(nca.metrics.cMax.display)
                        : '—'}
                    </span>
                    <span className="pk-open-metric-unit">{nca.metrics.cMax.unit}</span>
                  </div>
                </div>

                <div className="pk-open-metric">
                  <span className="pk-open-metric-label-row">
                    <span className="pk-metric-dot pk-metric-dot-secondary" aria-hidden="true" />
                    Tmax
                  </span>
                  <div className="pk-open-metric-value-row">
                    <span className="pk-open-metric-value">
                      {nca.metrics.tMax.display !== null
                        ? formatNumericValue(nca.metrics.tMax.display)
                        : '—'}
                    </span>
                    <span className="pk-open-metric-unit">{nca.metrics.tMax.unit}</span>
                  </div>
                </div>

                <div className="pk-open-metric">
                  <span className="pk-open-metric-label-row">
                    <span className="pk-metric-dot pk-metric-dot-terminal" aria-hidden="true" />
                    t½
                  </span>
                  <div className="pk-open-metric-value-row">
                    <span className="pk-open-metric-value">
                      {nca.metrics.halfLife.display !== null
                        ? formatNumericValue(nca.metrics.halfLife.display)
                        : '—'}
                    </span>
                    <span className="pk-open-metric-unit">{nca.metrics.halfLife.unit}</span>
                  </div>
                </div>

                <div className="pk-open-metric">
                  <span className="pk-open-metric-label-row">
                    <span className="pk-metric-dot" aria-hidden="true" />
                    AUC₀→∞
                  </span>
                  <div className="pk-open-metric-value-row">
                    <span className="pk-open-metric-value">
                      {nca.metrics.aucInf.display !== null
                        ? formatNumericValue(nca.metrics.aucInf.display)
                        : '—'}
                    </span>
                    <span className="pk-open-metric-unit">{nca.metrics.aucInf.unit}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="pk-plots-pair">
            <ConcentrationTimePlot
              profile={profile}
              scale="linear"
              compact
              terminalPhase={nca?.terminalPhase}
              interactionMode="outlier"
              syncedHoverId={syncedHoverId}
              onHoverObservation={setSyncedHoverId}
              onClickObservation={(id) => dispatch({ type: 'TOGGLE_OBSERVATION_EXCLUSION', id })}
            />
            <ConcentrationTimePlot
              profile={profile}
              scale="semi-log"
              compact
              terminalPhase={nca?.terminalPhase}
              interactionMode="outlier"
              syncedHoverId={syncedHoverId}
              onHoverObservation={setSyncedHoverId}
              onClickObservation={(id) => dispatch({ type: 'TOGGLE_OBSERVATION_EXCLUSION', id })}
            />
          </div>
        </div>
      )}
    </section>
  );
}

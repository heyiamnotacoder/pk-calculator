import { useState, type Dispatch } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import {
  type ConcentrationTimeProfile,
  type NcaResult,
  type ProfileGateResult,
} from '../../pk';
import { ConcentrationTimePlot } from '../charts/ConcentrationTimePlot';
import { formatNumericValue } from '../format';
import { DoseSetupCard } from './DoseSetupCard';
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

  const primaryInputs = (
    <div className="pk-stack">
      <DoseSetupCard state={state} profile={profile} dispatch={dispatch} />

      {gate.warnings.length > 0 && (
        <div
          data-testid="profile-warnings-banner"
          className="pk-caution-banner"
          role="status"
        >
          <AlertTriangle size={16} strokeWidth={2.2} className="shrink-0 mt-0.5" aria-hidden="true" />
          <div className="pk-caution-banner-body">
            {gate.warnings.map((warning) => (
              <p key={warning.code} className="m-0">
                {warning.message}
              </p>
            ))}
          </div>
        </div>
      )}

      <ObservationsPane
        state={state}
        profile={profile}
        nca={nca}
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
                    {nca.multiDose ? 'AUC₀→τ' : 'AUC₀→∞'}
                  </span>
                  <div className="pk-open-metric-value-row">
                    <span className="pk-open-metric-value">
                      {(nca.multiDose ? nca.metrics.aucTau.display : nca.metrics.aucInf.display) !==
                      null
                        ? formatNumericValue(
                            (nca.multiDose
                              ? nca.metrics.aucTau.display
                              : nca.metrics.aucInf.display)!,
                          )
                        : '—'}
                    </span>
                    <span className="pk-open-metric-unit">
                      {nca.multiDose ? nca.metrics.aucTau.unit : nca.metrics.aucInf.unit}
                    </span>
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
              nca={nca}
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
              nca={nca}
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

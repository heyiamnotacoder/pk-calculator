import { type Dispatch } from 'react';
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
import { ObservationInputTable } from './ObservationInputTable';
import { PresetSelector } from './PresetSelector';
import { TabularImportPanel, type TabularImportController } from './TabularImportPanel';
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
  const requiresWeight = isWeightBasedDoseUnit(profile.units.dose);
  const primaryDose = profile.dosingEvents[0]?.amount ?? null;

  const computedTotalMassMg =
    primaryDose !== null &&
    primaryDose > 0 &&
    (!requiresWeight || (profile.bodyWeightKg !== null && profile.bodyWeightKg > 0))
      ? normalizeDoseToMg(primaryDose, profile.units.dose, profile.bodyWeightKg)
      : null;

  return (
    <section className="pk-input-grid" aria-label="Input and Dose">
      <div className="pk-stack">
        <PresetSelector
          activePresetId={state.activePresetId}
          onSelectPreset={(presetId) => dispatch({ type: 'SELECT_PRESET', presetId })}
        />

        <TabularImportPanel controller={tabularImport} />

        <div className="md-surface-card">
          <div className="pk-card-header">
            <div>
              <h2 className="pk-card-title">Profile &amp; Dose Setup</h2>
              <p className="pk-card-description">
                Enter Dose and explicit units. Administration Route, infusion duration, and
                bioavailability are inferred or refined after plotting.
              </p>
            </div>
          </div>

          <div className="pk-form-grid">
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
                className="md-input"
                value={state.doseInput}
                onChange={(event) => dispatch({ type: 'SET_DOSE_INPUT', raw: event.target.value })}
                placeholder="e.g. 500"
              />
            </label>
          </div>

          <div className="pk-form-grid-3" style={{ marginTop: 14 }}>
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
                  className="md-input"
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
              <strong>{formatNumericValue(computedTotalMassMg)} mg</strong>
            </p>
          )}
        </div>

        <ObservationInputTable
          profile={profile}
          drafts={state.drafts}
          nca={nca}
          dispatch={dispatch}
        />
      </div>

      <div className="pk-stack">
        <div
          data-testid="gate-status-banner"
          className={
            gate.ready
              ? 'pk-gate-banner pk-gate-banner-ready'
              : 'pk-gate-banner pk-gate-banner-blocked'
          }
        >
          <div>
            <h2 className="pk-gate-title">
              {gate.ready
                ? 'Concentration–Time Profile Ready'
                : 'Complete Required Inputs to Unlock Plots'}
            </h2>
            {gate.ready ? (
              <p className="pk-card-description" style={{ color: 'inherit' }}>
                {gate.activeObservationCount} positive Observations ready for Linear and Semi-Log
                inspection.
              </p>
            ) : (
              <ul className="pk-gate-list">
                {gate.issues.map((issue) => (
                  <li key={issue.code}>{issue.message}</li>
                ))}
              </ul>
            )}
          </div>

          {gate.ready && (
            <button
              type="button"
              className="md-btn md-btn-filled"
              onClick={() => dispatch({ type: 'SELECT_STAGE', stage: 'plot-model-id' })}
            >
              Open Plot &amp; Model ID
            </button>
          )}
        </div>

        {gate.ready && (
          <div className="pk-plots-pair">
            <ConcentrationTimePlot
              profile={profile}
              scale="linear"
              compact
              terminalPhase={nca?.terminalPhase}
              interactionMode="outlier"
              onClickObservation={(id) => dispatch({ type: 'TOGGLE_OBSERVATION_EXCLUSION', id })}
            />
            <ConcentrationTimePlot
              profile={profile}
              scale="semi-log"
              compact
              terminalPhase={nca?.terminalPhase}
              interactionMode="outlier"
              onClickObservation={(id) => dispatch({ type: 'TOGGLE_OBSERVATION_EXCLUSION', id })}
            />
          </div>
        )}
      </div>
    </section>
  );
}

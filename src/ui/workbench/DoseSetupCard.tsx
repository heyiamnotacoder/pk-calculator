import { type Dispatch } from 'react';
import { Syringe } from 'lucide-react';
import {
  CONCENTRATION_UNITS,
  DOSE_UNITS,
  DOSING_MODES,
  DOSING_MODE_LABELS,
  TIME_UNITS,
  isWeightBasedDoseUnit,
  normalizeDoseToMg,
  type ConcentrationTimeProfile,
  type ConcentrationUnit,
  type DoseUnit,
  type DosingMode,
  type TimeUnit,
} from '../../pk';
import { ConnectedButtonGroup } from '../components/ConnectedButtonGroup';
import { formatNumericValue } from '../format';
import { DosingHistoryEditor } from './DosingHistoryEditor';
import { type WorkbenchAction, type WorkbenchState } from './workbenchReducer';

export interface DoseSetupCardProps {
  readonly state: WorkbenchState;
  readonly profile: ConcentrationTimeProfile;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

const DOSING_MODE_OPTIONS = DOSING_MODES.map((mode) => ({
  value: mode,
  label: DOSING_MODE_LABELS[mode],
}));

export function DoseSetupCard({ state, profile, dispatch }: DoseSetupCardProps) {
  const dosingMode: DosingMode = profile.dosingMode;
  const requiresWeight = isWeightBasedDoseUnit(profile.units.dose);
  const primaryDose = profile.dosingEvents[0]?.amount ?? null;

  const computedTotalMassMg =
    primaryDose !== null &&
    primaryDose > 0 &&
    (!requiresWeight || (profile.bodyWeightKg !== null && profile.bodyWeightKg > 0))
      ? normalizeDoseToMg(primaryDose, profile.units.dose, profile.bodyWeightKg)
      : null;

  const handleModeChange = (mode: DosingMode) => {
    dispatch({ type: 'SET_DOSING_MODE', mode });
  };

  return (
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

      <div className="pk-dosing-mode-bar">
        <ConnectedButtonGroup
          label="Dosing Mode"
          options={DOSING_MODE_OPTIONS}
          value={dosingMode}
          onChange={handleModeChange}
        />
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

        {dosingMode === 'single' && (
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
        )}

        {dosingMode === 'steady-state-interval' && (
          <>
            <label className="md-field">
              <span className="md-field-label">Maintenance Dose</span>
              <input
                type="text"
                inputMode="decimal"
                className="md-input pk-mono-cell"
                value={state.doseInput}
                onChange={(event) =>
                  dispatch({ type: 'SET_DOSE_INPUT', raw: event.target.value })
                }
                placeholder="e.g. 500"
              />
            </label>

            <label className="md-field">
              <span className="md-field-label">Dosing Interval τ ({profile.units.time})</span>
              <input
                type="text"
                inputMode="decimal"
                className="md-input pk-mono-cell"
                value={state.steadyStateIntervalInput}
                onChange={(event) =>
                  dispatch({ type: 'SET_STEADY_STATE_INTERVAL_INPUT', raw: event.target.value })
                }
                placeholder="e.g. 12"
              />
            </label>
          </>
        )}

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
              ? `${dosingMode === 'dosing-history' ? 'First dose' : 'Total dose'}: ${formatNumericValue(computedTotalMassMg)} mg`
              : 'Required for weight-based dose'}
          </div>
        </div>
      )}

      {dosingMode === 'single' && !requiresWeight && computedTotalMassMg !== null && (
        <p className="pk-helper-note">
          Normalized administered dose:{' '}
          <strong className="pk-mono-cell">{formatNumericValue(computedTotalMassMg)} mg</strong>
        </p>
      )}

      {dosingMode === 'steady-state-interval' && (
        <p className="pk-helper-note">
          Repeating Steady-State Interval [0, τ]. Observations must fall within [0, τ]; t = 0 is
          evaluated strictly as the pre-dose trough C(0⁻).
        </p>
      )}

      {dosingMode === 'dosing-history' && (
        <DosingHistoryEditor
          units={profile.units}
          dosingDrafts={state.dosingDrafts}
          quickRepeat={state.quickRepeat}
          dispatch={dispatch}
        />
      )}
    </div>
  );
}

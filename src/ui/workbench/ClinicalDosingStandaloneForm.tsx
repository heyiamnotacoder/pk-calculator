import { useId } from 'react';
import {
  ADMINISTRATION_ROUTES,
  ADMINISTRATION_ROUTE_LABELS,
  CONCENTRATION_UNITS,
  DOSE_UNITS,
  isWeightBasedDoseUnit,
  TIME_UNITS,
  type ConcentrationUnit,
  type DoseUnit,
  type ResolvedLinearPkParameters,
  type StandaloneParamMode,
  type StandaloneParameterResolutionResult,
  type TimeUnit,
} from '../../pk';
import { formatNumericValue } from '../format';
import {
  getStandaloneDisplayUnits,
  type ClinicalDosingAction,
  type ClinicalDosingState,
  type ClinicalDosingTextField,
} from './clinicalDosingReducer';

export interface ClinicalDosingStandaloneFormProps {
  readonly state: ClinicalDosingState;
  readonly activeParams: ResolvedLinearPkParameters | null;
  readonly resolution: StandaloneParameterResolutionResult | null;
  readonly onAction: (action: ClinicalDosingAction) => void;
}

const PARAM_MODE_OPTIONS: readonly { readonly id: StandaloneParamMode; readonly label: string }[] = [
  { id: 'cl-vd', label: 'CL & Vd' },
  { id: 'ke-vd', label: 'ke & Vd' },
  { id: 'thalf-vd', label: 't½ & Vd' },
  { id: 'cl-thalf', label: 'CL & t½' },
];

export function ClinicalDosingStandaloneForm({
  state,
  activeParams,
  resolution,
  onAction,
}: ClinicalDosingStandaloneFormProps) {
  const idPrefix = useId();
  const setField = (field: ClinicalDosingTextField, value: string) =>
    onAction({ type: 'SET_FIELD', field, value });

  const displayUnits = getStandaloneDisplayUnits(state);
  const requiresWeight = isWeightBasedDoseUnit(state.standaloneUnits.dose);

  return (
    <div className="pk-dosing-standalone-form" data-testid="clinical-dosing-standalone-form">
      <div className="pk-dosing-units-grid">
        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-time-unit`}>
            Time Unit
          </label>
          <select
            id={`${idPrefix}-time-unit`}
            className="md-select"
            value={state.standaloneUnits.time}
            onChange={(e) =>
              onAction({
                type: 'UPDATE_STANDALONE_UNITS',
                patch: { time: e.target.value as TimeUnit },
              })
            }
          >
            {TIME_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>

        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-conc-unit`}>
            Concentration
          </label>
          <select
            id={`${idPrefix}-conc-unit`}
            className="md-select"
            value={state.standaloneUnits.concentration}
            onChange={(e) =>
              onAction({
                type: 'UPDATE_STANDALONE_UNITS',
                patch: { concentration: e.target.value as ConcentrationUnit },
              })
            }
          >
            {CONCENTRATION_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>

        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-dose-unit`}>
            Dose Unit
          </label>
          <select
            id={`${idPrefix}-dose-unit`}
            className="md-select"
            value={state.standaloneUnits.dose}
            onChange={(e) =>
              onAction({
                type: 'UPDATE_STANDALONE_UNITS',
                patch: { dose: e.target.value as DoseUnit },
              })
            }
          >
            {DOSE_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      </div>

      {requiresWeight && (
        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-body-weight`}>
            Body Weight (kg)
          </label>
          <input
            id={`${idPrefix}-body-weight`}
            className="md-input"
            type="text"
            inputMode="decimal"
            placeholder="e.g., 70"
            value={state.standaloneBodyWeightInput}
            onChange={(e) => setField('standaloneBodyWeightInput', e.target.value)}
          />
        </div>
      )}

      <div className="md-field">
        <span className="md-field-label">Administration Route</span>
        <div className="md-segmented" role="group" aria-label="Standalone Administration Route">
          {ADMINISTRATION_ROUTES.map((route) => (
            <button
              key={route}
              type="button"
              className={
                state.standaloneRoute === route ? 'md-segmented-btn md-segmented-btn-active' : 'md-segmented-btn'
              }
              aria-pressed={state.standaloneRoute === route}
              onClick={() => onAction({ type: 'SET_STANDALONE_ROUTE', route })}
            >
              {ADMINISTRATION_ROUTE_LABELS[route]}
            </button>
          ))}
        </div>
      </div>

      <div className="md-field">
        <span className="md-field-label">Known PK Parameter Pair</span>
        <div className="md-segmented" role="group" aria-label="Standalone PK parameterization">
          {PARAM_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={
                state.standaloneParamMode === opt.id
                  ? 'md-segmented-btn md-segmented-btn-active'
                  : 'md-segmented-btn'
              }
              aria-pressed={state.standaloneParamMode === opt.id}
              onClick={() => onAction({ type: 'SET_STANDALONE_PARAM_MODE', paramMode: opt.id })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pk-dosing-field-grid">
        {(state.standaloneParamMode === 'cl-vd' || state.standaloneParamMode === 'cl-thalf') && (
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-cl`}>
              Clearance CL ({displayUnits.clearance.label})
            </label>
            <input
              id={`${idPrefix}-cl`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g., 2.8"
              value={state.standaloneClInput}
              onChange={(e) => setField('standaloneClInput', e.target.value)}
            />
          </div>
        )}

        {(state.standaloneParamMode === 'cl-vd' ||
          state.standaloneParamMode === 'ke-vd' ||
          state.standaloneParamMode === 'thalf-vd') && (
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-vd`}>
              Volume of Distribution Vd ({displayUnits.volume.label})
            </label>
            <input
              id={`${idPrefix}-vd`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g., 35"
              value={state.standaloneVdInput}
              onChange={(e) => setField('standaloneVdInput', e.target.value)}
            />
          </div>
        )}

        {state.standaloneParamMode === 'ke-vd' && (
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-ke`}>
              Elimination Rate ke ({displayUnits.rateConstant.label})
            </label>
            <input
              id={`${idPrefix}-ke`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g., 0.1"
              value={state.standaloneKeInput}
              onChange={(e) => setField('standaloneKeInput', e.target.value)}
            />
          </div>
        )}

        {(state.standaloneParamMode === 'thalf-vd' ||
          state.standaloneParamMode === 'cl-thalf') && (
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-thalf`}>
              Half-Life t½ ({displayUnits.halfLife.label})
            </label>
            <input
              id={`${idPrefix}-thalf`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g., 8"
              value={state.standaloneTHalfInput}
              onChange={(e) => setField('standaloneTHalfInput', e.target.value)}
            />
          </div>
        )}

        {state.standaloneRoute === 'extravascular' && (
          <>
            <div className="md-field">
              <label className="md-field-label" htmlFor={`${idPrefix}-bioavailability`}>
                Bioavailability F (0–1)
              </label>
              <input
                id={`${idPrefix}-bioavailability`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 0.8"
                value={state.standaloneBioavailabilityInput}
                onChange={(e) => setField('standaloneBioavailabilityInput', e.target.value)}
              />
            </div>
            <div className="md-field">
              <label className="md-field-label" htmlFor={`${idPrefix}-ka`}>
                Absorption Rate ka (optional, {displayUnits.rateConstant.label})
              </label>
              <input
                id={`${idPrefix}-ka`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 1.5"
                value={state.standaloneKaInput}
                onChange={(e) => setField('standaloneKaInput', e.target.value)}
              />
            </div>
          </>
        )}

        {state.standaloneRoute === 'iv-infusion' && (
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-tinf`}>
              Infusion Duration T_inf (optional, {displayUnits.time.label})
            </label>
            <input
              id={`${idPrefix}-tinf`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g., 0.5"
              value={state.standaloneInfusionDurationInput}
              onChange={(e) => setField('standaloneInfusionDurationInput', e.target.value)}
            />
          </div>
        )}
      </div>

      {activeParams && (
        <div className="pk-dosing-derived-strip" data-testid="standalone-derived-pk">
          <span>
            CL ={' '}
            <strong>
              {formatNumericValue(activeParams.displayUnits.clearance.fromBase(activeParams.clBase))}{' '}
              {activeParams.displayUnits.clearance.label}
            </strong>
          </span>
          <span>
            Vd ={' '}
            <strong>
              {formatNumericValue(activeParams.displayUnits.volume.fromBase(activeParams.vdBase))}{' '}
              {activeParams.displayUnits.volume.label}
            </strong>
          </span>
          <span>
            ke ={' '}
            <strong>
              {formatNumericValue(activeParams.displayUnits.rateConstant.fromBase(activeParams.keBase))}{' '}
              {activeParams.displayUnits.rateConstant.label}
            </strong>
          </span>
          <span>
            t½ ={' '}
            <strong>
              {formatNumericValue(activeParams.displayUnits.halfLife.fromBase(activeParams.tHalfBase))}{' '}
              {activeParams.displayUnits.halfLife.label}
            </strong>
          </span>
        </div>
      )}

      {resolution && !resolution.valid && state.mode !== 'dose-adjustment' && (
        <ul className="pk-dosing-validation-list" role="status">
          {resolution.errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

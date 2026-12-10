import { useId } from 'react';
import {
  CONCENTRATION_UNITS,
  DOSE_UNITS,
  isWeightBasedDoseUnit,
  TIME_UNITS,
  type ConcentrationUnit,
  type DoseUnit,
  type MmParameterResolutionResult,
  type MmStandaloneParamMode,
  type ResolvedMmPkParameters,
  type TimeUnit,
} from '../../../pk';
import { ConnectedButtonGroup, type ConnectedButtonGroupOption } from '../../components/ConnectedButtonGroup';
import { formatNumericValue } from '../../format';
import { ADMINISTRATION_ROUTE_OPTIONS } from '../plotModelId/modelingLabels';
import { MmStandaloneParameterInputs } from './MmStandaloneParameterInputs';
import {
  getMmStandaloneDisplayUnits,
  type ClinicalDosingAction,
  type ClinicalDosingState,
} from '../state/clinicalDosingReducer';

export interface MmClinicalDosingStandaloneFormProps {
  readonly state: ClinicalDosingState;
  readonly activeParams: ResolvedMmPkParameters | null;
  readonly resolution: MmParameterResolutionResult | null;
  readonly onAction: (action: ClinicalDosingAction) => void;
}

const MM_STANDALONE_MODE_OPTIONS: readonly ConnectedButtonGroupOption<MmStandaloneParamMode>[] = [
  { value: 'two-point', label: '2-Point Estimator (Phenytoin)' },
  { value: 'manual-vmax-km', label: 'Manual (Vmax, Km, Vd)' },
];

export function MmClinicalDosingStandaloneForm({
  state,
  activeParams,
  resolution,
  onAction,
}: MmClinicalDosingStandaloneFormProps) {
  const idPrefix = useId();
  const displayUnits = getMmStandaloneDisplayUnits(state);
  const requiresWeight = isWeightBasedDoseUnit(state.mmUnits.dose);

  return (
    <div className="pk-dosing-standalone-form" data-testid="mm-dosing-standalone-form">
      <div className="md-field">
        <span className="md-field-label">Parameter Input Method</span>
        <ConnectedButtonGroup
          label="Michaelis–Menten standalone input mode"
          options={MM_STANDALONE_MODE_OPTIONS}
          value={state.mmStandaloneMode}
          onChange={(mode) => onAction({ type: 'SET_MM_STANDALONE_MODE', mode })}
          fill
        />
      </div>

      <div className="pk-dosing-units-grid">
        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-mm-time`}>
            Time Unit
          </label>
          <select
            id={`${idPrefix}-mm-time`}
            className="md-select"
            value={state.mmUnits.time}
            onChange={(e) =>
              onAction({ type: 'UPDATE_MM_UNITS', patch: { time: e.target.value as TimeUnit } })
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
          <label className="md-field-label" htmlFor={`${idPrefix}-mm-conc`}>
            Concentration
          </label>
          <select
            id={`${idPrefix}-mm-conc`}
            className="md-select"
            value={state.mmUnits.concentration}
            onChange={(e) =>
              onAction({
                type: 'UPDATE_MM_UNITS',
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
          <label className="md-field-label" htmlFor={`${idPrefix}-mm-dose`}>
            Dose Unit
          </label>
          <select
            id={`${idPrefix}-mm-dose`}
            className="md-select"
            value={state.mmUnits.dose}
            onChange={(e) =>
              onAction({ type: 'UPDATE_MM_UNITS', patch: { dose: e.target.value as DoseUnit } })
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
          <label className="md-field-label" htmlFor={`${idPrefix}-mm-weight`}>
            Body Weight (kg)
          </label>
          <input
            id={`${idPrefix}-mm-weight`}
            className="md-input"
            type="text"
            inputMode="decimal"
            placeholder="e.g., 70"
            value={state.mmBodyWeightInput}
            onChange={(e) =>
              onAction({ type: 'SET_FIELD', field: 'mmBodyWeightInput', value: e.target.value })
            }
          />
        </div>
      )}

      <div className="md-field">
        <span className="md-field-label">Administration Route</span>
        <ConnectedButtonGroup
          label="Michaelis–Menten Administration Route"
          options={ADMINISTRATION_ROUTE_OPTIONS}
          value={state.mmRoute}
          onChange={(route) => onAction({ type: 'SET_MM_ROUTE', route })}
          fill
        />
      </div>

      <MmStandaloneParameterInputs
        idPrefix={idPrefix}
        state={state}
        displayUnits={displayUnits}
        onAction={onAction}
      />

      {activeParams && (
        <div className="pk-dosing-derived-strip" data-testid="mm-derived-params">
          <span>
            Vmax ={' '}
            <strong>
              {formatNumericValue(
                activeParams.displayUnits.dose.fromBase(activeParams.vmaxBase * 24),
              )}{' '}
              {activeParams.displayUnits.dose.label}/day
            </strong>{' '}
            ({formatNumericValue(activeParams.displayUnits.vmax.fromBase(activeParams.vmaxBase))}{' '}
            {activeParams.displayUnits.vmax.label})
          </span>
          <span>
            Km ={' '}
            <strong>
              {formatNumericValue(
                activeParams.displayUnits.concentration.fromBase(activeParams.kmBase),
              )}{' '}
              {activeParams.displayUnits.concentration.label}
            </strong>
          </span>
          {activeParams.vdBase !== null && (
            <span>
              Vd ={' '}
              <strong>
                {formatNumericValue(activeParams.displayUnits.volume.fromBase(activeParams.vdBase))}{' '}
                {activeParams.displayUnits.volume.label}
              </strong>
            </span>
          )}
        </div>
      )}

      {resolution && !resolution.valid && (
        <ul
          className="pk-dosing-validation-list pk-mm-validation-list"
          role="alert"
          data-testid="mm-param-validation-errors"
        >
          {resolution.errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

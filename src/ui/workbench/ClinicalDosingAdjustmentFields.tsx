import { useId } from 'react';
import { type DerivedDisplayUnits, type DosingRegimenStyle } from '../../pk';
import { ConnectedButtonGroup, type ConnectedButtonGroupOption } from '../components/ConnectedButtonGroup';
import {
  type ClinicalDosingAction,
  type ClinicalDosingState,
  type ClinicalDosingTextField,
} from './clinicalDosingReducer';

export interface ClinicalDosingAdjustmentFieldsProps {
  readonly state: ClinicalDosingState;
  readonly displayUnits: DerivedDisplayUnits;
  readonly effectiveStyle: DosingRegimenStyle;
  readonly isExtravascular: boolean;
  readonly hasPkParams: boolean;
  readonly onAction: (action: ClinicalDosingAction) => void;
}

const ADJUSTMENT_STYLE_OPTIONS: readonly ConnectedButtonGroupOption<DosingRegimenStyle>[] = [
  { value: 'intermittent', label: 'Intermittent Dose' },
  { value: 'continuous-infusion', label: 'Continuous IV Rate' },
];

export function ClinicalDosingAdjustmentFields({
  state,
  displayUnits,
  effectiveStyle,
  isExtravascular,
  hasPkParams,
  onAction,
}: ClinicalDosingAdjustmentFieldsProps) {
  const idPrefix = useId();
  const concUnit = displayUnits.concentration.label;
  const timeUnit = displayUnits.time.label;
  const doseUnit = displayUnits.dose.label;
  const rateUnit = `${doseUnit}/${timeUnit}`;

  const setField = (field: ClinicalDosingTextField, value: string) =>
    onAction({ type: 'SET_FIELD', field, value });

  return (
    <div className="pk-dosing-query-fields">
      {!isExtravascular && (
        <div className="md-field">
          <span className="md-field-label">Current Regimen Type</span>
          <ConnectedButtonGroup
            label="Dose adjustment regimen type"
            options={ADJUSTMENT_STYLE_OPTIONS}
            value={effectiveStyle}
            onChange={(style) => onAction({ type: 'SET_ADJUSTMENT_REGIMEN_STYLE', style })}
            fill
          />
        </div>
      )}

      <div className="pk-dosing-field-grid">
        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-current-dose`}>
            {effectiveStyle === 'continuous-infusion'
              ? `Current Infusion Rate (${rateUnit})`
              : `Current Dose D₁ (${doseUnit})`}
          </label>
          <input
            id={`${idPrefix}-current-dose`}
            className="md-input"
            type="text"
            inputMode="decimal"
            placeholder={effectiveStyle === 'continuous-infusion' ? 'e.g., 40' : 'e.g., 300'}
            value={state.currentDoseInput}
            onChange={(e) => setField('currentDoseInput', e.target.value)}
          />
        </div>

        {effectiveStyle === 'intermittent' && (
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-current-interval`}>
              Current Interval τ₁ ({timeUnit})
            </label>
            <input
              id={`${idPrefix}-current-interval`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g., 12"
              value={state.currentIntervalInput}
              onChange={(e) => setField('currentIntervalInput', e.target.value)}
            />
          </div>
        )}

        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-observed-css`}>
            Observed Steady-State C_obs ({concUnit})
          </label>
          <input
            id={`${idPrefix}-observed-css`}
            className="md-input"
            type="text"
            inputMode="decimal"
            placeholder="e.g., 10"
            value={state.observedCssInput}
            onChange={(e) => setField('observedCssInput', e.target.value)}
          />
        </div>

        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-adjust-target-css`}>
            Target Steady-State C_target ({concUnit})
          </label>
          <input
            id={`${idPrefix}-adjust-target-css`}
            className="md-input"
            type="text"
            inputMode="decimal"
            placeholder="e.g., 15"
            value={state.adjustTargetCssInput}
            onChange={(e) => setField('adjustTargetCssInput', e.target.value)}
          />
        </div>

        {effectiveStyle === 'intermittent' && (
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-target-interval`}>
              New Interval τ₂ (optional, {timeUnit})
            </label>
            <input
              id={`${idPrefix}-target-interval`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="Same as τ₁"
              value={state.targetIntervalInput}
              onChange={(e) => setField('targetIntervalInput', e.target.value)}
            />
          </div>
        )}
      </div>

      {hasPkParams && (
        <label className="pk-dosing-checkbox">
          <input
            type="checkbox"
            checked={state.includeLoadingBoost}
            onChange={() => onAction({ type: 'TOGGLE_INCLUDE_LOADING_BOOST' })}
          />
          <span>Include catch-up loading boost (ΔLD) when increasing target</span>
        </label>
      )}
    </div>
  );
}

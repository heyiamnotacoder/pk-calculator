import { useId } from 'react';
import { formatNumericValue } from '../format';
import {
  getMmStandaloneDisplayUnits,
  type ClinicalDosingAction,
  type ClinicalDosingState,
  type ClinicalDosingTextField,
} from './clinicalDosingReducer';
import { type ActiveMmClinicalDosingView } from './mmClinicalDosingViewSelector';

export interface MmClinicalDosingQueryCardProps {
  readonly state: ClinicalDosingState;
  readonly view: ActiveMmClinicalDosingView;
  readonly onAction: (action: ClinicalDosingAction) => void;
}

const MM_QUICK_INTERVALS_HOURS = [8, 12, 24] as const;

export function MmClinicalDosingQueryCard({
  state,
  view,
  onAction,
}: MmClinicalDosingQueryCardProps) {
  const idPrefix = useId();
  const { activeParams, effectiveRegimenStyle } = view;
  const displayUnits = activeParams?.displayUnits ?? getMmStandaloneDisplayUnits(state);
  const concUnit = displayUnits.concentration.label;
  const doseUnit = displayUnits.dose.label;
  const timeUnit = displayUnits.time.label;
  const isExtravascular = activeParams?.route === 'extravascular';
  const defaultPair2 = activeParams?.referencePairs ? activeParams.referencePairs[1] : null;

  const setField = (field: ClinicalDosingTextField, value: string) =>
    onAction({ type: 'SET_FIELD', field, value });

  return (
    <section
      className="md-surface-card pk-dosing-card"
      aria-label="Michaelis–Menten Target-to-Dose Query Inputs"
    >
      <div className="pk-card-header">
        <div>
          <h3 className="pk-card-title">Michaelis–Menten Target-to-Dose Query</h3>
          <p className="pk-card-description">
            Compute exact steady-state dosing rate via R = Vmax·Css / (Km + Css), signed delta,
            saturation sensitivity, and nonlinear RK4 accumulation.
          </p>
        </div>
      </div>

      <div className="pk-dosing-query-fields">
        {!isExtravascular && (
          <div className="md-field">
            <span className="md-field-label">Regimen Type</span>
            <div className="md-segmented" role="group" aria-label="Michaelis–Menten regimen type">
              <button
                type="button"
                className={
                  effectiveRegimenStyle === 'intermittent'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                aria-pressed={effectiveRegimenStyle === 'intermittent'}
                onClick={() =>
                  onAction({ type: 'SET_MM_REGIMEN_STYLE', style: 'intermittent' })
                }
              >
                Intermittent Dosing
              </button>
              <button
                type="button"
                className={
                  effectiveRegimenStyle === 'continuous-infusion'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                aria-pressed={effectiveRegimenStyle === 'continuous-infusion'}
                onClick={() =>
                  onAction({ type: 'SET_MM_REGIMEN_STYLE', style: 'continuous-infusion' })
                }
              >
                Continuous IV Infusion
              </button>
            </div>
          </div>
        )}

        <div className="pk-dosing-field-grid">
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-mm-target-css`}>
              Target Steady-State Css ({concUnit})
            </label>
            <input
              id={`${idPrefix}-mm-target-css`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g., 15"
              value={state.mmTargetCssInput}
              onChange={(e) => setField('mmTargetCssInput', e.target.value)}
            />
          </div>

          {effectiveRegimenStyle === 'intermittent' && (
            <div className="md-field">
              <label className="md-field-label" htmlFor={`${idPrefix}-mm-interval`}>
                Dosing Interval τ ({timeUnit})
              </label>
              <input
                id={`${idPrefix}-mm-interval`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 24"
                value={state.mmIntervalInput}
                onChange={(e) => setField('mmIntervalInput', e.target.value)}
              />
            </div>
          )}
        </div>

        {effectiveRegimenStyle === 'intermittent' && timeUnit === 'h' && (
          <div className="pk-dosing-quick-chips" aria-label="Quick MM dosing intervals">
            {MM_QUICK_INTERVALS_HOURS.map((hrs) => (
              <button
                key={hrs}
                type="button"
                className={
                  state.mmIntervalInput.trim() === String(hrs)
                    ? 'pk-interval-chip pk-interval-chip-active'
                    : 'pk-interval-chip'
                }
                onClick={() => setField('mmIntervalInput', String(hrs))}
              >
                q{hrs}h
              </button>
            ))}
          </div>
        )}

        <div className="pk-dosing-field-grid">
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-mm-cur-dose`}>
              Current Daily Dose (optional, {doseUnit}/day)
            </label>
            <input
              id={`${idPrefix}-mm-cur-dose`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder={
                defaultPair2
                  ? `Auto from D₂: ${formatNumericValue(defaultPair2.dailyDoseDisplay)}`
                  : 'e.g., 300 (for signed Δ)'
              }
              value={state.mmCurrentDailyDoseInput}
              onChange={(e) => setField('mmCurrentDailyDoseInput', e.target.value)}
            />
          </div>

          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-mm-cur-css`}>
              Current Css (optional, {concUnit})
            </label>
            <input
              id={`${idPrefix}-mm-cur-css`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder={
                defaultPair2
                  ? `Auto from Css₂: ${formatNumericValue(defaultPair2.cssDisplay)}`
                  : 'e.g., 10 (start of sim)'
              }
              value={state.mmCurrentCssInput}
              onChange={(e) => setField('mmCurrentCssInput', e.target.value)}
            />
          </div>
        </div>

        <div className="pk-dosing-field-grid">
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-mm-band-low`}>
              Target Band Low (optional, {concUnit})
            </label>
            <input
              id={`${idPrefix}-mm-band-low`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="Auto (−20%)"
              value={state.mmBandLowInput}
              onChange={(e) => setField('mmBandLowInput', e.target.value)}
            />
          </div>

          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-mm-band-high`}>
              Target Band High (optional, {concUnit})
            </label>
            <input
              id={`${idPrefix}-mm-band-high`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="Auto (+20%)"
              value={state.mmBandHighInput}
              onChange={(e) => setField('mmBandHighInput', e.target.value)}
            />
          </div>
        </div>

        <label className="pk-dosing-checkbox">
          <input
            type="checkbox"
            checked={state.mmIncludeLoadingDose}
            onChange={() => onAction({ type: 'TOGGLE_MM_LOADING_DOSE' })}
          />
          <span>Simulate with Loading Dose (LD) at t = 0</span>
        </label>
      </div>
    </section>
  );
}

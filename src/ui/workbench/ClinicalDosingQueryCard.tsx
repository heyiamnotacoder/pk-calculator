import { useId } from 'react';
import { getDerivedDisplayUnits } from '../../pk';
import { formatNumericValue } from '../format';
import {
  type ActiveClinicalDosingView,
  type ClinicalDosingAction,
  type ClinicalDosingState,
  type ClinicalDosingTextField,
} from './clinicalDosingReducer';

export interface ClinicalDosingQueryCardProps {
  readonly state: ClinicalDosingState;
  readonly view: ActiveClinicalDosingView;
  readonly onAction: (action: ClinicalDosingAction) => void;
}

const QUICK_INTERVALS_HOURS = [6, 8, 12, 24] as const;

export function ClinicalDosingQueryCard({
  state,
  view,
  onAction,
}: ClinicalDosingQueryCardProps) {
  const idPrefix = useId();
  const { activeParams, effectiveCssRegimenStyle, peakTroughSolution } = view;

  const displayUnits =
    activeParams?.displayUnits ??
    getDerivedDisplayUnits(state.standaloneUnits, {
      bodyWeightKg: Number(state.standaloneBodyWeightInput) || 70,
    });

  const concUnit = displayUnits.concentration.label;
  const timeUnit = displayUnits.time.label;
  const doseUnit = displayUnits.dose.label;
  const rateUnit = `${doseUnit}/${timeUnit}`;
  const isExtravascular = activeParams?.route === 'extravascular';

  const setField = (field: ClinicalDosingTextField, value: string) =>
    onAction({ type: 'SET_FIELD', field, value });

  return (
    <section className="md-surface-card pk-dosing-card" aria-label="Target-to-Dose Query Inputs">
      <div className="pk-card-header">
        <div>
          <h3 className="pk-card-title">
            {state.mode === 'target-css' && 'Target Steady-State Average (Css,avg)'}
            {state.mode === 'peak-trough' && 'Target Peak & Trough Window'}
            {state.mode === 'dose-adjustment' && 'Linear Dose Adjustment'}
          </h3>
          <p className="pk-card-description">
            {state.mode === 'target-css' &&
              'Derive Maintenance Dose (MD) or Continuous IV Infusion Rate (R₀), Loading Dose (LD), and time to steady state.'}
            {state.mode === 'peak-trough' &&
              'Derive maximum feasible interval τ_max, practical clinical interval, MD, and LD for a therapeutic window.'}
            {state.mode === 'dose-adjustment' &&
              'Scale an existing steady-state regimen proportionally from observed Css to target Css with exact signed delta.'}
          </p>
        </div>
      </div>

      {state.mode === 'target-css' && (
        <div className="pk-dosing-query-fields">
          {!isExtravascular && (
            <div className="md-field">
              <span className="md-label">Regimen Type</span>
              <div className="md-segmented" role="group" aria-label="Target Css regimen type">
                <button
                  type="button"
                  className={
                    effectiveCssRegimenStyle === 'intermittent'
                      ? 'md-seg-btn md-seg-btn-active'
                      : 'md-seg-btn'
                  }
                  aria-pressed={effectiveCssRegimenStyle === 'intermittent'}
                  onClick={() =>
                    onAction({ type: 'SET_CSS_REGIMEN_STYLE', style: 'intermittent' })
                  }
                >
                  Intermittent Dosing
                </button>
                <button
                  type="button"
                  className={
                    effectiveCssRegimenStyle === 'continuous-infusion'
                      ? 'md-seg-btn md-seg-btn-active'
                      : 'md-seg-btn'
                  }
                  aria-pressed={effectiveCssRegimenStyle === 'continuous-infusion'}
                  onClick={() =>
                    onAction({ type: 'SET_CSS_REGIMEN_STYLE', style: 'continuous-infusion' })
                  }
                >
                  Continuous IV Infusion
                </button>
              </div>
            </div>
          )}

          <div className="pk-dosing-field-grid">
            <div className="md-field">
              <label className="md-label" htmlFor={`${idPrefix}-target-css`}>
                Target Css,avg ({concUnit})
              </label>
              <input
                id={`${idPrefix}-target-css`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 12"
                value={state.targetCssInput}
                onChange={(e) => setField('targetCssInput', e.target.value)}
              />
            </div>

            {effectiveCssRegimenStyle === 'intermittent' && (
              <div className="md-field">
                <label className="md-label" htmlFor={`${idPrefix}-css-interval`}>
                  Dosing Interval τ ({timeUnit})
                </label>
                <input
                  id={`${idPrefix}-css-interval`}
                  className="md-input"
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g., 12"
                  value={state.cssIntervalInput}
                  onChange={(e) => setField('cssIntervalInput', e.target.value)}
                />
              </div>
            )}
          </div>

          {effectiveCssRegimenStyle === 'intermittent' && timeUnit === 'h' && (
            <div className="pk-dosing-quick-chips" aria-label="Quick clinical intervals">
              {QUICK_INTERVALS_HOURS.map((hrs) => (
                <button
                  key={hrs}
                  type="button"
                  className={
                    state.cssIntervalInput.trim() === String(hrs)
                      ? 'md-chip md-chip-active'
                      : 'md-chip'
                  }
                  onClick={() => setField('cssIntervalInput', String(hrs))}
                >
                  q{hrs}h
                </button>
              ))}
            </div>
          )}

          {effectiveCssRegimenStyle === 'intermittent' &&
            activeParams?.route === 'iv-infusion' && (
              <div className="md-field">
                <label className="md-label" htmlFor={`${idPrefix}-css-tinf`}>
                  Intermittent Infusion Duration T_inf (optional override, {timeUnit})
                </label>
                <input
                  id={`${idPrefix}-css-tinf`}
                  className="md-input"
                  type="text"
                  inputMode="decimal"
                  placeholder={
                    activeParams.infusionDurationBase !== null
                      ? `Linked: ${formatNumericValue(displayUnits.time.fromBase(activeParams.infusionDurationBase))} ${timeUnit}`
                      : 'e.g., 0.5'
                  }
                  value={state.cssInfusionDurationInput}
                  onChange={(e) => setField('cssInfusionDurationInput', e.target.value)}
                />
              </div>
            )}

          <label className="pk-dosing-checkbox">
            <input
              type="checkbox"
              checked={state.includeLoadingDose}
              onChange={() => onAction({ type: 'TOGGLE_INCLUDE_LOADING_DOSE' })}
            />
            <span>Simulate with Loading Dose (LD) at t = 0</span>
          </label>
        </div>
      )}

      {state.mode === 'peak-trough' && (
        <div className="pk-dosing-query-fields">
          <div className="pk-dosing-field-grid">
            <div className="md-field">
              <label className="md-label" htmlFor={`${idPrefix}-target-peak`}>
                Target Peak C_peak ({concUnit})
              </label>
              <input
                id={`${idPrefix}-target-peak`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 20"
                value={state.targetPeakInput}
                onChange={(e) => setField('targetPeakInput', e.target.value)}
              />
            </div>

            <div className="md-field">
              <label className="md-label" htmlFor={`${idPrefix}-target-trough`}>
                Target Trough C_trough ({concUnit})
              </label>
              <input
                id={`${idPrefix}-target-trough`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 10"
                value={state.targetTroughInput}
                onChange={(e) => setField('targetTroughInput', e.target.value)}
              />
            </div>
          </div>

          <div className="md-field">
            <div className="pk-post-plot-field-header">
              <label className="md-label" htmlFor={`${idPrefix}-pt-interval`}>
                Dosing Interval τ (optional override, {timeUnit})
              </label>
              {state.peakTroughIntervalInput.trim() !== '' && (
                <button
                  type="button"
                  className="md-btn md-btn-text"
                  onClick={() => setField('peakTroughIntervalInput', '')}
                >
                  Use suggested
                </button>
              )}
            </div>
            <input
              id={`${idPrefix}-pt-interval`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder={
                peakTroughSolution?.suggestedInterval
                  ? `Auto: q${formatNumericValue(peakTroughSolution.suggestedInterval.display)}${timeUnit}`
                  : 'Auto (largest practical interval ≤ τ_max)'
              }
              value={state.peakTroughIntervalInput}
              onChange={(e) => setField('peakTroughIntervalInput', e.target.value)}
            />
          </div>

          {activeParams?.route === 'iv-infusion' && (
            <div className="md-field">
              <label className="md-label" htmlFor={`${idPrefix}-pt-tinf`}>
                Infusion Duration T_inf (optional override, {timeUnit})
              </label>
              <input
                id={`${idPrefix}-pt-tinf`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder={
                  activeParams.infusionDurationBase !== null
                    ? `Linked: ${formatNumericValue(displayUnits.time.fromBase(activeParams.infusionDurationBase))} ${timeUnit}`
                    : 'e.g., 0.5'
                }
                value={state.peakTroughInfusionDurationInput}
                onChange={(e) => setField('peakTroughInfusionDurationInput', e.target.value)}
              />
            </div>
          )}

          <label className="pk-dosing-checkbox">
            <input
              type="checkbox"
              checked={state.includeLoadingDose}
              onChange={() => onAction({ type: 'TOGGLE_INCLUDE_LOADING_DOSE' })}
            />
            <span>Simulate with Loading Dose (LD) at t = 0</span>
          </label>
        </div>
      )}

      {state.mode === 'dose-adjustment' && (
        <div className="pk-dosing-query-fields">
          <div className="md-field">
            <span className="md-label">Current Regimen Type</span>
            <div className="md-segmented" role="group" aria-label="Dose adjustment regimen type">
              <button
                type="button"
                className={
                  state.adjustmentRegimenStyle === 'intermittent'
                    ? 'md-seg-btn md-seg-btn-active'
                    : 'md-seg-btn'
                }
                aria-pressed={state.adjustmentRegimenStyle === 'intermittent'}
                onClick={() =>
                  onAction({ type: 'SET_ADJUSTMENT_REGIMEN_STYLE', style: 'intermittent' })
                }
              >
                Intermittent Dose
              </button>
              <button
                type="button"
                className={
                  state.adjustmentRegimenStyle === 'continuous-infusion'
                    ? 'md-seg-btn md-seg-btn-active'
                    : 'md-seg-btn'
                }
                aria-pressed={state.adjustmentRegimenStyle === 'continuous-infusion'}
                onClick={() =>
                  onAction({ type: 'SET_ADJUSTMENT_REGIMEN_STYLE', style: 'continuous-infusion' })
                }
              >
                Continuous IV Rate
              </button>
            </div>
          </div>

          <div className="pk-dosing-field-grid">
            <div className="md-field">
              <label className="md-label" htmlFor={`${idPrefix}-current-dose`}>
                {state.adjustmentRegimenStyle === 'continuous-infusion'
                  ? `Current Infusion Rate (${rateUnit})`
                  : `Current Dose D₁ (${doseUnit})`}
              </label>
              <input
                id={`${idPrefix}-current-dose`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder={state.adjustmentRegimenStyle === 'continuous-infusion' ? 'e.g., 40' : 'e.g., 300'}
                value={state.currentDoseInput}
                onChange={(e) => setField('currentDoseInput', e.target.value)}
              />
            </div>

            {state.adjustmentRegimenStyle === 'intermittent' && (
              <div className="md-field">
                <label className="md-label" htmlFor={`${idPrefix}-current-interval`}>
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
              <label className="md-label" htmlFor={`${idPrefix}-observed-css`}>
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
              <label className="md-label" htmlFor={`${idPrefix}-adjust-target-css`}>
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

            {state.adjustmentRegimenStyle === 'intermittent' && (
              <div className="md-field">
                <label className="md-label" htmlFor={`${idPrefix}-target-interval`}>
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

          {activeParams && (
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
      )}
    </section>
  );
}

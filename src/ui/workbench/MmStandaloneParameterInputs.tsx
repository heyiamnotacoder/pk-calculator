import {
  type DerivedDisplayUnits,
} from '../../pk';
import {
  type ClinicalDosingAction,
  type ClinicalDosingState,
  type ClinicalDosingTextField,
} from './clinicalDosingReducer';

export interface MmStandaloneParameterInputsProps {
  readonly idPrefix: string;
  readonly state: ClinicalDosingState;
  readonly displayUnits: DerivedDisplayUnits;
  readonly onAction: (action: ClinicalDosingAction) => void;
}

export function MmStandaloneParameterInputs({
  idPrefix,
  state,
  displayUnits,
  onAction,
}: MmStandaloneParameterInputsProps) {
  const setField = (field: ClinicalDosingTextField, value: string) =>
    onAction({ type: 'SET_FIELD', field, value });

  const doseUnit = displayUnits.dose.label;
  const concUnit = displayUnits.concentration.label;
  const volUnit = displayUnits.volume.label;

  return (
    <>
      {state.mmStandaloneMode === 'two-point' ? (
        <div className="pk-mm-pairs-stack" data-testid="mm-two-point-inputs">
          <div className="pk-dosing-field-grid">
            <div className="md-field">
              <label className="md-field-label" htmlFor={`${idPrefix}-dose1`}>
                Regimen 1 Daily Dose D₁ ({doseUnit}/day)
              </label>
              <input
                id={`${idPrefix}-dose1`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 300"
                value={state.mmDose1Input}
                onChange={(e) => setField('mmDose1Input', e.target.value)}
              />
            </div>

            <div className="md-field">
              <label className="md-field-label" htmlFor={`${idPrefix}-css1`}>
                Steady-State Css₁ ({concUnit})
              </label>
              <input
                id={`${idPrefix}-css1`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 8"
                value={state.mmCss1Input}
                onChange={(e) => setField('mmCss1Input', e.target.value)}
              />
            </div>
          </div>

          <div className="pk-dosing-field-grid">
            <div className="md-field">
              <label className="md-field-label" htmlFor={`${idPrefix}-dose2`}>
                Regimen 2 Daily Dose D₂ ({doseUnit}/day)
              </label>
              <input
                id={`${idPrefix}-dose2`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 400"
                value={state.mmDose2Input}
                onChange={(e) => setField('mmDose2Input', e.target.value)}
              />
            </div>

            <div className="md-field">
              <label className="md-field-label" htmlFor={`${idPrefix}-css2`}>
                Steady-State Css₂ ({concUnit})
              </label>
              <input
                id={`${idPrefix}-css2`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 20"
                value={state.mmCss2Input}
                onChange={(e) => setField('mmCss2Input', e.target.value)}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="pk-mm-pairs-stack" data-testid="mm-manual-inputs">
          <div className="md-field">
            <span className="md-field-label">Vmax Input Unit</span>
            <div className="md-segmented" role="group" aria-label="Vmax input period">
              <button
                type="button"
                className={
                  state.mmVmaxPeriod === 'day'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                aria-pressed={state.mmVmaxPeriod === 'day'}
                onClick={() => onAction({ type: 'SET_MM_VMAX_PERIOD', period: 'day' })}
              >
                {doseUnit}/day
              </button>
              <button
                type="button"
                className={
                  state.mmVmaxPeriod === 'time-unit'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                aria-pressed={state.mmVmaxPeriod === 'time-unit'}
                onClick={() => onAction({ type: 'SET_MM_VMAX_PERIOD', period: 'time-unit' })}
              >
                {displayUnits.vmax.label}
              </button>
            </div>
          </div>

          <div className="pk-dosing-field-grid">
            <div className="md-field">
              <label className="md-field-label" htmlFor={`${idPrefix}-vmax`}>
                Maximum Rate Vmax (
                {state.mmVmaxPeriod === 'day' ? `${doseUnit}/day` : displayUnits.vmax.label})
              </label>
              <input
                id={`${idPrefix}-vmax`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder={state.mmVmaxPeriod === 'day' ? 'e.g., 500' : 'e.g., 20.8'}
                value={state.mmVmaxInput}
                onChange={(e) => setField('mmVmaxInput', e.target.value)}
              />
            </div>

            <div className="md-field">
              <label className="md-field-label" htmlFor={`${idPrefix}-km`}>
                Michaelis Constant Km ({concUnit})
              </label>
              <input
                id={`${idPrefix}-km`}
                className="md-input"
                type="text"
                inputMode="decimal"
                placeholder="e.g., 4"
                value={state.mmKmInput}
                onChange={(e) => setField('mmKmInput', e.target.value)}
              />
            </div>
          </div>
        </div>
      )}

      <div className="pk-dosing-field-grid">
        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-mm-salt`}>
            Salt Factor S (0–1)
          </label>
          <input
            id={`${idPrefix}-mm-salt`}
            className="md-input"
            type="text"
            inputMode="decimal"
            placeholder="1.0 (Na phenytoin = 0.92)"
            value={state.mmSaltFactorInput}
            onChange={(e) => setField('mmSaltFactorInput', e.target.value)}
          />
          <div className="pk-dosing-quick-chips" aria-label="Quick salt factor presets">
            <button
              type="button"
              className={
                state.mmSaltFactorInput.trim() === '1'
                  ? 'pk-interval-chip pk-interval-chip-active'
                  : 'pk-interval-chip'
              }
              onClick={() => setField('mmSaltFactorInput', '1')}
            >
              S = 1.0 (Free Acid)
            </button>
            <button
              type="button"
              className={
                state.mmSaltFactorInput.trim() === '0.92'
                  ? 'pk-interval-chip pk-interval-chip-active'
                  : 'pk-interval-chip'
              }
              onClick={() => setField('mmSaltFactorInput', '0.92')}
            >
              S = 0.92 (Na Phenytoin)
            </button>
          </div>
        </div>

        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-mm-vd`}>
            Volume of Distribution Vd (optional, {volUnit})
          </label>
          <input
            id={`${idPrefix}-mm-vd`}
            className="md-input"
            type="text"
            inputMode="decimal"
            placeholder="e.g., 45 (for t₉₀% & RK4 plot)"
            value={state.mmVdInput}
            onChange={(e) => setField('mmVdInput', e.target.value)}
          />
          {volUnit === 'L' && (
            <div className="pk-dosing-quick-chips">
              <button
                type="button"
                className={
                  state.mmVdInput.trim() === '45'
                    ? 'pk-interval-chip pk-interval-chip-active'
                    : 'pk-interval-chip'
                }
                onClick={() => setField('mmVdInput', '45')}
              >
                45 L (Adult Phenytoin)
              </button>
            </div>
          )}
        </div>
      </div>

      {state.mmRoute === 'extravascular' && (
        <div className="pk-dosing-field-grid">
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-mm-f`}>
              Bioavailability F (0–1)
            </label>
            <input
              id={`${idPrefix}-mm-f`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g., 1"
              value={state.mmBioavailabilityInput}
              onChange={(e) => setField('mmBioavailabilityInput', e.target.value)}
            />
          </div>
          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-mm-ka`}>
              Absorption Rate ka (optional, {displayUnits.rateConstant.label})
            </label>
            <input
              id={`${idPrefix}-mm-ka`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="e.g., 0.6"
              value={state.mmKaInput}
              onChange={(e) => setField('mmKaInput', e.target.value)}
            />
          </div>
        </div>
      )}

      {state.mmRoute === 'iv-infusion' && (
        <div className="md-field">
          <label className="md-field-label" htmlFor={`${idPrefix}-mm-tinf`}>
            Infusion Duration T_inf (optional, {displayUnits.time.label})
          </label>
          <input
            id={`${idPrefix}-mm-tinf`}
            className="md-input"
            type="text"
            inputMode="decimal"
            placeholder="e.g., 1"
            value={state.mmInfusionDurationInput}
            onChange={(e) => setField('mmInfusionDurationInput', e.target.value)}
          />
        </div>
      )}
    </>
  );
}

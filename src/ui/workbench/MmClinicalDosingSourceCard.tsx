import { useId } from 'react';
import { ADMINISTRATION_ROUTE_LABELS } from '../../pk';
import { formatNumericValue } from '../format';
import { MmClinicalDosingStandaloneForm } from './MmClinicalDosingStandaloneForm';
import {
  type ClinicalDosingAction,
  type ClinicalDosingState,
} from './clinicalDosingReducer';
import { type ActiveMmClinicalDosingView } from './mmClinicalDosingViewSelector';

export interface MmClinicalDosingSourceCardProps {
  readonly state: ClinicalDosingState;
  readonly view: ActiveMmClinicalDosingView;
  readonly onAction: (action: ClinicalDosingAction) => void;
  readonly onGoToInputStage: () => void;
}

export function MmClinicalDosingSourceCard({
  state,
  view,
  onAction,
  onGoToInputStage,
}: MmClinicalDosingSourceCardProps) {
  const idPrefix = useId();
  const { effectiveSource, linkedExtraction, standaloneResolution, activeParams, linkedSaltError } =
    view;

  return (
    <section
      className="md-surface-card pk-dosing-card"
      aria-label="Michaelis–Menten Parameters Source"
    >
      <div className="pk-card-header">
        <div>
          <h3 className="pk-card-title">Michaelis–Menten PK Source</h3>
          <p className="pk-card-description">
            Link fitted (Vmax, Km, Vd) from a Non-Linear Elimination profile, or estimate directly
            from 2 steady-state (Dose, Css) pairs or manual parameters.
          </p>
        </div>
      </div>

      <div className="md-segmented" role="group" aria-label="Michaelis–Menten parameter source mode">
        <button
          type="button"
          className={
            effectiveSource === 'linked'
              ? 'md-segmented-btn md-segmented-btn-active'
              : 'md-segmented-btn'
          }
          aria-pressed={effectiveSource === 'linked'}
          onClick={() => onAction({ type: 'SET_MM_SOURCE_PREFERENCE', source: 'linked' })}
        >
          Linked to Fitted Profile
        </button>
        <button
          type="button"
          className={
            effectiveSource === 'standalone'
              ? 'md-segmented-btn md-segmented-btn-active'
              : 'md-segmented-btn'
          }
          aria-pressed={effectiveSource === 'standalone'}
          onClick={() => onAction({ type: 'SET_MM_SOURCE_PREFERENCE', source: 'standalone' })}
        >
          Standalone (2-Point / Manual)
        </button>
      </div>

      {effectiveSource === 'linked' && linkedExtraction.status === 'ready' && linkedExtraction.params && (
        <div className="pk-dosing-linked-summary" data-testid="mm-dosing-linked-summary">
          <div className="pk-dosing-source-banner">
            <span className="pk-meta-pill">{linkedExtraction.params.sourceLabel}</span>
            <span className="pk-meta-pill">
              {ADMINISTRATION_ROUTE_LABELS[linkedExtraction.params.route]}
            </span>
            {linkedExtraction.params.apparentParameters && (
              <span className="pk-meta-pill">Apparent (Vmax/F, Vd/F)</span>
            )}
          </div>

          <div className="pk-dosing-param-chips">
            <div className="pk-dosing-param-chip">
              <span>{linkedExtraction.params.apparentParameters ? 'Vmax/F' : 'Vmax'}</span>
              <strong>
                {formatNumericValue(
                  linkedExtraction.params.displayUnits.vmax.fromBase(
                    linkedExtraction.params.vmaxBase,
                  ),
                )}{' '}
                {linkedExtraction.params.displayUnits.vmax.label}
              </strong>
            </div>
            <div className="pk-dosing-param-chip">
              <span>Daily Vmax</span>
              <strong>
                {formatNumericValue(
                  linkedExtraction.params.displayUnits.dose.fromBase(
                    linkedExtraction.params.vmaxBase * 24,
                  ),
                )}{' '}
                {linkedExtraction.params.displayUnits.dose.label}/day
              </strong>
            </div>
            <div className="pk-dosing-param-chip">
              <span>Km</span>
              <strong>
                {formatNumericValue(
                  linkedExtraction.params.displayUnits.concentration.fromBase(
                    linkedExtraction.params.kmBase,
                  ),
                )}{' '}
                {linkedExtraction.params.displayUnits.concentration.label}
              </strong>
            </div>
            {linkedExtraction.params.vdBase !== null && (
              <div className="pk-dosing-param-chip">
                <span>{linkedExtraction.params.apparentParameters ? 'Vd/F' : 'Vd'}</span>
                <strong>
                  {formatNumericValue(
                    linkedExtraction.params.displayUnits.volume.fromBase(
                      linkedExtraction.params.vdBase,
                    ),
                  )}{' '}
                  {linkedExtraction.params.displayUnits.volume.label}
                </strong>
              </div>
            )}
          </div>

          <div className="md-field">
            <label className="md-field-label" htmlFor={`${idPrefix}-linked-salt`}>
              Salt Factor S (optional, default 1.0)
            </label>
            <input
              id={`${idPrefix}-linked-salt`}
              className="md-input"
              type="text"
              inputMode="decimal"
              placeholder="1.0 (Na phenytoin = 0.92)"
              value={state.mmSaltFactorInput}
              onChange={(e) =>
                onAction({ type: 'SET_FIELD', field: 'mmSaltFactorInput', value: e.target.value })
              }
            />
            {linkedSaltError && (
              <p className="pk-dosing-validation-inline" role="alert">
                {linkedSaltError}
              </p>
            )}
          </div>
        </div>
      )}

      {effectiveSource === 'linked' && linkedExtraction.status !== 'ready' && (
        <div className="pk-dosing-empty-link" role="status" data-testid="mm-dosing-link-notice">
          <p className="pk-card-description">{linkedExtraction.message}</p>
          <div className="pk-dosing-inline-actions">
            <button
              type="button"
              className="md-btn md-btn-filled"
              onClick={() => onAction({ type: 'SET_MM_SOURCE_PREFERENCE', source: 'standalone' })}
            >
              Use Standalone (2-Point / Manual)
            </button>
            <button type="button" className="md-btn md-btn-outlined" onClick={onGoToInputStage}>
              Go to Input &amp; Dose
            </button>
          </div>
        </div>
      )}

      {effectiveSource === 'standalone' && (
        <MmClinicalDosingStandaloneForm
          state={state}
          activeParams={activeParams}
          resolution={standaloneResolution}
          onAction={onAction}
        />
      )}
    </section>
  );
}

import { ADMINISTRATION_ROUTE_LABELS } from '../../pk';
import { formatNumericValue } from '../format';
import { ClinicalDosingStandaloneForm } from './ClinicalDosingStandaloneForm';
import {
  type ClinicalDosingAction,
  type ClinicalDosingState,
} from './clinicalDosingReducer';
import { type ActiveClinicalDosingView } from './clinicalDosingViewSelector';

export interface ClinicalDosingPkSourceCardProps {
  readonly state: ClinicalDosingState;
  readonly view: ActiveClinicalDosingView;
  readonly onAction: (action: ClinicalDosingAction) => void;
  readonly onGoToInputStage: () => void;
}

export function ClinicalDosingPkSourceCard({
  state,
  view,
  onAction,
  onGoToInputStage,
}: ClinicalDosingPkSourceCardProps) {
  const { effectiveSource, linkedExtraction, standaloneResolution, activeParams } = view;

  return (
    <section
      className="md-surface-card pk-dosing-card"
      aria-label="Pharmacokinetic Parameters Source"
    >
      <div className="pk-card-header">
        <div>
          <h3 className="pk-card-title">PK Parameter Source</h3>
          <p className="pk-card-description">
            Auto-populate from the active fitted Concentration–Time Profile or enter known linear PK
            parameters standalone.
          </p>
        </div>
      </div>

      <div className="md-segmented" role="group" aria-label="Parameter source mode">
        <button
          type="button"
          className={
            effectiveSource === 'linked'
              ? 'md-segmented-btn md-segmented-btn-active'
              : 'md-segmented-btn'
          }
          aria-pressed={effectiveSource === 'linked'}
          onClick={() => onAction({ type: 'SET_SOURCE_PREFERENCE', source: 'linked' })}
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
          onClick={() => onAction({ type: 'SET_SOURCE_PREFERENCE', source: 'standalone' })}
        >
          Standalone (Manual PK)
        </button>
      </div>

      {effectiveSource === 'linked' && linkedExtraction.status === 'ready' && activeParams && (
        <div className="pk-dosing-linked-summary" data-testid="clinical-dosing-linked-summary">
          <div className="pk-dosing-source-banner">
            <span className="pk-meta-pill">{activeParams.sourceLabel}</span>
            <span className="pk-meta-pill">
              {ADMINISTRATION_ROUTE_LABELS[activeParams.route]}
            </span>
            {activeParams.apparentParameters && (
              <span className="pk-meta-pill">Apparent (CL/F, Vd/F)</span>
            )}
          </div>

          <div className="pk-dosing-param-chips">
            <div className="pk-dosing-param-chip">
              <span>{activeParams.apparentParameters ? 'CL/F' : 'CL'}</span>
              <strong>
                {formatNumericValue(
                  activeParams.displayUnits.clearance.fromBase(activeParams.clBase),
                )}{' '}
                {activeParams.displayUnits.clearance.label}
              </strong>
            </div>
            <div className="pk-dosing-param-chip">
              <span>{activeParams.apparentParameters ? 'Vd/F' : 'Vd'}</span>
              <strong>
                {formatNumericValue(activeParams.displayUnits.volume.fromBase(activeParams.vdBase))}{' '}
                {activeParams.displayUnits.volume.label}
              </strong>
            </div>
            <div className="pk-dosing-param-chip">
              <span>ke</span>
              <strong>
                {formatNumericValue(
                  activeParams.displayUnits.rateConstant.fromBase(activeParams.keBase),
                )}{' '}
                {activeParams.displayUnits.rateConstant.label}
              </strong>
            </div>
            <div className="pk-dosing-param-chip">
              <span>t½</span>
              <strong>
                {formatNumericValue(
                  activeParams.displayUnits.halfLife.fromBase(activeParams.tHalfBase),
                )}{' '}
                {activeParams.displayUnits.halfLife.label}
              </strong>
            </div>
            {activeParams.route === 'extravascular' && !activeParams.apparentParameters && (
              <div className="pk-dosing-param-chip">
                <span>F</span>
                <strong>{formatNumericValue(activeParams.bioavailability)}</strong>
              </div>
            )}
            {activeParams.infusionDurationBase !== null && (
              <div className="pk-dosing-param-chip">
                <span>T_inf</span>
                <strong>
                  {formatNumericValue(
                    activeParams.displayUnits.time.fromBase(activeParams.infusionDurationBase),
                  )}{' '}
                  {activeParams.displayUnits.time.label}
                </strong>
              </div>
            )}
            {activeParams.kaBase !== null && (
              <div className="pk-dosing-param-chip">
                <span>ka</span>
                <strong>
                  {formatNumericValue(
                    activeParams.displayUnits.rateConstant.fromBase(activeParams.kaBase),
                  )}{' '}
                  {activeParams.displayUnits.rateConstant.label}
                </strong>
              </div>
            )}
          </div>
        </div>
      )}

      {effectiveSource === 'linked' && linkedExtraction.status === 'non-linear-profile' && (
        <div
          className="pk-nonlinear-banner"
          role="alert"
          data-testid="clinical-dosing-nonlinear-guardrail"
        >
          <div className="pk-nonlinear-banner-header">
            <span className="pk-meta-pill pk-meta-pill-warn">Non-Linear Elimination Detected</span>
            <strong className="pk-nonlinear-banner-title">
              Linear Target-to-Dose Blocked for {linkedExtraction.sourceModelLabel}
            </strong>
          </div>
          <p className="pk-nonlinear-banner-body">{linkedExtraction.message}</p>
          <div className="pk-dosing-inline-actions">
            <button
              type="button"
              className="md-btn md-btn-filled"
              onClick={() => onAction({ type: 'SET_MODE', mode: 'michaelis-menten' })}
            >
              Open Michaelis–Menten Dosing
            </button>
            <button
              type="button"
              className="md-btn md-btn-outlined"
              onClick={() => onAction({ type: 'SET_SOURCE_PREFERENCE', source: 'standalone' })}
            >
              Switch to Standalone Linear PK
            </button>
          </div>
        </div>
      )}

      {effectiveSource === 'linked' &&
        (linkedExtraction.status === 'no-profile' || linkedExtraction.status === 'unfitted') && (
          <div className="pk-dosing-empty-link" role="status">
            <p className="pk-card-description">{linkedExtraction.message}</p>
            <div className="pk-dosing-inline-actions">
              <button
                type="button"
                className="md-btn md-btn-filled"
                onClick={() => onAction({ type: 'SET_SOURCE_PREFERENCE', source: 'standalone' })}
              >
                Use Standalone (Manual PK)
              </button>
              <button type="button" className="md-btn md-btn-outlined" onClick={onGoToInputStage}>
                Go to Input &amp; Dose
              </button>
            </div>
          </div>
        )}

      {effectiveSource === 'standalone' && (
        <ClinicalDosingStandaloneForm
          state={state}
          activeParams={activeParams}
          resolution={standaloneResolution}
          onAction={onAction}
        />
      )}
    </section>
  );
}

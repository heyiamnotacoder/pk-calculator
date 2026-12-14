import { ADMINISTRATION_ROUTE_LABELS, getTerminalApproximationPk } from '../../../pk';
import { ConnectedButtonGroup } from '../../components/ConnectedButtonGroup';
import { formatNumericValue } from '../../format';
import { ClinicalDosingStandaloneForm } from './ClinicalDosingStandaloneForm';
import { LINEAR_SOURCE_OPTIONS } from './dosingLabels';
import {
  type ClinicalDosingAction,
  type ClinicalDosingState,
} from '../state/clinicalDosingReducer';
import { type ActiveClinicalDosingView } from '../state/clinicalDosingViewSelector';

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
  const activePk = activeParams ? getTerminalApproximationPk(activeParams) : null;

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

      <ConnectedButtonGroup
        label="Parameter source mode"
        options={LINEAR_SOURCE_OPTIONS}
        value={effectiveSource}
        onChange={(source) => onAction({ type: 'SET_SOURCE_PREFERENCE', source })}
        fill
      />

      {effectiveSource === 'linked' && linkedExtraction.status === 'ready' && activeParams && activePk && (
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
                  activeParams.displayUnits.clearance.fromBase(activePk.clBase),
                )}{' '}
                {activeParams.displayUnits.clearance.label}
              </strong>
            </div>
            <div className="pk-dosing-param-chip">
              <span>{activeParams.apparentParameters ? 'Vd/F' : 'Vd'}</span>
              <strong>
                {formatNumericValue(activeParams.displayUnits.volume.fromBase(activePk.vdBase))}{' '}
                {activeParams.displayUnits.volume.label}
              </strong>
            </div>
            <div className="pk-dosing-param-chip">
              <span>ke</span>
              <strong>
                {formatNumericValue(
                  activeParams.displayUnits.rateConstant.fromBase(activePk.keBase),
                )}{' '}
                {activeParams.displayUnits.rateConstant.label}
              </strong>
            </div>
            <div className="pk-dosing-param-chip">
              <span>t½</span>
              <strong>
                {formatNumericValue(
                  activeParams.displayUnits.halfLife.fromBase(activePk.tHalfBase),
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

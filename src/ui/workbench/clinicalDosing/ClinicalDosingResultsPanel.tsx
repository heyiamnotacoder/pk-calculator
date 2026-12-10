import {
  CLINICAL_DOSING_DISCLAIMER,
  type LinearDosingWarning,
} from '../../../pk';
import { RegimenPreviewPlot } from '../../charts/RegimenPreviewPlot';
import { formatNumericValue } from '../../format';
import { DerivationTracePanel } from '../derivationTrace/DerivationTracePanel';
import { type ClinicalDosingState } from '../state/clinicalDosingReducer';
import { type ActiveClinicalDosingView } from '../state/clinicalDosingViewSelector';

export interface ClinicalDosingResultsPanelProps {
  readonly state: ClinicalDosingState;
  readonly view: ActiveClinicalDosingView;
}

function WarningStack({ warnings }: { readonly warnings: readonly LinearDosingWarning[] }) {
  if (warnings.length === 0) {
    return null;
  }
  return (
    <div className="pk-dosing-warning-stack">
      {warnings.map((w, idx) => (
        <div
          key={`${w.code}-${idx}`}
          role={w.severity === 'error' ? 'alert' : 'status'}
          className={`pk-dosing-notice pk-dosing-notice-${w.severity}`}
          data-testid={`dosing-warning-${w.code}`}
        >
          {w.message}
        </div>
      ))}
    </div>
  );
}

export function ClinicalDosingResultsPanel({ state, view }: ClinicalDosingResultsPanelProps) {
  const { cssSolution, peakTroughSolution, adjustmentSolution, simulation } = view;

  const activeSolution =
    state.mode === 'target-css'
      ? cssSolution
      : state.mode === 'peak-trough'
        ? peakTroughSolution
        : adjustmentSolution;

  const assumptions = activeSolution?.assumptions ?? [
    'Linear, dose-proportional first-order elimination (CL and Vd remain constant across the targeted concentration range).',
    'Time-invariant pharmacokinetic parameters and full steady-state adherence (≥ 4–5 half-lives for steady-state levels).',
  ];

  const warnings = activeSolution?.warnings ?? [];
  const errors = activeSolution?.errors ?? [];

  return (
    <div className="pk-stack" data-testid="clinical-dosing-results">
      <section className="md-surface-card pk-dosing-card" aria-label="Target-to-Dose Recommendation">
        <div className="pk-card-header">
          <div>
            <h3 className="pk-card-title">Recommended Linear Regimen</h3>
            <p className="pk-card-description">
              Deterministic Target-to-Dose calculation derived from the active linear PK parameters.
            </p>
          </div>
        </div>

        <WarningStack warnings={warnings} />

        {errors.length > 0 && (
          <ul className="pk-dosing-validation-list" role="status">
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        )}

        {/* Target Css,avg Results */}
        {state.mode === 'target-css' && cssSolution?.status === 'ok' && (
          <div className="pk-dosing-metrics-grid" data-testid="target-css-output">
            {cssSolution.regimenStyle === 'continuous-infusion' && cssSolution.infusionRate ? (
              <div className="pk-dosing-hero-tile pk-dosing-hero-primary">
                <span className="pk-dosing-hero-label">Continuous IV Infusion Rate (R₀)</span>
                <strong className="pk-dosing-hero-value">
                  {formatNumericValue(cssSolution.infusionRate.display)}{' '}
                  {cssSolution.infusionRate.unit}
                </strong>
                {cssSolution.dailyDose && (
                  <span className="pk-dosing-hero-sub">
                    ≈ {formatNumericValue(cssSolution.dailyDose.display)}{' '}
                    {cssSolution.dailyDose.unit}
                  </span>
                )}
              </div>
            ) : (
              cssSolution.maintenanceDose &&
              cssSolution.interval && (
                <div className="pk-dosing-hero-tile pk-dosing-hero-primary">
                  <span className="pk-dosing-hero-label">Maintenance Dose (MD)</span>
                  <strong className="pk-dosing-hero-value">
                    {formatNumericValue(cssSolution.maintenanceDose.display)}{' '}
                    {cssSolution.maintenanceDose.unit} q
                    {formatNumericValue(cssSolution.interval.display)}
                    {cssSolution.interval.unit}
                  </strong>
                  {cssSolution.dailyDose && (
                    <span className="pk-dosing-hero-sub">
                      Daily total: {formatNumericValue(cssSolution.dailyDose.display)}{' '}
                      {cssSolution.dailyDose.unit}
                    </span>
                  )}
                </div>
              )
            )}

            {cssSolution.loadingDose && (
              <div className="pk-dosing-hero-tile">
                <span className="pk-dosing-hero-label">Optional Loading Dose (LD)</span>
                <strong className="pk-dosing-hero-value">
                  {formatNumericValue(cssSolution.loadingDose.display)}{' '}
                  {cssSolution.loadingDose.unit}
                </strong>
                <span className="pk-dosing-hero-sub">
                  {cssSolution.regimenStyle === 'continuous-infusion'
                    ? 'LD = Vd × Css'
                    : 'LD = MD / (1 − e^(−ke·τ))'}
                </span>
              </div>
            )}

            {cssSolution.timeToSteadyStateMin && cssSolution.timeToSteadyStateMax && (
              <div className="pk-dosing-hero-tile">
                <span className="pk-dosing-hero-label">Time to Steady State (4–5 t½)</span>
                <strong className="pk-dosing-hero-value">
                  {formatNumericValue(cssSolution.timeToSteadyStateMin.display)}–
                  {formatNumericValue(cssSolution.timeToSteadyStateMax.display)}{' '}
                  {cssSolution.timeToSteadyStateMin.unit}
                </strong>
                <span className="pk-dosing-hero-sub">93.8%–96.9% of steady state</span>
              </div>
            )}

            {cssSolution.regimenStyle === 'intermittent' &&
              cssSolution.predictedSteadyStatePeak &&
              cssSolution.predictedSteadyStateTrough && (
                <div className="pk-dosing-hero-tile">
                  <span className="pk-dosing-hero-label">Predicted SS Peak / Trough</span>
                  <strong className="pk-dosing-hero-value">
                    {formatNumericValue(cssSolution.predictedSteadyStatePeak.display)} /{' '}
                    {formatNumericValue(cssSolution.predictedSteadyStateTrough.display)}{' '}
                    {cssSolution.predictedSteadyStatePeak.unit}
                  </strong>
                  {cssSolution.accumulationFactor !== null && (
                    <span className="pk-dosing-hero-sub">
                      Accumulation ratio R = {formatNumericValue(cssSolution.accumulationFactor)}×
                    </span>
                  )}
                </div>
              )}
          </div>
        )}

        {/* Peak & Trough Window Results */}
        {state.mode === 'peak-trough' &&
          peakTroughSolution &&
          (peakTroughSolution.status === 'ok' || peakTroughSolution.tauMax !== null) && (
            <div className="pk-dosing-metrics-grid" data-testid="peak-trough-output">
              {peakTroughSolution.status === 'ok' &&
                peakTroughSolution.maintenanceDose &&
                peakTroughSolution.selectedInterval && (
                  <div className="pk-dosing-hero-tile pk-dosing-hero-primary">
                    <span className="pk-dosing-hero-label">
                      Maintenance Dose (MD){' '}
                      {peakTroughSolution.usingSuggestedInterval ? '· Suggested τ' : '· Custom τ'}
                    </span>
                    <strong className="pk-dosing-hero-value">
                      {formatNumericValue(peakTroughSolution.maintenanceDose.display)}{' '}
                      {peakTroughSolution.maintenanceDose.unit} q
                      {formatNumericValue(peakTroughSolution.selectedInterval.display)}
                      {peakTroughSolution.selectedInterval.unit}
                    </strong>
                    {peakTroughSolution.maintenanceDoseMin &&
                      peakTroughSolution.maintenanceDoseMax && (
                        <span className="pk-dosing-hero-sub">
                          Feasible MD range:{' '}
                          {formatNumericValue(peakTroughSolution.maintenanceDoseMin.display)}–
                          {formatNumericValue(peakTroughSolution.maintenanceDoseMax.display)}{' '}
                          {peakTroughSolution.maintenanceDose.unit}
                        </span>
                      )}
                  </div>
                )}

              {peakTroughSolution.status === 'ok' && peakTroughSolution.loadingDose && (
                <div className="pk-dosing-hero-tile">
                  <span className="pk-dosing-hero-label">Loading Dose (LD)</span>
                  <strong className="pk-dosing-hero-value">
                    {formatNumericValue(peakTroughSolution.loadingDose.display)}{' '}
                    {peakTroughSolution.loadingDose.unit}
                  </strong>
                  <span className="pk-dosing-hero-sub">Achieves target peak on dose 1</span>
                </div>
              )}

              {peakTroughSolution.tauMax && (
                <div className="pk-dosing-hero-tile">
                  <span className="pk-dosing-hero-label">Max Feasible Interval (τ_max)</span>
                  <strong className="pk-dosing-hero-value">
                    {formatNumericValue(peakTroughSolution.tauMax.display)}{' '}
                    {peakTroughSolution.tauMax.unit}
                  </strong>
                  <span className="pk-dosing-hero-sub">
                    {peakTroughSolution.suggestedInterval
                      ? `Practical suggestion: q${formatNumericValue(peakTroughSolution.suggestedInterval.display)}${peakTroughSolution.suggestedInterval.unit}`
                      : 'Shorter than q1h — consider continuous infusion'}
                  </span>
                </div>
              )}

              {peakTroughSolution.status === 'ok' &&
                peakTroughSolution.predictedSteadyStatePeak &&
                peakTroughSolution.predictedSteadyStateTrough && (
                  <div className="pk-dosing-hero-tile">
                    <span className="pk-dosing-hero-label">Predicted SS Peak / Trough</span>
                    <strong className="pk-dosing-hero-value">
                      {formatNumericValue(peakTroughSolution.predictedSteadyStatePeak.display)} /{' '}
                      {formatNumericValue(peakTroughSolution.predictedSteadyStateTrough.display)}{' '}
                      {peakTroughSolution.predictedSteadyStatePeak.unit}
                    </strong>
                    {peakTroughSolution.timeToSteadyStateMin &&
                      peakTroughSolution.timeToSteadyStateMax && (
                        <span className="pk-dosing-hero-sub">
                          SS in{' '}
                          {formatNumericValue(peakTroughSolution.timeToSteadyStateMin.display)}–
                          {formatNumericValue(peakTroughSolution.timeToSteadyStateMax.display)}{' '}
                          {peakTroughSolution.timeToSteadyStateMin.unit}
                        </span>
                      )}
                  </div>
                )}
            </div>
          )}

        {/* Dose Adjustment Results */}
        {state.mode === 'dose-adjustment' && adjustmentSolution?.status === 'ok' && (
          <div className="pk-dosing-metrics-grid" data-testid="dose-adjustment-output">
            <div className="pk-dosing-hero-tile pk-dosing-hero-primary">
              <span className="pk-dosing-hero-label">New Adjusted Regimen</span>
              <strong className="pk-dosing-hero-value">
                {adjustmentSolution.formattedNewRegimen}
              </strong>
              {adjustmentSolution.formattedSignedDelta && adjustmentSolution.percentChange !== null && (
                <span
                  className={
                    adjustmentSolution.signedDelta && adjustmentSolution.signedDelta.display < 0
                      ? 'pk-dosing-delta-pill pk-dosing-delta-down'
                      : 'pk-dosing-delta-pill pk-dosing-delta-up'
                  }
                  data-testid="dose-adjustment-signed-delta"
                >
                  Δ {adjustmentSolution.formattedSignedDelta} (
                  {adjustmentSolution.percentChange >= 0 ? '+' : ''}
                  {formatNumericValue(adjustmentSolution.percentChange)}%)
                </span>
              )}
            </div>

            {adjustmentSolution.impliedClearance && (
              <div className="pk-dosing-hero-tile">
                <span className="pk-dosing-hero-label">Implied Patient Clearance</span>
                <strong className="pk-dosing-hero-value">
                  {formatNumericValue(adjustmentSolution.impliedClearance.display)}{' '}
                  {adjustmentSolution.impliedClearance.unit}
                </strong>
                <span className="pk-dosing-hero-sub">From C_obs at steady state</span>
              </div>
            )}

            {adjustmentSolution.catchUpLoadingBoost && (
              <div className="pk-dosing-hero-tile">
                <span className="pk-dosing-hero-label">Optional Catch-Up Boost (ΔLD)</span>
                <strong className="pk-dosing-hero-value">
                  +{formatNumericValue(adjustmentSolution.catchUpLoadingBoost.display)}{' '}
                  {adjustmentSolution.catchUpLoadingBoost.unit}
                </strong>
                <span className="pk-dosing-hero-sub">Step up immediately to C_target</span>
              </div>
            )}

            {adjustmentSolution.washoutHoldTime && (
              <div className="pk-dosing-hero-tile">
                <span className="pk-dosing-hero-label">Estimated Hold / Washout Time</span>
                <strong className="pk-dosing-hero-value">
                  {formatNumericValue(adjustmentSolution.washoutHoldTime.display)}{' '}
                  {adjustmentSolution.washoutHoldTime.unit}
                </strong>
                <span className="pk-dosing-hero-sub">Time for C_obs to decay to C_target</span>
              </div>
            )}

            {adjustmentSolution.timeToSteadyStateMin && adjustmentSolution.timeToSteadyStateMax && (
              <div className="pk-dosing-hero-tile">
                <span className="pk-dosing-hero-label">Time to New Steady State</span>
                <strong className="pk-dosing-hero-value">
                  {formatNumericValue(adjustmentSolution.timeToSteadyStateMin.display)}–
                  {formatNumericValue(adjustmentSolution.timeToSteadyStateMax.display)}{' '}
                  {adjustmentSolution.timeToSteadyStateMin.unit}
                </strong>
                <span className="pk-dosing-hero-sub">4–5 implied half-lives</span>
              </div>
            )}
          </div>
        )}

        {!activeSolution && (
          <p className="pk-card-description">
            Provide linear pharmacokinetic parameters and target concentration(s) to compute a
            dosage recommendation and preview the multi-dose curve.
          </p>
        )}
      </section>

      {simulation ? (
        <RegimenPreviewPlot simulation={simulation} />
      ) : (
        <section className="md-surface-card pk-dosing-plot-empty" aria-label="Regimen Preview Plot">
          <h3 className="pk-card-title">Regimen Preview Plot</h3>
          <p className="pk-card-description">
            Enter valid linear PK parameters and a feasible concentration target to simulate the
            multi-dose concentration–time curve against your target line or therapeutic window.
          </p>
        </section>
      )}

      {activeSolution && activeSolution.derivationTrace.sections.length > 0 && (
        <DerivationTracePanel
          title="Clinical Dosing Derivation Trace (Show Your Work)"
          description="Step-by-step symbolic and numerically substituted equations behind the active linear Target-to-Dose recommendation."
          sections={activeSolution.derivationTrace.sections}
          testId="clinical-dosing-derivation-trace"
        />
      )}

      <section
        className="md-surface-card pk-dosing-assumptions-card"
        aria-label="Linearity and Steady-State Assumptions"
        data-testid="clinical-dosing-assumptions"
      >
        <h3 className="pk-card-title">Linearity &amp; Steady-State Assumptions</h3>
        <ul className="pk-dosing-assumptions-list">
          {assumptions.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>

        <div
          className="pk-dosing-disclaimer"
          role="note"
          data-testid="clinical-dosing-disclaimer"
        >
          <strong>Educational &amp; Decision-Support Disclaimer: </strong>
          {CLINICAL_DOSING_DISCLAIMER}
        </div>
      </section>
    </div>
  );
}

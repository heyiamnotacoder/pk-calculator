import {
  CLINICAL_DOSING_DISCLAIMER,
  getMmSaturationRiskTier,
  type MmDosingWarning,
} from '../../../pk';
import { RegimenPreviewPlot } from '../../charts/RegimenPreviewPlot';
import { formatNumericValue } from '../../format';
import { DerivationTracePanel } from '../derivationTrace/DerivationTracePanel';
import { type ActiveMmClinicalDosingView } from '../state/mmClinicalDosingViewSelector';

export interface MmClinicalDosingResultsPanelProps {
  readonly view: ActiveMmClinicalDosingView;
}

function MmWarningStack({ warnings }: { readonly warnings: readonly MmDosingWarning[] }) {
  if (warnings.length === 0) {
    return null;
  }
  return (
    <div className="pk-dosing-warning-stack">
      {warnings.map((w, idx) => (
        <div
          key={`${w.code}-${idx}`}
          role={w.severity === 'error' || w.severity === 'warning' ? 'alert' : 'status'}
          className={`pk-dosing-notice pk-dosing-notice-${w.severity}`}
          data-testid={`mm-dosing-warning-${w.code}`}
        >
          {w.message}
        </div>
      ))}
    </div>
  );
}

export function MmClinicalDosingResultsPanel({ view }: MmClinicalDosingResultsPanelProps) {
  const { solution, simulation } = view;
  const warnings = solution?.warnings ?? [];
  const errors = solution?.errors ?? [];
  const assumptions = solution?.assumptions ?? [
    'Capacity-limited 1-compartment Michaelis–Menten elimination: R = Vmax·Css / (Km + Css).',
    'Steady-state concentration rises disproportionately faster than dose as R approaches Vmax.',
  ];

  return (
    <div className="pk-stack" data-testid="mm-clinical-dosing-results">
      <section
        className="md-surface-card pk-dosing-card"
        aria-label="Michaelis–Menten Target-to-Dose Recommendation"
      >
        <div className="pk-card-header">
          <div>
            <h3 className="pk-card-title">Recommended Michaelis–Menten Regimen</h3>
            <p className="pk-card-description">
              Capacity-limited Target-to-Dose recommendation with disproportionate-jump sensitivity
              and saturation guardrails.
            </p>
          </div>
        </div>

        <MmWarningStack warnings={warnings} />

        {errors.length > 0 && (
          <ul className="pk-dosing-validation-list" role="status">
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        )}

        {solution?.status === 'ok' &&
          solution.requiredDailyDose &&
          solution.requiredActiveRate &&
          solution.sensitivity && (
            <>
              <div className="pk-dosing-metrics-grid" data-testid="mm-target-dose-output">
                <div className="pk-dosing-hero-tile pk-dosing-hero-primary">
                  <span className="pk-dosing-hero-label">Exact Required Daily Dose</span>
                  <strong className="pk-dosing-hero-value">
                    {formatNumericValue(solution.requiredDailyDose.display)}{' '}
                    {solution.requiredDailyDose.unit}
                  </strong>
                  {solution.formattedRegimen && (
                    <span className="pk-dosing-hero-sub">
                      Schedule: {solution.formattedRegimen}
                    </span>
                  )}
                  {solution.formattedSignedDelta && solution.dosePercentChange !== null && (
                    <span
                      className={
                        solution.signedDeltaDailyDose && solution.signedDeltaDailyDose.display < 0
                          ? 'pk-dosing-delta-pill pk-dosing-delta-down'
                          : 'pk-dosing-delta-pill pk-dosing-delta-up'
                      }
                      data-testid="mm-signed-delta"
                    >
                      Δ {solution.formattedSignedDelta} (
                      {solution.dosePercentChange >= 0 ? '+' : ''}
                      {formatNumericValue(solution.dosePercentChange)}%)
                    </span>
                  )}
                </div>

                {solution.practicalDailyDose && (
                  <div className="pk-dosing-hero-tile">
                    <span className="pk-dosing-hero-label">Practical Daily Dose</span>
                    <strong className="pk-dosing-hero-value">
                      {formatNumericValue(solution.practicalDailyDose.display)}{' '}
                      {solution.practicalDailyDose.unit}
                    </strong>
                    <span className="pk-dosing-hero-sub">
                      {solution.practicalPredictedCss
                        ? `Predicted Css: ${formatNumericValue(solution.practicalPredictedCss.display)} ${solution.practicalPredictedCss.unit}`
                        : 'Exceeds Vmax — do not round up'}
                    </span>
                  </div>
                )}

                <div className="pk-dosing-hero-tile">
                  <span className="pk-dosing-hero-label">Required Active Dosing Rate (R)</span>
                  <strong className="pk-dosing-hero-value">
                    {formatNumericValue(solution.requiredActiveRate.display)}{' '}
                    {solution.requiredActiveRate.unit}
                  </strong>
                  {solution.requiredActiveDailyRate && (
                    <span className="pk-dosing-hero-sub">
                      {formatNumericValue(solution.requiredActiveDailyRate.display)}{' '}
                      {solution.requiredActiveDailyRate.unit} active
                      {solution.saltFactor < 1 || solution.bioavailability < 1
                        ? ` (S = ${formatNumericValue(solution.saltFactor)}, F = ${formatNumericValue(solution.bioavailability)})`
                        : ''}
                    </span>
                  )}
                </div>

                <div className="pk-dosing-hero-tile">
                  <span className="pk-dosing-hero-label">Time to 90% Steady State (t₉₀%)</span>
                  {solution.timeTo90PercentSteadyState ? (
                    <>
                      <strong className="pk-dosing-hero-value" data-testid="mm-t90-value">
                        {formatNumericValue(solution.timeTo90PercentSteadyState.display)}{' '}
                        {solution.timeTo90PercentSteadyState.unit}
                      </strong>
                      {solution.timeTo90PercentSteadyStateDays !== null && (
                        <span className="pk-dosing-hero-sub">
                          ≈ {formatNumericValue(solution.timeTo90PercentSteadyStateDays)} days
                          (nonlinear kinetics)
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <strong className="pk-dosing-hero-value">Vd required</strong>
                      <span className="pk-dosing-hero-sub">
                        Enter Vd to compute t₉₀% &amp; RK4 curve
                      </span>
                    </>
                  )}
                </div>

                {solution.loadingDose && (
                  <div className="pk-dosing-hero-tile">
                    <span className="pk-dosing-hero-label">Optional Loading Dose (LD)</span>
                    <strong className="pk-dosing-hero-value">
                      {formatNumericValue(solution.loadingDose.display)}{' '}
                      {solution.loadingDose.unit}
                    </strong>
                    <span className="pk-dosing-hero-sub">
                      LD = Vd × (C_target − C₀) / (S × F)
                    </span>
                  </div>
                )}
              </div>

              <div
                className="pk-mm-sensitivity-card"
                data-testid="mm-sensitivity-card"
                role="region"
                aria-label="Nonlinear Saturation Sensitivity"
              >
                <div className="pk-mm-sensitivity-header">
                  <strong>Disproportionate-Jump Sensitivity</strong>
                  <span
                    className={
                      getMmSaturationRiskTier(solution.sensitivity) === 'extreme'
                        ? 'pk-meta-pill pk-meta-pill-danger'
                        : getMmSaturationRiskTier(solution.sensitivity) === 'high'
                          ? 'pk-meta-pill pk-meta-pill-warn'
                          : 'pk-meta-pill'
                    }
                  >
                    {solution.sensitivity.saturationPercent.toFixed(1)}% of Vmax ·{' '}
                    {solution.sensitivity.localElasticity.toFixed(2)}× local elasticity
                  </span>
                </div>
                <p className="pk-mm-sensitivity-line">{solution.sensitivity.probeSummary}</p>
                {solution.sensitivity.actualSummary && (
                  <p className="pk-mm-sensitivity-line pk-mm-sensitivity-actual">
                    Regimen change: {solution.sensitivity.actualSummary}
                  </p>
                )}
              </div>
            </>
          )}

        {!solution && (
          <p className="pk-card-description">
            Provide valid Michaelis–Menten parameters (linked Concentration–Time Profile, 2
            steady-state pairs, or manual Vmax &amp; Km) and a target Css to compute the nonlinear
            dosing regimen.
          </p>
        )}
      </section>

      {simulation ? (
        <RegimenPreviewPlot
          simulation={simulation}
          title="Regimen Preview Plot (RK4 Non-Linear Accumulation)"
        />
      ) : (
        <section className="md-surface-card pk-dosing-plot-empty" aria-label="Regimen Preview Plot">
          <h3 className="pk-card-title">Regimen Preview Plot (RK4 Non-Linear Accumulation)</h3>
          <p className="pk-card-description">
            Enter valid Michaelis–Menten parameters (including Vd) and a target steady-state
            concentration to simulate multi-dose nonlinear accumulation via RK4 against the target
            concentration band.
          </p>
        </section>
      )}

      {solution && solution.derivationTrace.sections.length > 0 && (
        <DerivationTracePanel
          title="Michaelis–Menten Derivation Trace (Show Your Work)"
          description="Step-by-step symbolic and numerically substituted capacity-limited equations, saturation sensitivity, and nonlinear t₉₀% timing."
          sections={solution.derivationTrace.sections}
          testId="mm-dosing-derivation-trace"
        />
      )}

      <section
        className="md-surface-card pk-dosing-assumptions-card"
        aria-label="Non-Linear Kinetics Assumptions"
        data-testid="clinical-dosing-assumptions"
      >
        <h3 className="pk-card-title">Non-Linear Kinetics &amp; Steady-State Assumptions</h3>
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

import {
  formatCvPercent,
  getFlipFlopInequalityLabel,
  getOrderedParameters,
  isCandidateFlipFlop,
  isCandidateLagTime,
  isCandidateMichaelisMenten,
  isHighUncertaintyParameter,
  type ModelCandidateResult,
  type TimeUnit,
  type WeightingScheme,
} from '../../../pk';
import { CompartmentalModelSchematic } from '../../charts/CompartmentalModelSchematic';
import { formatNumericValue } from '../../format';
import { WEIGHTING_SCHEME_LABELS } from '../plotModelId/modelingLabels';

export interface CompartmentalParametersPanelProps {
  readonly candidate: ModelCandidateResult | null;
  readonly weightingScheme: WeightingScheme;
  readonly isManualOverride: boolean;
  readonly timeUnit?: TimeUnit;
}

function formatConfidenceInterval(ci: readonly [number, number] | null): string {
  if (!ci) {
    return '—';
  }
  return `[${formatNumericValue(ci[0])}, ${formatNumericValue(ci[1])}]`;
}

export function CompartmentalParametersPanel({
  candidate,
  weightingScheme,
  isManualOverride,
  timeUnit,
}: CompartmentalParametersPanelProps) {
  const orderedParams = getOrderedParameters(candidate);
  if (!candidate || candidate.status !== 'fitted' || orderedParams.length === 0) {
    return null;
  }

  const activeParams = orderedParams.filter((param) => param.display !== null);
  const isMichaelisMenten = isCandidateMichaelisMenten(candidate);

  return (
    <section
      className="md-surface-card"
      aria-label="Compartmental Parameters"
      data-testid="compartmental-parameters-panel"
    >
      <div className="pk-card-header">
        <div>
          <h3 className="pk-card-title">Compartmental Parameters — {candidate.label}</h3>
          <p className="pk-card-description">
            Stage 2 weighted Levenberg–Marquardt estimates ({WEIGHTING_SCHEME_LABELS[weightingScheme]}{' '}
            weighting, df = {candidate.metrics?.degreesOfFreedom ?? '—'}) with Jacobian SE, %CV, and
            Student-t 95% confidence intervals.
          </p>
        </div>
        <div className="pk-param-pills">
          <span
            className={
              isManualOverride
                ? 'pk-meta-pill pk-meta-pill-manual'
                : 'pk-meta-pill pk-meta-pill-auto'
            }
          >
            {isManualOverride ? 'Manual Model Override' : 'Auto-Recommended'}
          </span>
          <span
            className={
              candidate.identifiable
                ? 'pk-meta-pill pk-meta-pill-auto'
                : 'pk-meta-pill pk-meta-pill-warn'
            }
          >
            {candidate.identifiable ? 'Identifiable' : 'Identifiability Warning'}
          </span>
          {candidate.apparentParameters && (
            <span className="pk-meta-pill pk-meta-pill-manual">Apparent (F unknown)</span>
          )}
          {isMichaelisMenten && (
            <span className="pk-meta-pill pk-meta-pill-warn">Capacity-Limited (MM)</span>
          )}
          {isCandidateLagTime(candidate) && (
            <span className="pk-meta-pill pk-meta-pill-auto" data-testid="lag-time-model-pill">
              +t_lag
            </span>
          )}
          {isCandidateFlipFlop(candidate) && (
            <span className="pk-meta-pill pk-meta-pill-warn">
              Flip-Flop ({getFlipFlopInequalityLabel(candidate.modelId)})
            </span>
          )}
        </div>
      </div>

      {isMichaelisMenten && (
        <div className="pk-mm-params-note" role="status" data-testid="mm-params-note">
          <strong>Concentration-Dependent Elimination:</strong> Linear clearance (CL) and
          elimination half-life (t½) vary continuously with plasma concentration (CL(C) = Vmax /
          (Km + C)) and are omitted as constants.
        </div>
      )}

      {candidate.warnings.length > 0 && (
        <div className="pk-model-warnings" role="status" data-testid="model-warnings">
          {candidate.warnings.map((warning) => (
            <p key={warning.code} className="pk-nca-warning-item">
              {warning.message}
            </p>
          ))}
        </div>
      )}

      <CompartmentalModelSchematic candidate={candidate} timeUnit={timeUnit} />

      <h4 className="pk-param-table-subheading">Numerical Parameter Estimates</h4>

      <div className="pk-table-wrap">
        <table className="pk-obs-table" aria-label="Compartmental parameters">
          <thead>
            <tr>
              <th scope="col">Parameter</th>
              <th scope="col">Estimate</th>
              <th scope="col">Unit</th>
              <th scope="col">SE</th>
              <th scope="col">%CV</th>
              <th scope="col">95% CI</th>
            </tr>
          </thead>
          <tbody>
            {activeParams.map((param) => {
              const highUncertainty = isHighUncertaintyParameter(param);
              return (
                <tr
                  key={param.key}
                  data-testid={`comp-param-${param.key}`}
                  className={highUncertainty ? 'pk-param-row-warning' : undefined}
                >
                  <td>
                    <span className="pk-param-symbol">{param.symbol}</span>{' '}
                    <span className="pk-param-name">{param.name}</span>
                  </td>
                  <td className="pk-mono-cell">
                    {param.display !== null ? formatNumericValue(param.display) : '—'}
                  </td>
                  <td className="pk-mono-cell">{param.unit}</td>
                  <td className="pk-mono-cell">
                    {param.seDisplay !== null ? formatNumericValue(param.seDisplay) : '—'}
                  </td>
                  <td className="pk-mono-cell">
                    <span className={highUncertainty ? 'pk-cv-high-warning' : undefined}>
                      {formatCvPercent(param.cvPercent)}
                    </span>
                  </td>
                  <td className="pk-mono-cell">{formatConfidenceInterval(param.ci95Display)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

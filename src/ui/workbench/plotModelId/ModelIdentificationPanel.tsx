import { type Dispatch } from 'react';
import {
  deriveNonLinearEliminationAlert,
  hasPeeledFeathering,
  isCandidateFlipFlop,
  isManualModelOverride,
  selectActiveFeathering,
  type ModelCandidateResult,
  type ModelIdentificationResult,
  type SemiLogCurvatureDiagnostic,
  type StructuralModelId,
} from '../../../pk';
import { ConnectedButtonGroup } from '../../components/ConnectedButtonGroup';
import { formatNumericValue } from '../../format';
import { WEIGHTING_SCHEME_OPTIONS } from '../modelingLabels';
import { NonLinearEliminationBanner } from './NonLinearEliminationBanner';
import { type WorkbenchAction } from '../state/workbenchReducer';

export interface ModelIdentificationPanelProps {
  readonly modeling: ModelIdentificationResult;
  readonly activeCandidate: ModelCandidateResult | null;
  readonly modelOverride: StructuralModelId | null;
  readonly showFeatheringOverlay: boolean;
  readonly concUnit: string;
  readonly rateUnit: string;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

function formatCriterion(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return value.toFixed(2);
}

function formatWeightedSse(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  if (value === 0) {
    return '0';
  }
  if (Math.abs(value) < 1e-3 || Math.abs(value) >= 1e4) {
    return value.toExponential(3);
  }
  return formatNumericValue(value);
}

function formatRunsSummary(candidate: ModelCandidateResult): string {
  const runs = candidate.runsTest;
  if (!runs) {
    return '—';
  }
  if (runs.status === 'noiseless') {
    return 'Exact (0 res)';
  }
  if (runs.status === 'systematic-bias') {
    return `Bias (${runs.runs} runs, p=${runs.pValue?.toFixed(3)})`;
  }
  if (runs.status === 'pass') {
    return `Pass (${runs.runs}/${runs.expectedRuns?.toFixed(1)})`;
  }
  return `N/A (${runs.runs})`;
}

function getCurvatureBadgeLabel(curvature: SemiLogCurvatureDiagnostic): string {
  switch (curvature.classification) {
    case 'convex':
      return 'Convex (Non-Linear Elimination)';
    case 'concave':
      return 'Concave (Multi-Compartment Signal)';
    case 'linear':
      return 'Linear (Monoexponential)';
    case 'insufficient':
      return 'Insufficient Decay Points';
  }
}

function getCurvaturePillClass(curvature: SemiLogCurvatureDiagnostic): string {
  if (curvature.classification === 'convex') {
    return 'pk-meta-pill pk-meta-pill-warn';
  }
  if (curvature.classification === 'concave' || curvature.classification === 'linear') {
    return 'pk-meta-pill pk-meta-pill-auto';
  }
  return 'pk-meta-pill pk-meta-pill-manual';
}

export function ModelIdentificationPanel({
  modeling,
  activeCandidate,
  modelOverride,
  showFeatheringOverlay,
  concUnit,
  rateUnit,
  dispatch,
}: ModelIdentificationPanelProps) {
  const isManualOverride = isManualModelOverride(modeling, activeCandidate, modelOverride);

  const feathering = selectActiveFeathering(modeling, activeCandidate) ?? modeling.feathering;
  const isAbsorptionFeathering = feathering.status === 'valid-absorption';
  const isDoubleFeathering = feathering.status === 'valid-2comp-absorption';
  const isTriExpFeathering = feathering.status === 'valid-3comp';
  const isFlipFlop = isCandidateFlipFlop(activeCandidate);
  const nonLinearAlert = deriveNonLinearEliminationAlert(modeling);

  return (
    <section
      className="md-surface-card"
      aria-label="Model Identification"
      data-testid="model-identification-panel"
    >
      <div className="pk-card-header pk-nca-header">
        <div>
          <h3 className="pk-card-title">Model Identification &amp; Two-Stage Fitting</h3>
          <p className="pk-card-description">
            Stage 1 Feathering → Stage 2 weighted Levenberg–Marquardt ranked by AICc across{' '}
            {modeling.observationCount} positive Observations.
          </p>
        </div>

        <div className="pk-nca-controls">
          <ConnectedButtonGroup
            label="Weighting Scheme"
            options={WEIGHTING_SCHEME_OPTIONS}
            value={modeling.weightingScheme}
            onChange={(weightingScheme) =>
              dispatch({ type: 'SET_WEIGHTING_SCHEME', weightingScheme })
            }
          />

          <button
            type="button"
            aria-pressed={showFeatheringOverlay}
            className={
              showFeatheringOverlay
                ? 'md-btn md-btn-tonal pk-feather-toggle-active'
                : 'md-btn md-btn-outlined'
            }
            onClick={() => dispatch({ type: 'TOGGLE_FEATHERING_OVERLAY' })}
          >
            Feathering Overlay
          </button>

          {isManualOverride && (
            <button
              type="button"
              className="md-btn md-btn-text"
              onClick={() => dispatch({ type: 'SET_MODEL_OVERRIDE', modelId: null })}
            >
              Reset Model to Auto
            </button>
          )}
        </div>
      </div>

      <NonLinearEliminationBanner alert={nonLinearAlert} />

      <div className="pk-terminal-bar" data-testid="curvature-diagnostic-bar">
        <div className="pk-terminal-bar-meta">
          <span className={getCurvaturePillClass(modeling.curvature)}>
            Semi-Log Curvature: {getCurvatureBadgeLabel(modeling.curvature)}
          </span>
          <span className="pk-terminal-stats">{modeling.curvature.summary}</span>
        </div>
      </div>

      <div className="pk-terminal-bar" data-testid="feathering-summary-bar">
        <div className="pk-terminal-bar-meta">
          <span
            className={
              hasPeeledFeathering(feathering)
                ? 'pk-meta-pill pk-meta-pill-auto'
                : 'pk-meta-pill pk-meta-pill-manual'
            }
          >
            Stage 1 {feathering.steadyStateIntervalHours ? 'Steady-State ' : ''}Feathering:{' '}
            {feathering.status === 'valid-3comp'
              ? 'Double Peeled (γ → β → α)'
              : feathering.status === 'valid-2comp-absorption'
                ? 'Double Peeled (α & ka)'
                : feathering.status === 'valid-2comp'
                  ? 'Biexponential Peeled'
                  : feathering.status === 'valid-absorption'
                    ? 'Absorption Peeled'
                    : feathering.status === 'terminal-only'
                      ? 'Terminal Line Only'
                      : 'Unavailable'}
          </span>

          {feathering.terminalLineDisplay && (
            <span className="pk-terminal-stats">
              {isTriExpFeathering
                ? `Terminal (γ): C = ${formatNumericValue(feathering.terminalLineDisplay.interceptDisplay)} ${concUnit}, γ = ${formatNumericValue(feathering.terminalLineDisplay.rateDisplay)} ${rateUnit}`
                : isAbsorptionFeathering
                  ? `Terminal (${isFlipFlop ? 'ka' : 'ke'}): I = ${formatNumericValue(feathering.terminalLineDisplay.interceptDisplay)} ${concUnit}, ${isFlipFlop ? 'ka' : 'ke'} = ${formatNumericValue(feathering.terminalLineDisplay.rateDisplay)} ${rateUnit}`
                  : `Terminal: B = ${formatNumericValue(feathering.terminalLineDisplay.interceptDisplay)} ${concUnit}, β = ${formatNumericValue(feathering.terminalLineDisplay.rateDisplay)} ${rateUnit}`}
            </span>
          )}

          {isTriExpFeathering &&
          feathering.intermediateLineDisplay &&
          feathering.distributionLineDisplay ? (
            <span className="pk-terminal-stats">
              · Peeled Intermediate (β): B ={' '}
              {formatNumericValue(feathering.intermediateLineDisplay.interceptDisplay)} {concUnit},
              β = {formatNumericValue(feathering.intermediateLineDisplay.rateDisplay)} {rateUnit} ·
              Peeled Rapid (α): A ={' '}
              {formatNumericValue(feathering.distributionLineDisplay.interceptDisplay)} {concUnit},
              α = {formatNumericValue(feathering.distributionLineDisplay.rateDisplay)} {rateUnit}
            </span>
          ) : isDoubleFeathering &&
          feathering.distributionLineDisplay &&
          feathering.absorptionLineDisplay ? (
            <span className="pk-terminal-stats">
              · Peeled Distribution: A ={' '}
              {formatNumericValue(feathering.distributionLineDisplay.interceptDisplay)} {concUnit},
              α = {formatNumericValue(feathering.distributionLineDisplay.rateDisplay)} {rateUnit} ·
              Peeled Absorption: Ia ={' '}
              {formatNumericValue(feathering.absorptionLineDisplay.interceptDisplay)} {concUnit},
              ka = {formatNumericValue(feathering.absorptionLineDisplay.rateDisplay)} {rateUnit}
            </span>
          ) : feathering.distributionLineDisplay ? (
            <span className="pk-terminal-stats">
              · Peeled Distribution ({feathering.peeledPoints.length} pts): A ={' '}
              {formatNumericValue(feathering.distributionLineDisplay.interceptDisplay)} {concUnit},
              α = {formatNumericValue(feathering.distributionLineDisplay.rateDisplay)} {rateUnit}
            </span>
          ) : feathering.absorptionLineDisplay ? (
            <span className="pk-terminal-stats">
              · Peeled {isFlipFlop ? 'Elimination' : 'Absorption'} ({feathering.peeledPoints.length}{' '}
              pts): I = {formatNumericValue(feathering.absorptionLineDisplay.interceptDisplay)}{' '}
              {concUnit}, {isFlipFlop ? 'ke' : 'ka'} ={' '}
              {formatNumericValue(feathering.absorptionLineDisplay.rateDisplay)} {rateUnit}
            </span>
          ) : (
            feathering.reason && <span className="pk-terminal-stats">· {feathering.reason}</span>
          )}
        </div>
      </div>

      <div className="pk-table-wrap">
        <table className="pk-obs-table" aria-label="Model Identification comparison">
          <thead>
            <tr>
              <th scope="col">Structural Model</th>
              <th scope="col">AICc (ΔAICc)</th>
              <th scope="col">BIC</th>
              <th scope="col">Weighted SSE</th>
              <th scope="col">R²</th>
              <th scope="col">Residual Runs</th>
              <th scope="col">Identifiability &amp; Notes</th>
              <th scope="col">Selection</th>
            </tr>
          </thead>
          <tbody>
            {modeling.candidates.map((candidate) => {
              const isActive = activeCandidate?.modelId === candidate.modelId;
              const isRecommended = candidate.modelId === modeling.recommendedModelId;
              const isSkipped = candidate.status !== 'fitted';

              return (
                <tr
                  key={candidate.modelId}
                  data-testid={`model-row-${candidate.modelId}`}
                  className={isActive ? 'pk-model-row-active' : undefined}
                >
                  <td>
                    <div className="pk-model-name-cell">
                      <strong>{candidate.label}</strong>
                      <div className="pk-model-badges">
                        {isRecommended && (
                          <span className="pk-obs-badge pk-obs-badge-active">Recommended</span>
                        )}
                        {isActive && (
                          <span className="pk-obs-badge pk-obs-badge-terminal">Active</span>
                        )}
                        {isSkipped && (
                          <span className="pk-obs-badge pk-obs-badge-excluded">Skipped</span>
                        )}
                      </div>
                    </div>
                  </td>

                  <td className="pk-mono-cell" data-testid={`model-aicc-${candidate.modelId}`}>
                    {candidate.metrics ? (
                      <>
                        {formatCriterion(candidate.metrics.aicc)}
                        {candidate.metrics.deltaAicc !== null && (
                          <span className="pk-delta-aicc">
                            {' '}
                            (
                            {candidate.metrics.deltaAicc === 0
                              ? '0.00'
                              : `+${candidate.metrics.deltaAicc.toFixed(2)}`}
                            )
                          </span>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>

                  <td className="pk-mono-cell">{formatCriterion(candidate.metrics?.bic)}</td>

                  <td className="pk-mono-cell" data-testid={`model-sse-${candidate.modelId}`}>
                    {formatWeightedSse(candidate.metrics?.weightedSse)}
                  </td>

                  <td className="pk-mono-cell">
                    {candidate.metrics ? candidate.metrics.weightedR2.toFixed(4) : '—'}
                  </td>

                  <td className="pk-mono-cell">
                    <span
                      className={
                        candidate.runsTest?.status === 'systematic-bias'
                          ? 'pk-cv-high-warning'
                          : undefined
                      }
                    >
                      {formatRunsSummary(candidate)}
                    </span>
                  </td>

                  <td className="pk-model-notes-cell">
                    {isSkipped ? (
                      <span>{candidate.skipReason}</span>
                    ) : candidate.warnings.length === 0 ? (
                      <span className="pk-identifiable-ok">Identifiable (p = {candidate.parameterCount})</span>
                    ) : (
                      <ul className="pk-model-warning-list">
                        {candidate.warnings.map((w) => (
                          <li key={w.code}>{w.message}</li>
                        ))}
                      </ul>
                    )}
                  </td>

                  <td>
                    <button
                      type="button"
                      disabled={isSkipped}
                      aria-pressed={isActive}
                      className={isActive ? 'md-btn md-btn-filled' : 'md-btn md-btn-outlined'}
                      onClick={() =>
                        dispatch({
                          type: 'SET_MODEL_OVERRIDE',
                          modelId:
                            candidate.modelId === modeling.recommendedModelId
                              ? null
                              : candidate.modelId,
                        })
                      }
                    >
                      {isActive ? 'Selected' : 'Select'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

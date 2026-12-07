import { useId, type Dispatch } from 'react';
import {
  getCandidateInfusionDurationDisplay,
  isCandidateFlipFlop,
  isCandidateMichaelisMenten,
  type AdministrationRoute,
  type ModelCandidateResult,
  type ModelIdentificationResult,
  type TimeUnit,
} from '../../pk';
import { formatNumericValue } from '../format';
import { ADMINISTRATION_ROUTE_LABELS, ADMINISTRATION_ROUTE_OPTIONS } from './modelingLabels';
import { type WorkbenchAction } from './workbenchReducer';
import {
  parseOptionalBioavailability,
  parseOptionalPositiveNumber,
} from './workbenchState';

export interface PostPlotControlInputs {
  readonly manualRoute: AdministrationRoute | null;
  readonly infusionDurationInput: string;
  readonly bioavailabilityInput: string;
  readonly flipFlopMode: boolean;
}

export interface PostPlotRouteControlsProps {
  readonly modeling: ModelIdentificationResult;
  readonly activeCandidate: ModelCandidateResult | null;
  readonly timeUnit: TimeUnit;
  readonly inputs: PostPlotControlInputs;
  readonly embedded?: boolean;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

export function PostPlotRouteControls({
  modeling,
  activeCandidate,
  timeUnit,
  inputs,
  embedded = false,
  dispatch,
}: PostPlotRouteControlsProps) {
  const tInfInputId = useId();
  const bioavailabilityInputId = useId();

  const { routeInference } = modeling;
  const activeRoute = activeCandidate?.route ?? routeInference.resolvedRoute;
  const isManualRoute = inputs.manualRoute !== null;
  const inferredRouteLabel = ADMINISTRATION_ROUTE_LABELS[routeInference.resolvedRoute];
  const isViewingAlternateRoute =
    !isManualRoute && activeCandidate !== null && activeCandidate.route !== routeInference.resolvedRoute;
  const flipFlopActive = isCandidateFlipFlop(activeCandidate);
  const isMichaelisMenten = isCandidateMichaelisMenten(activeCandidate);
  const apparentParamLabels = isMichaelisMenten ? 'Vmax/F, Vd/F' : 'CL/F, Vd/F';
  const trueParamLabels = isMichaelisMenten ? 'Vmax and Vd' : 'CL and Vd';

  const hasInfusionText = inputs.infusionDurationInput.trim() !== '';
  const infusionValid = parseOptionalPositiveNumber(inputs.infusionDurationInput) !== null;
  const showInfusionError = hasInfusionText && !infusionValid;

  const hasBioavailabilityText = inputs.bioavailabilityInput.trim() !== '';
  const bioavailabilityValid = parseOptionalBioavailability(inputs.bioavailabilityInput) !== null;
  const showBioavailabilityError = hasBioavailabilityText && !bioavailabilityValid;

  const effectiveTInfDisplay =
    getCandidateInfusionDurationDisplay(activeCandidate) ??
    routeInference.effectiveInfusionDurationDisplay;
  const autoTInfDisplay = routeInference.autoInfusionDurationDisplay;

  return (
    <aside
      className={
        embedded
          ? 'pk-post-plot-card pk-post-plot-embedded'
          : 'md-surface-card pk-post-plot-card'
      }
      aria-label="Post-plot Administration Route and Dosing Controls"
      data-testid="post-plot-route-controls"
    >
      <div className="pk-post-plot-header">
        <h3 className="pk-post-plot-title">Post-Plot Route &amp; Dosing</h3>
        <span
          className={
            isManualRoute ? 'pk-meta-pill pk-meta-pill-manual' : 'pk-meta-pill pk-meta-pill-auto'
          }
          data-testid="inferred-route-pill"
        >
          {inputs.manualRoute !== null
            ? `Manual: ${ADMINISTRATION_ROUTE_LABELS[inputs.manualRoute]}`
            : `Auto-Inferred: ${inferredRouteLabel}`}
        </span>
        {isViewingAlternateRoute && (
          <span className="pk-meta-pill pk-meta-pill-manual">
            Viewing Model: {ADMINISTRATION_ROUTE_LABELS[activeRoute]}
          </span>
        )}
      </div>

      <p className="pk-post-plot-rationale">{routeInference.rationale}</p>

      <div className="pk-post-plot-section">
        <span className="pk-post-plot-label">Administration Route</span>
        <div
          className="md-segmented pk-route-segmented"
          role="group"
          aria-label="Administration Route"
        >
          {ADMINISTRATION_ROUTE_OPTIONS.map((option) => {
            const pressed = inputs.manualRoute === option.value;
            return (
              <button
                key={option.label}
                type="button"
                aria-pressed={pressed}
                className={
                  pressed ? 'md-segmented-btn md-segmented-btn-active' : 'md-segmented-btn'
                }
                onClick={() => dispatch({ type: 'SET_ROUTE_OVERRIDE', route: option.value })}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeRoute === 'iv-infusion' && (
        <div className="pk-post-plot-section" data-testid="post-plot-tinf-section">
          <div className="pk-post-plot-field-header">
            <label htmlFor={tInfInputId} className="pk-post-plot-label">
              Infusion Duration (T_inf, {timeUnit})
            </label>
            <span className="pk-post-plot-mode-tag">
              {routeInference.infusionDurationMode === 'manual' ? 'Manual' : 'Auto-estimated'}
            </span>
          </div>

          <div className="pk-post-plot-input-row">
            <input
              id={tInfInputId}
              type="text"
              inputMode="decimal"
              className="md-input pk-mono-cell"
              value={inputs.infusionDurationInput}
              placeholder={
                autoTInfDisplay !== null ? `${formatNumericValue(autoTInfDisplay)} (auto)` : 'e.g. 2'
              }
              aria-invalid={showInfusionError}
              onChange={(e) =>
                dispatch({ type: 'SET_INFUSION_DURATION_INPUT', raw: e.target.value })
              }
            />
            {hasInfusionText && (
              <button
                type="button"
                className="md-btn md-btn-text"
                aria-label="Reset T_inf to Auto"
                onClick={() => dispatch({ type: 'RESET_INFUSION_DURATION' })}
              >
                Reset to Auto
              </button>
            )}
          </div>

          {showInfusionError ? (
            <p className="pk-post-plot-error" role="alert">
              Enter a positive infusion duration (&gt; 0 {timeUnit}).
            </p>
          ) : (
            <p className="pk-post-plot-helper">
              Active T_inf:{' '}
              <strong>
                {effectiveTInfDisplay !== null
                  ? `${formatNumericValue(effectiveTInfDisplay)} ${timeUnit}`
                  : '—'}
              </strong>{' '}
              (updates infusion fits and NCA MRT/Vss immediately).
            </p>
          )}
        </div>
      )}

      {activeRoute === 'extravascular' && (
        <>
          <div className="pk-post-plot-section" data-testid="post-plot-f-section">
            <div className="pk-post-plot-field-header">
              <label htmlFor={bioavailabilityInputId} className="pk-post-plot-label">
                Bioavailability (F)
              </label>
              <span className="pk-post-plot-mode-tag">
                {routeInference.bioavailability !== null
                  ? `Known (F = ${formatNumericValue(routeInference.bioavailability)})`
                  : `Apparent (${apparentParamLabels})`}
              </span>
            </div>

            <div className="pk-post-plot-input-row">
              <input
                id={bioavailabilityInputId}
                type="text"
                inputMode="decimal"
                className="md-input pk-mono-cell"
                value={inputs.bioavailabilityInput}
                placeholder="Optional (0 < F ≤ 1)"
                aria-invalid={showBioavailabilityError}
                onChange={(e) =>
                  dispatch({ type: 'SET_BIOAVAILABILITY_INPUT', raw: e.target.value })
                }
              />
              {hasBioavailabilityText && (
                <button
                  type="button"
                  className="md-btn md-btn-text"
                  aria-label="Clear F"
                  onClick={() => dispatch({ type: 'RESET_BIOAVAILABILITY' })}
                >
                  Clear F
                </button>
              )}
            </div>

            {showBioavailabilityError ? (
              <p className="pk-post-plot-error" role="alert">
                Bioavailability F must be a number in (0, 1].
              </p>
            ) : (
              <p className="pk-post-plot-helper">
                {routeInference.bioavailability !== null
                  ? `Converting Apparent Parameters to true ${trueParamLabels} using F = ${formatNumericValue(routeInference.bioavailability)}.`
                  : `Reporting Apparent Parameters (${apparentParamLabels}) by default; never silently assumes F = 1.`}
              </p>
            )}
          </div>

          {!isMichaelisMenten && (
            <div className="pk-post-plot-section">
              <div className="pk-post-plot-field-header">
                <span className="pk-post-plot-label">Absorption vs. Elimination Branch</span>
              </div>
              <button
                type="button"
                aria-pressed={inputs.flipFlopMode}
                className={
                  inputs.flipFlopMode
                    ? 'md-btn md-btn-tonal pk-feather-toggle-active'
                    : 'md-btn md-btn-outlined'
                }
                onClick={() => dispatch({ type: 'TOGGLE_FLIP_FLOP_MODE' })}
              >
                Flip-Flop Kinetics (ka &lt; ke)
              </button>
            </div>
          )}

          {flipFlopActive && (
            <div
              className="pk-flip-flop-banner"
              role="status"
              data-testid="flip-flop-warning-banner"
            >
              <strong>Flip-Flop Kinetics Warning (ka &lt; ke):</strong> Terminal slope reflects slow
              absorption rather than elimination. Verify against IV reference or sustained-release
              formulation kinetics.
            </div>
          )}
        </>
      )}
    </aside>
  );
}

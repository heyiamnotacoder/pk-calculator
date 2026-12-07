import { useMemo, useState, type Dispatch } from 'react';
import { ArrowLeft } from 'lucide-react';
import {
  isManualModelOverride,
  selectActiveFeathering,
  type ConcentrationTimeProfile,
  type ModelCandidateResult,
  type ModelIdentificationResult,
  type NcaResult,
  type ProfileGateResult,
  type StructuralModelId,
} from '../../pk';
import { ConcentrationTimePlot } from '../charts/ConcentrationTimePlot';
import { ResidualDiagnosticsPlot } from '../charts/ResidualDiagnosticsPlot';
import { type PlotInteractionMode, type PlotModelOverlay } from '../charts/plotScales';
import { CompartmentalParametersPanel } from './CompartmentalParametersPanel';
import { ModelIdentificationPanel } from './ModelIdentificationPanel';
import { NcaSummaryPanel } from './NcaSummaryPanel';
import { ObservationControlsTable } from './ObservationControlsTable';
import { PlotInstrumentDock } from './PlotInstrumentDock';
import { type PostPlotControlInputs } from './PostPlotRouteControls';
import { type WorkbenchAction } from './workbenchReducer';

type PlotViewLayout = 'dual' | 'linear' | 'semi-log';

export interface ModelingViewContext {
  readonly modeling: ModelIdentificationResult | null;
  readonly activeCandidate: ModelCandidateResult | null;
  readonly modelOverride: StructuralModelId | null;
  readonly showFeatheringOverlay: boolean;
  readonly postPlotInputs: PostPlotControlInputs;
}

// eslint-disable-next-line react-refresh/only-export-components
export function buildModelingPlotOverlay(
  modelingContext: Pick<
    ModelingViewContext,
    'modeling' | 'activeCandidate' | 'showFeatheringOverlay'
  >,
): PlotModelOverlay | null {
  const { modeling, activeCandidate, showFeatheringOverlay } = modelingContext;
  if (!modeling) {
    return null;
  }
  return {
    activeCandidate,
    feathering: selectActiveFeathering(modeling, activeCandidate),
    showFeathering: showFeatheringOverlay,
  };
}

export interface PlotModelIdStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly nca: NcaResult | null;
  readonly modelingContext: ModelingViewContext;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

export function PlotModelIdStage({
  profile,
  gate,
  nca,
  modelingContext,
  dispatch,
}: PlotModelIdStageProps) {
  const [layout, setLayout] = useState<PlotViewLayout>('dual');
  const [clickMode, setClickMode] = useState<PlotInteractionMode>('outlier');
  const [syncedHoverId, setSyncedHoverId] = useState<string | null>(null);

  const { modeling, activeCandidate, modelOverride, showFeatheringOverlay, postPlotInputs } =
    modelingContext;

  const modelOverlay = useMemo<PlotModelOverlay | null>(
    () => buildModelingPlotOverlay({ modeling, activeCandidate, showFeatheringOverlay }),
    [modeling, activeCandidate, showFeatheringOverlay],
  );

  const hasExcludedObservations = profile.observations.some((obs) => obs.flags.excluded);

  const handleToggleTerminalPhase = (id: string) => {
    if (!nca) {
      return;
    }
    dispatch({
      type: 'TOGGLE_OBSERVATION_TERMINAL_PHASE',
      id,
      selection: nca.terminalPhase,
    });
  };

  const handlePlotObservationClick = (id: string) => {
    if (clickMode === 'terminal') {
      handleToggleTerminalPhase(id);
    } else {
      dispatch({ type: 'TOGGLE_OBSERVATION_EXCLUSION', id });
    }
  };

  if (!gate.ready || !nca) {
    return (
      <section className="md-surface-card" aria-label="Plot and Model Identification">
        <h2 className="pk-card-title">Plot &amp; Model Identification Locked</h2>
        <p className="pk-card-description">
          Complete the minimal upfront inputs before plotting the Concentration–Time Profile:
        </p>
        <ul className="pk-gate-list">
          {gate.issues.map((issue) => (
            <li key={issue.code}>{issue.message}</li>
          ))}
        </ul>
        <div className="pk-table-actions mt-4">
          <button
            type="button"
            className="md-btn md-btn-filled"
            onClick={() => dispatch({ type: 'SELECT_STAGE', stage: 'input-dose' })}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Return to Input &amp; Dose
          </button>
          {hasExcludedObservations && (
            <button
              type="button"
              className="md-btn md-btn-tonal"
              onClick={() => dispatch({ type: 'REINCLUDE_ALL_EXCLUDED' })}
            >
              Re-include Excluded Observations
            </button>
          )}
        </div>
      </section>
    );
  }

  const isManualOverride = isManualModelOverride(modeling, activeCandidate, modelOverride);

  return (
    <section className="pk-stage2-instrument-layout" aria-label="Plot and Model Identification">
      <PlotInstrumentDock
        profile={profile}
        nca={nca}
        modeling={modeling}
        activeCandidate={activeCandidate}
        postPlotInputs={postPlotInputs}
        dispatch={dispatch}
      />

      <div className="pk-stack">
        <div className="pk-stage-toolbar">
          <div>
            <h2 className="pk-card-title">Interactive Concentration–Time Plots</h2>
            <p className="pk-card-description">
              Inspect Linear and Semi-Log curvature across {gate.activeObservationCount} active
              Observations ({profile.subjectId}). Click any point to{' '}
              {clickMode === 'terminal'
                ? 'override Terminal Phase membership.'
                : 'exclude or re-include it as an outlier.'}
            </p>
          </div>

          <div className="pk-toolbar-controls">
            <div className="md-segmented" role="group" aria-label="Plot click mode">
              <button
                type="button"
                aria-pressed={clickMode === 'outlier'}
                className={
                  clickMode === 'outlier'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                onClick={() => setClickMode('outlier')}
              >
                Toggle Outlier
              </button>
              <button
                type="button"
                aria-pressed={clickMode === 'terminal'}
                className={
                  clickMode === 'terminal'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                onClick={() => setClickMode('terminal')}
              >
                Toggle Terminal Phase
              </button>
            </div>

            <div className="md-segmented" role="group" aria-label="Plot scale layout">
              <button
                type="button"
                aria-pressed={layout === 'dual'}
                className={
                  layout === 'dual'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                onClick={() => setLayout('dual')}
              >
                Dual View
              </button>
              <button
                type="button"
                aria-pressed={layout === 'linear'}
                className={
                  layout === 'linear'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                onClick={() => setLayout('linear')}
              >
                Linear
              </button>
              <button
                type="button"
                aria-pressed={layout === 'semi-log'}
                className={
                  layout === 'semi-log'
                    ? 'md-segmented-btn md-segmented-btn-active'
                    : 'md-segmented-btn'
                }
                onClick={() => setLayout('semi-log')}
              >
                Semi-Log
              </button>
            </div>
          </div>
        </div>

        <div className={layout === 'dual' ? 'pk-plots-dual-wide' : 'pk-plots-pair'}>
          {(layout === 'dual' || layout === 'linear') && (
            <ConcentrationTimePlot
              profile={profile}
              scale="linear"
              terminalPhase={nca.terminalPhase}
              modelOverlay={modelOverlay}
              interactionMode={clickMode}
              syncedHoverId={syncedHoverId}
              onHoverObservation={setSyncedHoverId}
              onClickObservation={handlePlotObservationClick}
            />
          )}
          {(layout === 'dual' || layout === 'semi-log') && (
            <ConcentrationTimePlot
              profile={profile}
              scale="semi-log"
              terminalPhase={nca.terminalPhase}
              modelOverlay={modelOverlay}
              interactionMode={clickMode}
              syncedHoverId={syncedHoverId}
              onHoverObservation={setSyncedHoverId}
              onClickObservation={handlePlotObservationClick}
            />
          )}
        </div>

        {modeling && (
          <ModelIdentificationPanel
            modeling={modeling}
            activeCandidate={activeCandidate}
            modelOverride={modelOverride}
            showFeatheringOverlay={showFeatheringOverlay}
            concUnit={profile.units.concentration}
            rateUnit={nca.metrics.lambdaZ.unit}
            dispatch={dispatch}
          />
        )}

        {modeling && activeCandidate && (
          <ResidualDiagnosticsPlot
            candidate={activeCandidate}
            weightingScheme={modeling.weightingScheme}
            units={profile.units}
          />
        )}

        {modeling && activeCandidate && (
          <CompartmentalParametersPanel
            candidate={activeCandidate}
            weightingScheme={modeling.weightingScheme}
            isManualOverride={isManualOverride}
          />
        )}

        <NcaSummaryPanel
          nca={nca}
          onChangeTrapezoidalRule={(trapezoidalRule) =>
            dispatch({ type: 'SET_TRAPEZOIDAL_RULE', trapezoidalRule })
          }
          onResetTerminalPhase={() => dispatch({ type: 'RESET_TERMINAL_PHASE' })}
        />

        <ObservationControlsTable
          profile={profile}
          nca={nca}
          hasExcludedObservations={hasExcludedObservations}
          onToggleTerminalPhase={handleToggleTerminalPhase}
          dispatch={dispatch}
        />
      </div>
    </section>
  );
}

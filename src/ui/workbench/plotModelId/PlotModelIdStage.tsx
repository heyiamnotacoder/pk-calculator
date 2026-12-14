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
} from '../../../pk';
import { ConcentrationTimePlot } from '../../charts/ConcentrationTimePlot';
import { ResidualDiagnosticsPlot } from '../../charts/ResidualDiagnosticsPlot';
import { type PlotInteractionMode, type PlotModelOverlay } from '../../charts/plotScales';
import { ConnectedButtonGroup, type ConnectedButtonGroupOption } from '../../components/ConnectedButtonGroup';
import { type ModelingFitStatus } from '../../modeling/modelingAnalysisReducer';
import { ModelingFitPlaceholder, ModelingUpdatingNotice } from '../../modeling/ModelingFitStatus';
import { CompartmentalParametersPanel } from '../parametersProof/CompartmentalParametersPanel';
import { ModelIdentificationPanel } from './ModelIdentificationPanel';
import { NcaSummaryPanel } from '../parametersProof/NcaSummaryPanel';
import { ObservationControlsTable } from './ObservationControlsTable';
import { PlotInstrumentDock } from './PlotInstrumentDock';
import { type PostPlotControlInputs } from './PostPlotRouteControls';
import { type WorkbenchAction } from '../state/workbenchReducer';

type PlotViewLayout = 'dual' | 'linear' | 'semi-log';

const CLICK_MODE_OPTIONS: readonly ConnectedButtonGroupOption<PlotInteractionMode>[] = [
  { value: 'outlier', label: 'Toggle Outlier' },
  { value: 'terminal', label: 'Toggle Terminal Phase' },
];

const PLOT_LAYOUT_OPTIONS: readonly ConnectedButtonGroupOption<PlotViewLayout>[] = [
  { value: 'dual', label: 'Dual View' },
  { value: 'linear', label: 'Linear' },
  { value: 'semi-log', label: 'Semi-Log' },
];

export interface ModelingViewContext {
  readonly modeling: ModelIdentificationResult | null;
  readonly fitStatus: ModelingFitStatus;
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

  if (!gate.ready) {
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

  if (!nca) {
    return <ModelingFitPlaceholder fitStatus={modelingContext.fitStatus} />;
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
            <ModelingUpdatingNotice fitStatus={modelingContext.fitStatus} />
          </div>

          <ConnectedButtonGroup
            label="Plot click mode"
            options={CLICK_MODE_OPTIONS}
            value={clickMode}
            onChange={setClickMode}
          />
        </div>

        <section className="pk-plot-panel" aria-label="Concentration–time plots">
          <div className="pk-plot-panel-toolbar">
            <ConnectedButtonGroup
              label="Plot scale layout"
              options={PLOT_LAYOUT_OPTIONS}
              value={layout}
              onChange={setLayout}
            />
          </div>

          <div className={layout === 'dual' ? 'pk-plots-dual-wide' : 'pk-plots-pair'}>
            {(layout === 'dual' || layout === 'linear') && (
              <ConcentrationTimePlot
                profile={profile}
                scale="linear"
                nca={nca}
                modelOverlay={modelOverlay}
                interaction={{
                  mode: clickMode,
                  syncedHoverId,
                  onHoverObservation: setSyncedHoverId,
                  onClickObservation: handlePlotObservationClick,
                }}
              />
            )}
            {(layout === 'dual' || layout === 'semi-log') && (
              <ConcentrationTimePlot
                profile={profile}
                scale="semi-log"
                nca={nca}
                modelOverlay={modelOverlay}
                interaction={{
                  mode: clickMode,
                  syncedHoverId,
                  onHoverObservation: setSyncedHoverId,
                  onClickObservation: handlePlotObservationClick,
                }}
              />
            )}
          </div>
        </section>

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
            timeUnit={profile.units.time}
          />
        )}

        <NcaSummaryPanel
          nca={nca}
          onChangeTrapezoidalRule={(trapezoidalRule) =>
            dispatch({ type: 'SET_TRAPEZOIDAL_RULE', trapezoidalRule })
          }
          onResetTerminalPhase={() => dispatch({ type: 'RESET_TERMINAL_PHASE' })}
          onSelectInterval={(intervalIndex) =>
            dispatch({ type: 'SET_NCA_INTERVAL_INDEX', intervalIndex })
          }
          onToggleSteadyStateConfirmation={() =>
            dispatch({ type: 'TOGGLE_NCA_STEADY_STATE_CONFIRMATION' })
          }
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

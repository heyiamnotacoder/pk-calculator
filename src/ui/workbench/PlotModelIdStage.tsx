import { useMemo, useState, type Dispatch } from 'react';
import {
  DEFAULT_TRAPEZOIDAL_RULE,
  resolveBlqPolicy,
  type ConcentrationTimeProfile,
  type NcaResult,
  type ProfileGateResult,
} from '../../pk';
import { ConcentrationTimePlot } from '../charts/ConcentrationTimePlot';
import { type PlotInteractionMode } from '../charts/plotScales';
import { formatNumericValue } from '../format';
import { NcaSummaryPanel } from './NcaSummaryPanel';
import { type WorkbenchAction } from './workbenchReducer';

type PlotViewLayout = 'dual' | 'linear' | 'semi-log';

export interface PlotModelIdStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly nca: NcaResult | null;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

export function PlotModelIdStage({
  profile,
  gate,
  nca,
  dispatch,
}: PlotModelIdStageProps) {
  const [layout, setLayout] = useState<PlotViewLayout>('dual');
  const [clickMode, setClickMode] = useState<PlotInteractionMode>('outlier');

  const blqResolution = useMemo(
    () => resolveBlqPolicy(profile.observations, profile.blqPolicy),
    [profile.observations, profile.blqPolicy],
  );
  const blqEntryById = useMemo(
    () => new Map(blqResolution.entries.map((entry) => [entry.observation.id, entry])),
    [blqResolution.entries],
  );
  const terminalIdSet = useMemo(
    () => new Set(nca?.terminalPhase.selectedIds ?? []),
    [nca?.terminalPhase.selectedIds],
  );

  const hasExcludedObservations = profile.observations.some((obs) => obs.flags.excluded);

  const handleToggleTerminalPhase = (id: string) => {
    if (!nca) {
      return;
    }
    dispatch({
      type: 'TOGGLE_OBSERVATION_TERMINAL_PHASE',
      id,
      currentSelectedIds: nca.terminalPhase.selectedIds,
      autoSelectedIds: nca.terminalPhase.autoSelectedIds,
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
        <div className="pk-table-actions" style={{ marginTop: 16 }}>
          <button
            type="button"
            className="md-btn md-btn-filled"
            onClick={() => dispatch({ type: 'SELECT_STAGE', stage: 'input-dose' })}
          >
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

  return (
    <section className="pk-stack" aria-label="Plot and Model Identification">
      <div className="pk-stage-toolbar">
        <div>
          <h2 className="pk-card-title">Interactive Concentration–Time Plots</h2>
          <p className="pk-card-description">
            Inspect Linear and Semi-Log curvature across {gate.activeObservationCount} active
            Observations ({profile.subjectId}). Click any Observation on either plot to{' '}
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
            interactionMode={clickMode}
            onClickObservation={handlePlotObservationClick}
          />
        )}
        {(layout === 'dual' || layout === 'semi-log') && (
          <ConcentrationTimePlot
            profile={profile}
            scale="semi-log"
            terminalPhase={nca.terminalPhase}
            interactionMode={clickMode}
            onClickObservation={handlePlotObservationClick}
          />
        )}
      </div>

      <NcaSummaryPanel
        nca={nca}
        trapezoidalRule={profile.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE}
        onChangeTrapezoidalRule={(trapezoidalRule) =>
          dispatch({ type: 'SET_TRAPEZOIDAL_RULE', trapezoidalRule })
        }
        onResetTerminalPhase={() => dispatch({ type: 'RESET_TERMINAL_PHASE' })}
      />

      <div className="md-surface-card">
        <div className="pk-card-header">
          <div>
            <h3 className="pk-card-title">Observation Outlier &amp; Terminal Phase Controls</h3>
            <p className="pk-card-description">
              Toggle outlier exclusion or Terminal Phase membership directly from the table; plots
              and NCA metrics update reactively.
            </p>
          </div>
          {hasExcludedObservations && (
            <button
              type="button"
              className="md-btn md-btn-text"
              onClick={() => dispatch({ type: 'REINCLUDE_ALL_EXCLUDED' })}
            >
              Re-include all excluded
            </button>
          )}
        </div>

        <div className="pk-table-wrap">
          <table
            className="pk-obs-table"
            aria-label="Observation outlier and Terminal Phase controls"
          >
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Time ({profile.units.time})</th>
                <th scope="col">Concentration ({profile.units.concentration})</th>
                <th scope="col">Status / Outlier</th>
                <th scope="col">Terminal Phase (λz)</th>
              </tr>
            </thead>
            <tbody>
              {profile.observations.map((obs, index) => {
                const blqEntry = blqEntryById.get(obs.id);
                const isExcluded = obs.flags.excluded;
                const isBlq = obs.flags.blq;
                const isActive = obs.flags.active && !isExcluded && !isBlq;
                const inTerminal = isActive && terminalIdSet.has(obs.id);

                const statusLabel = isExcluded
                  ? 'Excluded'
                  : isBlq
                    ? blqEntry?.disposition === 'blq-zero-for-auc'
                      ? 'BLQ · 0 (AUC)'
                      : 'BLQ · Omit'
                    : 'Active';

                const statusClass = isExcluded
                  ? 'pk-obs-badge pk-obs-badge-excluded'
                  : isBlq
                    ? blqEntry?.disposition === 'blq-zero-for-auc'
                      ? 'pk-obs-badge pk-obs-badge-blq-zero'
                      : 'pk-obs-badge pk-obs-badge-blq'
                    : 'pk-obs-badge pk-obs-badge-active';

                const terminalLabel = !isActive
                  ? '—'
                  : inTerminal
                    ? obs.flags.terminalOverride === 'include'
                      ? 'Terminal (Manual)'
                      : 'Terminal (Auto)'
                    : obs.flags.terminalOverride === 'exclude'
                      ? 'Omitted (Manual)'
                      : 'Not Terminal';

                return (
                  <tr key={obs.id}>
                    <td className="pk-obs-index">{index + 1}</td>
                    <td className="pk-mono-cell">{formatNumericValue(obs.time)}</td>
                    <td className="pk-mono-cell">
                      {isBlq
                        ? obs.rawConcentration || 'BLQ'
                        : obs.concentration !== null
                          ? formatNumericValue(obs.concentration)
                          : '—'}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={statusClass}
                        aria-pressed={isExcluded}
                        aria-label={
                          isExcluded
                            ? `Re-include observation ${index + 1} at t=${formatNumericValue(obs.time)}`
                            : `Exclude observation ${index + 1} at t=${formatNumericValue(obs.time)}`
                        }
                        onClick={() => dispatch({ type: 'TOGGLE_OBSERVATION_EXCLUSION', id: obs.id })}
                      >
                        {statusLabel}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={!isActive}
                        aria-pressed={inTerminal}
                        className={
                          inTerminal
                            ? 'pk-obs-badge pk-obs-badge-terminal'
                            : 'pk-obs-badge pk-obs-badge-empty'
                        }
                        aria-label={
                          inTerminal
                            ? `Remove observation ${index + 1} from Terminal Phase`
                            : `Include observation ${index + 1} in Terminal Phase`
                        }
                        onClick={() => handleToggleTerminalPhase(obs.id)}
                      >
                        {terminalLabel}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

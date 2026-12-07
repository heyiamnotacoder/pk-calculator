import { useMemo, type Dispatch } from 'react';
import { ArrowUpDown, Plus, Table2, Trash2 } from 'lucide-react';
import {
  resolveBlqPolicy,
  type ConcentrationTimeProfile,
  type NcaResult,
} from '../../pk';
import { BlqPolicyControl } from './BlqPolicyControl';
import { getDraftStatusBadge, getTerminalPhaseBadge } from './observationBadges';
import { getDraftStatus, type ObservationDraft } from './observationDrafts';
import { type WorkbenchAction } from './workbenchReducer';

export interface ObservationInputTableProps {
  readonly profile: ConcentrationTimeProfile;
  readonly drafts: readonly ObservationDraft[];
  readonly nca: NcaResult | null;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

export function ObservationInputTable({
  profile,
  drafts,
  nca,
  dispatch,
}: ObservationInputTableProps) {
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

  return (
    <div className="md-surface-card">
      <div className="pk-card-header">
        <div>
          <h2 className="pk-card-title flex items-center gap-2">
            <Table2 size={16} strokeWidth={2.2} className="text-[var(--md-sys-color-primary)]" aria-hidden="true" />
            Concentration–Time Profile Observations
          </h2>
          <p className="pk-card-description">
            Enter numeric concentrations or BLQ / &lt;LLOQ / 0. Three positive Observations unlock
            plotting.
          </p>
        </div>
        <div className="pk-table-actions">
          <button
            type="button"
            className="md-btn md-btn-text md-btn-sm"
            onClick={() => dispatch({ type: 'SORT_OBSERVATIONS' })}
          >
            <ArrowUpDown size={13} aria-hidden="true" />
            Sort by time
          </button>
          <button
            type="button"
            className="md-btn md-btn-tonal md-btn-sm"
            onClick={() => dispatch({ type: 'ADD_OBSERVATION' })}
          >
            <Plus size={14} aria-hidden="true" />
            Add observation
          </button>
        </div>
      </div>

      <BlqPolicyControl
        policy={profile.blqPolicy}
        summary={blqResolution.summary}
        onChangePolicy={(blqPolicy) => dispatch({ type: 'SET_BLQ_POLICY', blqPolicy })}
      />

      <div className="pk-table-wrap">
        <table className="pk-obs-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Time ({profile.units.time})</th>
              <th scope="col">Concentration ({profile.units.concentration})</th>
              <th scope="col">Status</th>
              <th scope="col">Terminal</th>
              <th scope="col" aria-label="Observation actions" />
            </tr>
          </thead>
          <tbody>
            {drafts.map((draft, index) => {
              const status = getDraftStatus(draft);
              const blqEntry = status === 'blq' ? blqEntryById.get(draft.id) : undefined;
              const statusBadge = getDraftStatusBadge(status, blqEntry?.disposition);
              const canToggleExclude =
                status === 'active' || status === 'blq' || status === 'excluded';
              const canToggleTerminal = status === 'active' && nca !== null;
              const inTerminal = canToggleTerminal && terminalIdSet.has(draft.id);
              const terminalBadge = getTerminalPhaseBadge(
                canToggleTerminal,
                inTerminal,
                draft.terminalOverride,
                true,
              );

              return (
                <tr key={draft.id}>
                  <td className="pk-obs-index">{index + 1}</td>
                  <td>
                    <input
                      type="text"
                      inputMode="decimal"
                      className="pk-table-input"
                      aria-label={`Observation time ${index + 1}`}
                      value={draft.timeInput}
                      onChange={(event) =>
                        dispatch({
                          type: 'UPDATE_DRAFT',
                          id: draft.id,
                          patch: { timeInput: event.target.value },
                        })
                      }
                      placeholder="0.5"
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      className="pk-table-input"
                      aria-label={`Observation concentration ${index + 1}`}
                      value={draft.concentrationInput}
                      onChange={(event) =>
                        dispatch({
                          type: 'UPDATE_DRAFT',
                          id: draft.id,
                          patch: { concentrationInput: event.target.value },
                        })
                      }
                      placeholder="12.4 or BLQ"
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className={statusBadge.className}
                      disabled={!canToggleExclude}
                      aria-pressed={draft.excluded}
                      title={blqEntry?.reason}
                      aria-label={
                        draft.excluded
                          ? `Include observation ${index + 1} (currently Excluded)`
                          : `Exclude observation ${index + 1} (currently ${statusBadge.label})`
                      }
                      onClick={() =>
                        dispatch({
                          type: 'UPDATE_DRAFT',
                          id: draft.id,
                          patch: { excluded: !draft.excluded },
                        })
                      }
                    >
                      {statusBadge.label}
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      className={terminalBadge.className}
                      disabled={!canToggleTerminal}
                      aria-pressed={inTerminal}
                      aria-label={
                        inTerminal
                          ? `Remove observation ${index + 1} from Terminal Phase`
                          : `Include observation ${index + 1} in Terminal Phase`
                      }
                      onClick={() => {
                        if (!nca) {
                          return;
                        }
                        dispatch({
                          type: 'TOGGLE_OBSERVATION_TERMINAL_PHASE',
                          id: draft.id,
                          selection: nca.terminalPhase,
                        });
                      }}
                    >
                      {terminalBadge.label}
                    </button>
                  </td>
                  <td>
                    <div className="pk-row-actions">
                      <button
                        type="button"
                        className="md-icon-btn"
                        aria-label={`Insert observation below ${index + 1}`}
                        title="Insert observation below"
                        onClick={() => dispatch({ type: 'ADD_OBSERVATION', afterId: draft.id })}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="md-icon-btn md-icon-btn-danger"
                        aria-label={`Delete observation ${index + 1}`}
                        title="Delete observation"
                        onClick={() => dispatch({ type: 'DELETE_OBSERVATION', id: draft.id })}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

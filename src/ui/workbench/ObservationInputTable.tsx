import { useMemo, type Dispatch } from 'react';
import {
  resolveBlqPolicy,
  type ConcentrationTimeProfile,
  type NcaResult,
} from '../../pk';
import { BlqPolicyControl } from './BlqPolicyControl';
import {
  getDraftStatus,
  type DraftObservationStatus,
  type ObservationDraft,
} from './observationDrafts';
import { type WorkbenchAction } from './workbenchReducer';

const DRAFT_STATUS_META: Readonly<
  Record<DraftObservationStatus, { readonly label: string; readonly className: string }>
> = {
  empty: { label: 'Empty', className: 'pk-obs-badge pk-obs-badge-empty' },
  incomplete: { label: 'Incomplete', className: 'pk-obs-badge pk-obs-badge-empty' },
  'invalid-time': { label: 'Invalid time', className: 'pk-obs-badge pk-obs-badge-excluded' },
  blq: { label: 'BLQ', className: 'pk-obs-badge pk-obs-badge-blq' },
  excluded: { label: 'Excluded', className: 'pk-obs-badge pk-obs-badge-excluded' },
  active: { label: 'Active', className: 'pk-obs-badge pk-obs-badge-active' },
};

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
          <h2 className="pk-card-title">Concentration–Time Profile Observations</h2>
          <p className="pk-card-description">
            Type numeric concentrations or enter BLQ / &lt;LLOQ / 0. At least 3 positive non-BLQ
            Observations unlock plotting.
          </p>
        </div>
        <div className="pk-table-actions">
          <button
            type="button"
            className="md-btn md-btn-text"
            onClick={() => dispatch({ type: 'SORT_OBSERVATIONS' })}
          >
            Sort by time
          </button>
          <button
            type="button"
            className="md-btn md-btn-tonal"
            onClick={() => dispatch({ type: 'ADD_OBSERVATION' })}
          >
            + Add observation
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
              const statusMeta = DRAFT_STATUS_META[status];
              const blqEntry = status === 'blq' ? blqEntryById.get(draft.id) : undefined;
              const statusLabel =
                status === 'blq' && blqEntry
                  ? blqEntry.disposition === 'blq-zero-for-auc'
                    ? 'BLQ · 0 (AUC)'
                    : 'BLQ · Omit'
                  : statusMeta.label;
              const statusClassName =
                status === 'blq' && blqEntry?.disposition === 'blq-zero-for-auc'
                  ? 'pk-obs-badge pk-obs-badge-blq-zero'
                  : statusMeta.className;
              const canToggleExclude =
                status === 'active' || status === 'blq' || status === 'excluded';
              const canToggleTerminal = status === 'active' && nca !== null;
              const inTerminal = canToggleTerminal && terminalIdSet.has(draft.id);
              const terminalBadgeLabel = !canToggleTerminal
                ? '—'
                : inTerminal
                  ? draft.terminalOverride === 'include'
                    ? 'λz · Manual'
                    : 'λz · Auto'
                  : draft.terminalOverride === 'exclude'
                    ? 'Off (Manual)'
                    : 'Off';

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
                      className={statusClassName}
                      disabled={!canToggleExclude}
                      aria-pressed={draft.excluded}
                      title={blqEntry?.reason}
                      aria-label={
                        draft.excluded
                          ? `Include observation ${index + 1} (currently Excluded)`
                          : `Exclude observation ${index + 1} (currently ${statusLabel})`
                      }
                      onClick={() =>
                        dispatch({
                          type: 'UPDATE_DRAFT',
                          id: draft.id,
                          patch: { excluded: !draft.excluded },
                        })
                      }
                    >
                      {statusLabel}
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      className={
                        inTerminal
                          ? 'pk-obs-badge pk-obs-badge-terminal'
                          : 'pk-obs-badge pk-obs-badge-empty'
                      }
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
                          currentSelectedIds: nca.terminalPhase.selectedIds,
                          autoSelectedIds: nca.terminalPhase.autoSelectedIds,
                        });
                      }}
                    >
                      {terminalBadgeLabel}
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
                        +
                      </button>
                      <button
                        type="button"
                        className="md-icon-btn md-icon-btn-danger"
                        aria-label={`Delete observation ${index + 1}`}
                        title="Delete observation"
                        onClick={() => dispatch({ type: 'DELETE_OBSERVATION', id: draft.id })}
                      >
                        ×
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

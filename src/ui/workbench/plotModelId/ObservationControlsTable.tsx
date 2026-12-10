import { useMemo, type Dispatch } from 'react';
import {
  isQuantifiableObservation,
  resolveBlqPolicy,
  type ConcentrationTimeProfile,
  type NcaResult,
} from '../../../pk';
import { formatNumericValue } from '../../format';
import { getBlqStatusBadge, getTerminalPhaseBadge } from '../inputDose/observationBadges';
import { type WorkbenchAction } from '../state/workbenchReducer';

export interface ObservationControlsTableProps {
  readonly profile: ConcentrationTimeProfile;
  readonly nca: NcaResult;
  readonly hasExcludedObservations: boolean;
  readonly onToggleTerminalPhase: (id: string) => void;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

export function ObservationControlsTable({
  profile,
  nca,
  hasExcludedObservations,
  onToggleTerminalPhase,
  dispatch,
}: ObservationControlsTableProps) {
  const blqResolution = useMemo(
    () =>
      resolveBlqPolicy(profile.observations, profile.blqPolicy, {
        dosingMode: profile.dosingMode,
        dosingEvents: profile.dosingEvents,
      }),
    [profile.observations, profile.blqPolicy, profile.dosingMode, profile.dosingEvents],
  );
  const blqEntryById = useMemo(
    () => new Map(blqResolution.entries.map((entry) => [entry.observation.id, entry])),
    [blqResolution.entries],
  );
  const terminalIdSet = useMemo(
    () => new Set(nca.terminalPhase.selectedIds),
    [nca.terminalPhase.selectedIds],
  );

  return (
    <div className="md-surface-card">
      <div className="pk-card-header">
        <div>
          <h3 className="pk-card-title">Observation Outlier &amp; Terminal Phase Controls</h3>
          <p className="pk-card-description">
            Toggle outlier exclusion or Terminal Phase membership directly from the table; plots,
            NCA metrics, Feathering, and compartmental fits update reactively.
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
              const isActive = isQuantifiableObservation(obs);
              const inTerminal = isActive && terminalIdSet.has(obs.id);

              const statusBadge = isExcluded
                ? { label: 'Excluded', className: 'pk-obs-badge pk-obs-badge-excluded' }
                : isBlq
                  ? getBlqStatusBadge(blqEntry?.disposition)
                  : { label: 'Active', className: 'pk-obs-badge pk-obs-badge-active' };

              const terminalBadge = getTerminalPhaseBadge(
                isActive,
                inTerminal,
                obs.flags.terminalOverride,
                false,
              );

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
                      className={statusBadge.className}
                      aria-pressed={isExcluded}
                      aria-label={
                        isExcluded
                          ? `Re-include observation ${index + 1} at t=${formatNumericValue(obs.time)}`
                          : `Exclude observation ${index + 1} at t=${formatNumericValue(obs.time)}`
                      }
                      onClick={() => dispatch({ type: 'TOGGLE_OBSERVATION_EXCLUSION', id: obs.id })}
                    >
                      {statusBadge.label}
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      disabled={!isActive}
                      aria-pressed={inTerminal}
                      className={terminalBadge.className}
                      aria-label={
                        inTerminal
                          ? `Remove observation ${index + 1} from Terminal Phase`
                          : `Include observation ${index + 1} in Terminal Phase`
                      }
                      onClick={() => onToggleTerminalPhase(obs.id)}
                    >
                      {terminalBadge.label}
                    </button>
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

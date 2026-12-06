import { useMemo } from 'react';
import {
  CONCENTRATION_UNITS,
  DOSE_UNITS,
  TIME_UNITS,
  isWeightBasedDoseUnit,
  normalizeDoseToMg,
  resolveBlqPolicy,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type ConcentrationUnit,
  type DoseUnit,
  type PresetId,
  type ProfileGateResult,
  type ProfileUnits,
  type TabularColumnMapping,
  type TimeUnit,
} from '../../pk';
import { ConcentrationTimePlot } from '../charts/ConcentrationTimePlot';
import { formatNumericValue } from '../format';
import { BlqPolicyControl } from './BlqPolicyControl';
import { PresetSelector } from './PresetSelector';
import { TabularImportPanel, type ActiveTabularImport } from './TabularImportPanel';
import {
  getDraftStatus,
  type DraftObservationStatus,
  type ObservationDraft,
} from './observationDrafts';

export interface InputDoseStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly drafts: readonly ObservationDraft[];
  readonly doseInput: string;
  readonly bodyWeightInput: string;
  readonly gate: ProfileGateResult;
  readonly activePresetId: PresetId | null;
  readonly activeImport: ActiveTabularImport | null;
  readonly onChangeSubjectId: (subjectId: string) => void;
  readonly onChangeDoseInput: (raw: string) => void;
  readonly onChangeBodyWeightInput: (raw: string) => void;
  readonly onChangeUnits: (patch: Partial<ProfileUnits>) => void;
  readonly onChangeBlqPolicy: (policy: BlqPolicy) => void;
  readonly onSelectPreset: (presetId: PresetId) => void;
  readonly onImportRawText: (rawText: string, sourceName?: string) => void;
  readonly onUpdateImportMapping: (patch: Partial<TabularColumnMapping>) => void;
  readonly onSelectImportSubjectId: (subjectId: string) => void;
  readonly onDismissImport: () => void;
  readonly onUpdateDraft: (
    id: string,
    patch: Partial<Pick<ObservationDraft, 'timeInput' | 'concentrationInput' | 'excluded'>>,
  ) => void;
  readonly onAddObservation: (afterId?: string) => void;
  readonly onDeleteObservation: (id: string) => void;
  readonly onSortObservations: () => void;
  readonly onOpenPlotsStage: () => void;
}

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

export function InputDoseStage({
  profile,
  drafts,
  doseInput,
  bodyWeightInput,
  gate,
  activePresetId,
  activeImport,
  onChangeSubjectId,
  onChangeDoseInput,
  onChangeBodyWeightInput,
  onChangeUnits,
  onChangeBlqPolicy,
  onSelectPreset,
  onImportRawText,
  onUpdateImportMapping,
  onSelectImportSubjectId,
  onDismissImport,
  onUpdateDraft,
  onAddObservation,
  onDeleteObservation,
  onSortObservations,
  onOpenPlotsStage,
}: InputDoseStageProps) {
  const requiresWeight = isWeightBasedDoseUnit(profile.units.dose);
  const primaryDose = profile.dosingEvents[0]?.amount ?? null;
  const blqResolution = useMemo(
    () => resolveBlqPolicy(profile.observations, profile.blqPolicy),
    [profile.observations, profile.blqPolicy],
  );
  const blqEntryById = useMemo(
    () => new Map(blqResolution.entries.map((entry) => [entry.observation.id, entry])),
    [blqResolution.entries],
  );

  const computedTotalMassMg =
    primaryDose !== null &&
    primaryDose > 0 &&
    (!requiresWeight || (profile.bodyWeightKg !== null && profile.bodyWeightKg > 0))
      ? normalizeDoseToMg(primaryDose, profile.units.dose, profile.bodyWeightKg)
      : null;

  return (
    <section className="pk-input-grid" aria-label="Input and Dose">
      <div className="pk-stack">
        <PresetSelector activePresetId={activePresetId} onSelectPreset={onSelectPreset} />

        <TabularImportPanel
          activeImport={activeImport}
          onImportRawText={onImportRawText}
          onUpdateMapping={onUpdateImportMapping}
          onSelectSubjectId={onSelectImportSubjectId}
          onDismissImport={onDismissImport}
        />

        <div className="md-surface-card">
          <div className="pk-card-header">
            <div>
              <h2 className="pk-card-title">Profile &amp; Dose Setup</h2>
              <p className="pk-card-description">
                Enter Dose and explicit units. Administration Route, infusion duration, and
                bioavailability are inferred or refined after plotting.
              </p>
            </div>
          </div>

          <div className="pk-form-grid">
            <label className="md-field">
              <span className="md-field-label">Subject ID</span>
              <input
                type="text"
                className="md-input"
                value={profile.subjectId}
                onChange={(event) => onChangeSubjectId(event.target.value)}
                placeholder="SUBJ-01"
              />
            </label>

            <label className="md-field">
              <span className="md-field-label">Dose</span>
              <input
                type="text"
                inputMode="decimal"
                className="md-input"
                value={doseInput}
                onChange={(event) => onChangeDoseInput(event.target.value)}
                placeholder="e.g. 500"
              />
            </label>
          </div>

          <div className="pk-form-grid-3" style={{ marginTop: 14 }}>
            <label className="md-field">
              <span className="md-field-label">Dose unit</span>
              <select
                className="md-select"
                value={profile.units.dose}
                onChange={(event) => onChangeUnits({ dose: event.target.value as DoseUnit })}
              >
                {DOSE_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </label>

            <label className="md-field">
              <span className="md-field-label">Time unit</span>
              <select
                className="md-select"
                value={profile.units.time}
                onChange={(event) => onChangeUnits({ time: event.target.value as TimeUnit })}
              >
                {TIME_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </label>

            <label className="md-field">
              <span className="md-field-label">Concentration unit</span>
              <select
                className="md-select"
                value={profile.units.concentration}
                onChange={(event) =>
                  onChangeUnits({ concentration: event.target.value as ConcentrationUnit })
                }
              >
                {CONCENTRATION_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {requiresWeight && (
            <div className="pk-weight-callout">
              <label className="md-field">
                <span className="md-field-label">Body Weight (kg)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  className="md-input"
                  value={bodyWeightInput}
                  onChange={(event) => onChangeBodyWeightInput(event.target.value)}
                  placeholder="e.g. 70"
                />
              </label>
              <div className="pk-weight-summary">
                {computedTotalMassMg !== null
                  ? `Total dose: ${formatNumericValue(computedTotalMassMg)} mg`
                  : 'Required for weight-based dose'}
              </div>
            </div>
          )}

          {!requiresWeight && computedTotalMassMg !== null && (
            <p className="pk-helper-note">
              Normalized administered dose:{' '}
              <strong>{formatNumericValue(computedTotalMassMg)} mg</strong>
            </p>
          )}
        </div>

        <div className="md-surface-card">
          <div className="pk-card-header">
            <div>
              <h2 className="pk-card-title">Concentration–Time Profile Observations</h2>
              <p className="pk-card-description">
                Type numeric concentrations or enter BLQ / &lt;LLOQ / 0. At least 3 positive
                non-BLQ Observations unlock plotting.
              </p>
            </div>
            <div className="pk-table-actions">
              <button type="button" className="md-btn md-btn-text" onClick={onSortObservations}>
                Sort by time
              </button>
              <button
                type="button"
                className="md-btn md-btn-tonal"
                onClick={() => onAddObservation()}
              >
                + Add observation
              </button>
            </div>
          </div>

          <BlqPolicyControl
            policy={profile.blqPolicy}
            summary={blqResolution.summary}
            onChangePolicy={onChangeBlqPolicy}
          />

          <div className="pk-table-wrap">
            <table className="pk-obs-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Time ({profile.units.time})</th>
                  <th scope="col">Concentration ({profile.units.concentration})</th>
                  <th scope="col">Status</th>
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
                            onUpdateDraft(draft.id, { timeInput: event.target.value })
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
                            onUpdateDraft(draft.id, { concentrationInput: event.target.value })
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
                          onClick={() => onUpdateDraft(draft.id, { excluded: !draft.excluded })}
                        >
                          {statusLabel}
                        </button>
                      </td>
                      <td>
                        <div className="pk-row-actions">
                          <button
                            type="button"
                            className="md-icon-btn"
                            aria-label={`Insert observation below ${index + 1}`}
                            title="Insert observation below"
                            onClick={() => onAddObservation(draft.id)}
                          >
                            +
                          </button>
                          <button
                            type="button"
                            className="md-icon-btn md-icon-btn-danger"
                            aria-label={`Delete observation ${index + 1}`}
                            title="Delete observation"
                            onClick={() => onDeleteObservation(draft.id)}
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
      </div>

      <div className="pk-stack">
        <div
          data-testid="gate-status-banner"
          className={
            gate.ready
              ? 'pk-gate-banner pk-gate-banner-ready'
              : 'pk-gate-banner pk-gate-banner-blocked'
          }
        >
          <div>
            <h2 className="pk-gate-title">
              {gate.ready
                ? 'Concentration–Time Profile Ready'
                : 'Complete Required Inputs to Unlock Plots'}
            </h2>
            {gate.ready ? (
              <p className="pk-card-description" style={{ color: 'inherit' }}>
                {gate.activeObservationCount} positive Observations ready for Linear and Semi-Log
                inspection.
              </p>
            ) : (
              <ul className="pk-gate-list">
                {gate.issues.map((issue) => (
                  <li key={issue.code}>{issue.message}</li>
                ))}
              </ul>
            )}
          </div>

          {gate.ready && (
            <button type="button" className="md-btn md-btn-filled" onClick={onOpenPlotsStage}>
              Open Plot &amp; Model ID
            </button>
          )}
        </div>

        {gate.ready && (
          <div className="pk-plots-pair">
            <ConcentrationTimePlot profile={profile} scale="linear" compact />
            <ConcentrationTimePlot profile={profile} scale="semi-log" compact />
          </div>
        )}
      </div>
    </section>
  );
}

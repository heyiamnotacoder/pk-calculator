import {
  CONCENTRATION_UNITS,
  DOSE_UNITS,
  TIME_UNITS,
  isWeightBasedDoseUnit,
  normalizeDoseToMg,
  parseConcentrationInput,
  type ConcentrationTimeProfile,
  type ConcentrationUnit,
  type DoseUnit,
  type ProfileGateResult,
  type TimeUnit,
} from '../../pk';
import { ConcentrationTimePlot } from '../charts/ConcentrationTimePlot';
import { formatNumericValue } from '../charts/plotScales';
import { type ObservationDraftRow } from './observationDrafts';

export interface InputDoseStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly draftRows: readonly ObservationDraftRow[];
  readonly doseInput: string;
  readonly bodyWeightInput: string;
  readonly gate: ProfileGateResult;
  readonly onChangeSubjectId: (subjectId: string) => void;
  readonly onChangeDoseInput: (raw: string) => void;
  readonly onChangeBodyWeightInput: (raw: string) => void;
  readonly onChangeTimeUnit: (unit: TimeUnit) => void;
  readonly onChangeConcentrationUnit: (unit: ConcentrationUnit) => void;
  readonly onChangeDoseUnit: (unit: DoseUnit) => void;
  readonly onUpdateDraftRow: (
    id: string,
    patch: Partial<Pick<ObservationDraftRow, 'timeInput' | 'concentrationInput' | 'excluded'>>,
  ) => void;
  readonly onAddRow: (afterRowId?: string) => void;
  readonly onDeleteRow: (id: string) => void;
  readonly onSortRowsByTime: () => void;
  readonly onOpenPlotsStage: () => void;
}

export function InputDoseStage({
  profile,
  draftRows,
  doseInput,
  bodyWeightInput,
  gate,
  onChangeSubjectId,
  onChangeDoseInput,
  onChangeBodyWeightInput,
  onChangeTimeUnit,
  onChangeConcentrationUnit,
  onChangeDoseUnit,
  onUpdateDraftRow,
  onAddRow,
  onDeleteRow,
  onSortRowsByTime,
  onOpenPlotsStage,
}: InputDoseStageProps) {
  const requiresWeight = isWeightBasedDoseUnit(profile.units.dose);
  const primaryDose = profile.dosingEvents[0]?.amount ?? null;

  const computedTotalMassMg =
    primaryDose !== null &&
    primaryDose > 0 &&
    (!requiresWeight || (profile.bodyWeightKg !== null && profile.bodyWeightKg > 0))
      ? normalizeDoseToMg(primaryDose, profile.units.dose, profile.bodyWeightKg)
      : null;

  return (
    <section className="pk-input-grid" aria-label="Input and Dose">
      <div className="pk-stack">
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
                onChange={(event) => onChangeDoseUnit(event.target.value as DoseUnit)}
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
                onChange={(event) => onChangeTimeUnit(event.target.value as TimeUnit)}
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
                  onChangeConcentrationUnit(event.target.value as ConcentrationUnit)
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
              Normalized administered dose: <strong>{formatNumericValue(computedTotalMassMg)} mg</strong>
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
              <button type="button" className="md-btn md-btn-text" onClick={onSortRowsByTime}>
                Sort by time
              </button>
              <button type="button" className="md-btn md-btn-tonal" onClick={() => onAddRow()}>
                + Add observation
              </button>
            </div>
          </div>

          <div className="pk-table-wrap">
            <table className="pk-obs-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Time ({profile.units.time})</th>
                  <th scope="col">Concentration ({profile.units.concentration})</th>
                  <th scope="col">Status</th>
                  <th scope="col" aria-label="Row actions" />
                </tr>
              </thead>
              <tbody>
                {draftRows.map((row, index) => {
                  const isBlank =
                    row.timeInput.trim() === '' && row.concentrationInput.trim() === '';
                  const parsedConc = parseConcentrationInput(row.concentrationInput);

                  let statusText = 'Empty';
                  let statusClass = 'pk-obs-badge pk-obs-badge-empty';
                  if (!isBlank) {
                    if (row.excluded) {
                      statusText = 'Excluded';
                      statusClass = 'pk-obs-badge pk-obs-badge-excluded';
                    } else if (parsedConc.blq) {
                      statusText = 'BLQ';
                      statusClass = 'pk-obs-badge pk-obs-badge-blq';
                    } else if (parsedConc.concentration !== null && parsedConc.concentration > 0) {
                      statusText = 'Active';
                      statusClass = 'pk-obs-badge pk-obs-badge-active';
                    } else {
                      statusText = 'Incomplete';
                      statusClass = 'pk-obs-badge pk-obs-badge-empty';
                    }
                  }

                  return (
                    <tr key={row.id}>
                      <td className="pk-obs-index">{index + 1}</td>
                      <td>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="pk-table-input"
                          aria-label={`Observation time row ${index + 1}`}
                          value={row.timeInput}
                          onChange={(event) =>
                            onUpdateDraftRow(row.id, { timeInput: event.target.value })
                          }
                          placeholder="0.5"
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="pk-table-input"
                          aria-label={`Observation concentration row ${index + 1}`}
                          value={row.concentrationInput}
                          onChange={(event) =>
                            onUpdateDraftRow(row.id, { concentrationInput: event.target.value })
                          }
                          placeholder="12.4 or BLQ"
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className={statusClass}
                          disabled={isBlank}
                          title={row.excluded ? 'Include observation' : 'Exclude observation'}
                          onClick={() => onUpdateDraftRow(row.id, { excluded: !row.excluded })}
                        >
                          {statusText}
                        </button>
                      </td>
                      <td>
                        <div className="pk-row-actions">
                          <button
                            type="button"
                            className="md-icon-btn"
                            aria-label={`Insert observation below row ${index + 1}`}
                            title="Insert row below"
                            onClick={() => onAddRow(row.id)}
                          >
                            +
                          </button>
                          <button
                            type="button"
                            className="md-icon-btn md-icon-btn-danger"
                            aria-label={`Delete observation row ${index + 1}`}
                            title="Delete observation"
                            onClick={() => onDeleteRow(row.id)}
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

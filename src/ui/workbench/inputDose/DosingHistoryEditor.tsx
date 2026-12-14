import { type Dispatch } from 'react';
import { ArrowUpDown, Plus, Repeat, Trash2 } from 'lucide-react';
import { type ProfileUnits } from '../../../pk';
import { formatNumericValue } from '../../format';
import {
  parseQuickRepeatDraft,
  type DosingEventDraft,
  type QuickRepeatDraft,
} from '../state/dosingDrafts';
import { type WorkbenchAction } from '../state/workbenchReducer';

export interface DosingHistoryEditorProps {
  readonly units: ProfileUnits;
  readonly dosingDrafts: readonly DosingEventDraft[];
  readonly quickRepeat: QuickRepeatDraft;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

export function DosingHistoryEditor({
  units,
  dosingDrafts,
  quickRepeat,
  dispatch,
}: DosingHistoryEditorProps) {
  const parsedSpec = parseQuickRepeatDraft(quickRepeat);

  const previewText = parsedSpec
    ? parsedSpec.loadingDose !== null && parsedSpec.loadingDose !== undefined
      ? `D1: ${formatNumericValue(parsedSpec.loadingDose)} ${units.dose} at 0 ${units.time}, then ${formatNumericValue(parsedSpec.maintenanceDose)} ${units.dose} q${formatNumericValue(parsedSpec.interval)}${units.time} × ${parsedSpec.doseCount - 1} (${parsedSpec.doseCount} total doses)`
      : `${formatNumericValue(parsedSpec.maintenanceDose)} ${units.dose} q${formatNumericValue(parsedSpec.interval)}${units.time} × ${parsedSpec.doseCount} doses`
    : 'Enter positive Maintenance Dose, Interval (τ), and Total Doses (≥ 2) to generate.';

  return (
    <div className="pk-dosing-history-section" data-testid="dosing-history-editor">
      <div className="pk-quick-repeat-box" data-testid="quick-repeat-generator">
        <div className="pk-quick-repeat-header">
          <span className="pk-quick-repeat-title">
            <Repeat size={14} strokeWidth={2.2} aria-hidden="true" />
            Quick-Repeat Schedule Generator
          </span>
          <button
            type="button"
            className="md-btn md-btn-tonal md-btn-sm"
            disabled={parsedSpec === null}
            onClick={() => dispatch({ type: 'APPLY_QUICK_REPEAT_SCHEDULE' })}
          >
            Generate schedule
          </button>
        </div>

        <div className="pk-quick-repeat-grid">
          <label className="md-field">
            <span className="md-field-label">Loading dose (optional)</span>
            <input
              type="text"
              inputMode="decimal"
              className="md-input pk-mono-cell"
              value={quickRepeat.loadingDoseInput}
              onChange={(event) =>
                dispatch({
                  type: 'UPDATE_QUICK_REPEAT_DRAFT',
                  patch: { loadingDoseInput: event.target.value },
                })
              }
              placeholder="Same as D"
            />
          </label>

          <label className="md-field">
            <span className="md-field-label">Maintenance dose ({units.dose})</span>
            <input
              type="text"
              inputMode="decimal"
              className="md-input pk-mono-cell"
              value={quickRepeat.maintenanceDoseInput}
              onChange={(event) =>
                dispatch({
                  type: 'UPDATE_QUICK_REPEAT_DRAFT',
                  patch: { maintenanceDoseInput: event.target.value },
                })
              }
              placeholder="e.g. 500"
            />
          </label>

          <label className="md-field">
            <span className="md-field-label">Dosing Interval τ ({units.time})</span>
            <input
              type="text"
              inputMode="decimal"
              className="md-input pk-mono-cell"
              value={quickRepeat.intervalInput}
              onChange={(event) =>
                dispatch({
                  type: 'UPDATE_QUICK_REPEAT_DRAFT',
                  patch: { intervalInput: event.target.value },
                })
              }
              placeholder="e.g. 12"
            />
          </label>

          <label className="md-field">
            <span className="md-field-label">Total doses (N)</span>
            <input
              type="text"
              inputMode="numeric"
              className="md-input pk-mono-cell"
              value={quickRepeat.doseCountInput}
              onChange={(event) =>
                dispatch({
                  type: 'UPDATE_QUICK_REPEAT_DRAFT',
                  patch: { doseCountInput: event.target.value },
                })
              }
              placeholder="e.g. 4"
            />
          </label>

          <label className="md-field">
            <span className="md-field-label">T_inf ({units.time}, opt.)</span>
            <input
              type="text"
              inputMode="decimal"
              className="md-input pk-mono-cell"
              value={quickRepeat.infusionDurationInput}
              onChange={(event) =>
                dispatch({
                  type: 'UPDATE_QUICK_REPEAT_DRAFT',
                  patch: { infusionDurationInput: event.target.value },
                })
              }
              placeholder="Auto / Bolus"
            />
          </label>
        </div>

        <p className="pk-helper-note pk-quick-repeat-preview">{previewText}</p>
      </div>

      <div className="pk-dosing-table-header">
        <span className="pk-dosing-table-title">
          Dosing Events ({dosingDrafts.length})
        </span>
        <div className="pk-table-actions">
          <button
            type="button"
            className="md-btn md-btn-outlined md-btn-sm"
            onClick={() => dispatch({ type: 'SORT_DOSING_EVENTS' })}
          >
            <ArrowUpDown size={13} aria-hidden="true" />
            Sort by time
          </button>
          <button
            type="button"
            className="md-btn md-btn-tonal md-btn-sm"
            onClick={() => dispatch({ type: 'ADD_DOSING_EVENT' })}
          >
            <Plus size={14} aria-hidden="true" />
            Add dose
          </button>
        </div>
      </div>

      <div className="pk-table-wrap">
        <table className="pk-obs-table" aria-label="Dosing Events table">
          <thead>
            <tr>
              <th scope="col">Event</th>
              <th scope="col">Time ({units.time})</th>
              <th scope="col">Amount ({units.dose})</th>
              <th scope="col">T_inf ({units.time}, opt.)</th>
              <th scope="col" aria-label="Dosing Event actions" />
            </tr>
          </thead>
          <tbody>
            {dosingDrafts.map((draft, index) => (
              <tr key={draft.id}>
                <td className="pk-obs-index">D{index + 1}</td>
                <td>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="pk-table-input"
                    aria-label={`Dosing event ${index + 1} time`}
                    value={draft.timeInput}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_DOSING_DRAFT',
                        id: draft.id,
                        patch: { timeInput: event.target.value },
                      })
                    }
                    placeholder={index === 0 ? '0' : '12'}
                  />
                </td>
                <td>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="pk-table-input"
                    aria-label={`Dosing event ${index + 1} amount`}
                    value={draft.amountInput}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_DOSING_DRAFT',
                        id: draft.id,
                        patch: { amountInput: event.target.value },
                      })
                    }
                    placeholder="500"
                  />
                </td>
                <td>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="pk-table-input"
                    aria-label={`Dosing event ${index + 1} infusion duration`}
                    value={draft.infusionDurationInput}
                    onChange={(event) =>
                      dispatch({
                        type: 'UPDATE_DOSING_DRAFT',
                        id: draft.id,
                        patch: { infusionDurationInput: event.target.value },
                      })
                    }
                    placeholder="Optional"
                  />
                </td>
                <td>
                  <div className="pk-row-actions">
                    <button
                      type="button"
                      className="md-icon-btn"
                      aria-label={`Insert dosing event after D${index + 1}`}
                      title="Insert Dosing Event after"
                      onClick={() => dispatch({ type: 'ADD_DOSING_EVENT', afterId: draft.id })}
                    >
                      <Plus size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="md-icon-btn md-icon-btn-danger"
                      aria-label={`Delete dosing event ${index + 1}`}
                      title="Delete Dosing Event"
                      onClick={() => dispatch({ type: 'DELETE_DOSING_EVENT', id: draft.id })}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="pk-helper-note">
        All Dosing Events share one Administration Route and optional bioavailability (F).
        Observations at exact subsequent dose timestamps are evaluated as pre-dose troughs C(t⁻).
      </p>
    </div>
  );
}

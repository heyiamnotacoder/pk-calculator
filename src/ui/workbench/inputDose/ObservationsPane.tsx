import { useId, useState, type Dispatch } from 'react';
import { ArrowUpDown, Plus, Table2 } from 'lucide-react';
import { type ConcentrationTimeProfile, type NcaResult } from '../../../pk';
import {
  ConnectedButtonGroup,
  type ConnectedButtonGroupOption,
} from '../../components/ConnectedButtonGroup';
import { ObservationInputTable } from './ObservationInputTable';
import { PresetSelector } from './PresetSelector';
import { TabularImportPanel, type TabularImportController } from './TabularImportPanel';
import {
  type ObservationInputMode,
  type WorkbenchAction,
  type WorkbenchState,
} from '../state/workbenchReducer';

const OBSERVATION_INPUT_OPTIONS: readonly ConnectedButtonGroupOption<ObservationInputMode>[] = [
  { value: 'manual', label: 'Manual Entry' },
  { value: 'file', label: 'Upload CSV/TSV' },
  { value: 'paste', label: 'Paste Data' },
  { value: 'presets', label: 'Presets' },
];

export type ObservationsPaneState = Pick<
  WorkbenchState,
  'observationInputMode' | 'drafts' | 'activePresetId' | 'presetFillRevision'
>;

export interface ObservationsPaneProps {
  readonly state: ObservationsPaneState;
  readonly profile: ConcentrationTimeProfile;
  readonly nca: NcaResult | null;
  readonly tabularImport: TabularImportController;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

/**
 * Single Concentration–Time Observations pane combining the four entry methods (Manual Entry,
 * Upload CSV/TSV, Paste Data, and Presets) behind a pill switcher. Selecting a preset populates
 * and displays the live Concentration–Time table directly underneath the preset chips.
 */
export function ObservationsPane({
  state,
  profile,
  nca,
  tabularImport,
  dispatch,
}: ObservationsPaneProps) {
  const { observationInputMode: inputMode, drafts, activePresetId, presetFillRevision } = state;
  const headingId = useId();
  const [pasteText, setPasteText] = useState('');
  const showPresetTable = activePresetId !== null || presetFillRevision > 0;
  const showObservationsTable = inputMode === 'manual' || (inputMode === 'presets' && showPresetTable);
  const observationsTable = (
    <ObservationInputTable profile={profile} drafts={drafts} nca={nca} dispatch={dispatch} />
  );

  return (
    <section className="md-surface-card pk-obs-pane" aria-labelledby={headingId}>
      <div className="pk-card-header">
        <div>
          <h2 id={headingId} className="pk-card-title flex items-center gap-2">
            <Table2
              size={16}
              strokeWidth={2.2}
              className="text-[var(--md-sys-color-primary)]"
              aria-hidden="true"
            />
            Concentration–Time Observations
          </h2>
          <p className="pk-card-description">
            Choose an entry method below. BLQ, &lt;LLOQ and 0 are accepted. Three positive
            Observations unlock plotting.
          </p>
        </div>

        {showObservationsTable && (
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
        )}
      </div>

      <div className="pk-obs-mode-bar">
        <ConnectedButtonGroup
          label="Observation input method"
          options={OBSERVATION_INPUT_OPTIONS}
          value={inputMode}
          onChange={(mode) => dispatch({ type: 'SET_OBSERVATION_INPUT_MODE', mode })}
          fill
        />
      </div>

      <div key={inputMode} className="pk-obs-mode-panel">
        {inputMode === 'manual' && observationsTable}

        {(inputMode === 'file' || inputMode === 'paste') && (
          <TabularImportPanel
            mode={inputMode}
            controller={tabularImport}
            pasteText={pasteText}
            onPasteTextChange={setPasteText}
          />
        )}

        {inputMode === 'presets' && (
          <>
            <PresetSelector
              activePresetId={activePresetId}
              onSelectPreset={(presetId) => dispatch({ type: 'SELECT_PRESET', presetId })}
            />
            {showPresetTable && (
              <div
                key={`preset-table-${presetFillRevision}`}
                className="pk-preset-table-section"
                data-testid="preset-observations-table"
                data-preset-filled={
                  activePresetId !== null && presetFillRevision > 0 ? 'true' : undefined
                }
              >
                {observationsTable}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

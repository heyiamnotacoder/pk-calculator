import { useId, useState, type Dispatch } from 'react';
import { ArrowUpDown, Plus, Table2 } from 'lucide-react';
import { type ConcentrationTimeProfile, type NcaResult, type PresetId } from '../../pk';
import {
  ConnectedButtonGroup,
  type ConnectedButtonGroupOption,
} from '../components/ConnectedButtonGroup';
import { ObservationInputTable } from './ObservationInputTable';
import { type ObservationDraft } from './observationDrafts';
import { PresetSelector } from './PresetSelector';
import { TabularImportPanel, type TabularImportController } from './TabularImportPanel';
import {
  hasPopulatedDrafts,
  type ObservationInputMode,
  type WorkbenchAction,
} from './workbenchReducer';

const OBSERVATION_INPUT_OPTIONS: readonly ConnectedButtonGroupOption<ObservationInputMode>[] = [
  { value: 'manual', label: 'Manual Entry' },
  { value: 'file', label: 'Upload CSV/TSV' },
  { value: 'paste', label: 'Paste Data' },
  { value: 'presets', label: 'Presets' },
];

export interface ObservationsPaneProps {
  readonly inputMode: ObservationInputMode;
  readonly profile: ConcentrationTimeProfile;
  readonly drafts: readonly ObservationDraft[];
  readonly nca: NcaResult | null;
  readonly activePresetId: PresetId | null;
  readonly presetLoadSeq: number;
  readonly tabularImport: TabularImportController;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

/**
 * Single Concentration–Time Observations pane combining the four entry methods (Manual Entry,
 * Upload CSV/TSV, Paste Data, and Presets) behind a pill switcher. Selecting a preset populates
 * and displays the live Concentration–Time table directly underneath the preset chips.
 */
export function ObservationsPane({
  inputMode,
  profile,
  drafts,
  nca,
  activePresetId,
  presetLoadSeq,
  tabularImport,
  dispatch,
}: ObservationsPaneProps) {
  const headingId = useId();
  const [pasteText, setPasteText] = useState('');
  const showObservationsTable =
    inputMode === 'manual' ||
    (inputMode === 'presets' && (activePresetId !== null || hasPopulatedDrafts(drafts)));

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
        {inputMode === 'manual' && (
          <ObservationInputTable profile={profile} drafts={drafts} nca={nca} dispatch={dispatch} />
        )}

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
            {showObservationsTable && (
              <div
                key={`preset-table-${presetLoadSeq}`}
                className="pk-preset-table-section"
                data-testid="preset-observations-table"
                data-preset-filled={presetLoadSeq > 0 ? 'true' : undefined}
              >
                <ObservationInputTable
                  profile={profile}
                  drafts={drafts}
                  nca={nca}
                  dispatch={dispatch}
                />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

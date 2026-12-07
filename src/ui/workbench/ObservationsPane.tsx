import { useId, type Dispatch } from 'react';
import { ArrowUpDown, Plus, Table2 } from 'lucide-react';
import { type ConcentrationTimeProfile, type NcaResult, type PresetId } from '../../pk';
import { ObservationInputTable } from './ObservationInputTable';
import { type ObservationDraft } from './observationDrafts';
import { PresetSelector } from './PresetSelector';
import { TabularImportPanel, type TabularImportController } from './TabularImportPanel';
import { type WorkbenchAction } from './workbenchReducer';

export interface ObservationsPaneProps {
  readonly profile: ConcentrationTimeProfile;
  readonly drafts: readonly ObservationDraft[];
  readonly nca: NcaResult | null;
  readonly activePresetId: PresetId | null;
  readonly tabularImport: TabularImportController;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

/**
 * Every way to fill the Observations (typing, file, paste, preset) and the BLQ Policy that
 * reads them, in one pane. The table comes first; presets stay last (design rules §1).
 * Each section owns its own behaviour; this only lays them out.
 */
export function ObservationsPane({
  profile,
  drafts,
  nca,
  activePresetId,
  tabularImport,
  dispatch,
}: ObservationsPaneProps) {
  const headingId = useId();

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
            Type values, import a file, paste from a spreadsheet, or load a preset. BLQ, &lt;LLOQ
            and 0 are accepted. Three positive Observations unlock plotting.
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

      <ObservationInputTable profile={profile} drafts={drafts} nca={nca} dispatch={dispatch} />

      <TabularImportPanel controller={tabularImport} />

      <PresetSelector
        activePresetId={activePresetId}
        onSelectPreset={(presetId) => dispatch({ type: 'SELECT_PRESET', presetId })}
      />
    </section>
  );
}

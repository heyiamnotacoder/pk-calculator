import { FlaskConical } from 'lucide-react';
import { groupTextbookPresets, TEXTBOOK_PRESETS, type PresetId } from '../../../pk';

export interface PresetSelectorProps {
  readonly activePresetId: PresetId | null;
  readonly onSelectPreset: (presetId: PresetId) => void;
}

const PRESET_GROUPS = groupTextbookPresets();

export function PresetSelector({ activePresetId, onSelectPreset }: PresetSelectorProps) {
  const activePreset = activePresetId
    ? TEXTBOOK_PRESETS.find((preset) => preset.id === activePresetId)
    : undefined;

  return (
    <div className="pk-obs-mode-content">
      <h3 className="pk-pane-section-title">
        <FlaskConical size={13} strokeWidth={2.1} aria-hidden="true" />
        Verification presets
      </h3>
      <div className="pk-preset-groups" role="group" aria-label="Textbook verification presets">
        {PRESET_GROUPS.map((group) => {
          const labelId = `pk-preset-group-${group.id}`;
          return (
            <div key={group.id} className="pk-preset-group" role="group" aria-labelledby={labelId}>
              <span id={labelId} className="pk-preset-group-label">
                {group.label}
              </span>
              <div className="pk-preset-chips">
                {group.presets.map((preset) => {
                  const isSelected = preset.id === activePresetId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={isSelected}
                      className={isSelected ? 'md-chip md-chip-selected' : 'md-chip'}
                      onClick={() => onSelectPreset(preset.id)}
                      title={preset.summary}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {activePreset && (
        <p className="pk-preset-summary" data-testid="active-preset-summary">
          <strong>{activePreset.name}:</strong> {activePreset.summary}
        </p>
      )}
    </div>
  );
}

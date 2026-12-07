import { FlaskConical } from 'lucide-react';
import { TEXTBOOK_PRESETS, type PresetId } from '../../pk';

export interface PresetSelectorProps {
  readonly activePresetId: PresetId | null;
  readonly onSelectPreset: (presetId: PresetId) => void;
}

export function PresetSelector({ activePresetId, onSelectPreset }: PresetSelectorProps) {
  const activePreset = activePresetId
    ? TEXTBOOK_PRESETS.find((preset) => preset.id === activePresetId)
    : undefined;

  return (
    <div className="pk-pane-section pk-preset-section">
      <span className="md-field-label flex items-center gap-1.5">
        <FlaskConical size={13} strokeWidth={2.1} aria-hidden="true" />
        Verification presets
      </span>
      <div className="pk-preset-chips" role="group" aria-label="Textbook verification presets">
        {TEXTBOOK_PRESETS.map((preset) => {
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
      {activePreset && (
        <p className="pk-preset-summary" data-testid="active-preset-summary">
          <strong>{activePreset.name}:</strong> {activePreset.summary}
        </p>
      )}
    </div>
  );
}

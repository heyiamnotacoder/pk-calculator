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
    <div className="md-surface-card pk-presets-card">
      <div className="pk-card-header pk-presets-header">
        <div>
          <h2 className="pk-card-title">Textbook Verification Presets</h2>
          <p className="pk-card-description">
            Load a classic single-dose Concentration–Time Profile in one click to verify plotting
            and kinetic curvature.
          </p>
        </div>
      </div>

      <div
        className="pk-preset-chips"
        role="group"
        aria-label="Textbook verification presets"
      >
        {TEXTBOOK_PRESETS.map((preset) => {
          const isSelected = preset.id === activePresetId;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={isSelected}
              className={
                isSelected ? 'md-chip md-chip-selected' : 'md-chip'
              }
              onClick={() => onSelectPreset(preset.id)}
              title={preset.summary}
            >
              {preset.shortLabel}
            </button>
          );
        })}
      </div>

      {activePreset && (
        <p className="pk-helper-note" data-testid="active-preset-summary">
          <strong>{activePreset.name}:</strong> {activePreset.summary}
        </p>
      )}
    </div>
  );
}

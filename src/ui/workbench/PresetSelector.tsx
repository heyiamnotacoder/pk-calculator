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
    <div className="pk-presets-footer-strip">
      <div className="flex flex-col gap-1">
        <span className="pk-presets-footer-label flex items-center gap-2">
          <FlaskConical size={14} strokeWidth={2.1} aria-hidden="true" />
          Need sample data? Load a verification preset:
        </span>
        {activePreset && (
          <p className="m-0 text-xs text-[var(--md-sys-color-on-surface-variant)]" data-testid="active-preset-summary">
            <strong>{activePreset.name}:</strong> {activePreset.summary}
          </p>
        )}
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
}

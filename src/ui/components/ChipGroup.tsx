export interface ChipGroupOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export interface ChipGroupProps<T extends string> {
  readonly label: string;
  readonly options: readonly ChipGroupOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}

/**
 * Material 3 Expressive single-select chip group for 6+ short options (ADR 0004).
 * For 2-5 options, prefer ConnectedButtonGroup.
 */
export function ChipGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: ChipGroupProps<T>) {
  return (
    <div className="pk-preset-chips" role="group" aria-label={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            className={selected ? 'md-chip md-chip-selected' : 'md-chip'}
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

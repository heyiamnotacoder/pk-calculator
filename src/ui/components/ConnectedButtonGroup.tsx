import { clsx } from 'clsx';
import './ConnectedButtonGroup.css';

export interface ConnectedButtonGroupOption<T> {
  readonly value: T;
  readonly label: string;
}

export interface ConnectedButtonGroupProps<T> {
  /** Accessible name of the group. */
  readonly label: string;
  readonly options: readonly ConnectedButtonGroupOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  /** Span the container with equal-width segments instead of hugging the labels. */
  readonly fill?: boolean;
  readonly className?: string;
}

/**
 * M3 Expressive connected button group, single-select with a selection always present.
 * Replaces the deprecated M3 segmented button.
 */
export function ConnectedButtonGroup<T>({
  label,
  options,
  value,
  onChange,
  fill = false,
  className,
}: ConnectedButtonGroupProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={clsx('md-connected-group', fill && 'md-connected-group--fill', className)}
    >
      {options.map((option, index) => {
        const selected = Object.is(option.value, value);
        return (
          <button
            // Options are a fixed, ordered list; labels can repeat (e.g. mg/day for both Vmax periods).
            key={index}
            type="button"
            aria-pressed={selected}
            className="md-connected-group__button"
            onClick={() => {
              if (!selected) onChange(option.value);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

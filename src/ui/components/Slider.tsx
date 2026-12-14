import { useId } from 'react';
import './Slider.css';

export interface SliderProps {
  /** Visible label; also the slider's accessible name. */
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  /** How assistive tech reads the value, with its unit (e.g. "6 hours"). */
  readonly valueText: string;
  readonly onChange: (value: number) => void;
}

/** M3 slider: a labelled, single-thumb continuous range input. */
export function Slider({ label, min, max, step, value, valueText, onChange }: SliderProps) {
  const id = useId();
  return (
    <div className="md-slider">
      <label className="md-slider-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="md-slider-input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={valueText}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

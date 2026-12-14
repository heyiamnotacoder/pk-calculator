import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Slider } from './Slider';

function renderSlider(onChange = vi.fn()) {
  render(
    <Slider
      label="Half-life"
      min={1.5}
      max={18}
      step={0.5}
      value={6}
      valueText="6 hours"
      onChange={onChange}
    />,
  );
  return onChange;
}

describe('Slider', () => {
  it('is named by its visible label and announces the value text', () => {
    renderSlider();

    const slider = screen.getByRole('slider', { name: 'Half-life' });
    expect(slider).toHaveAttribute('aria-valuetext', '6 hours');
    expect(slider).toHaveValue('6');
  });

  it('reports the new value as a number', () => {
    const onChange = renderSlider();

    fireEvent.change(screen.getByRole('slider', { name: 'Half-life' }), { target: { value: '7.5' } });

    expect(onChange).toHaveBeenCalledWith(7.5);
  });
});

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChipGroup, type ChipGroupOption } from './ChipGroup';

const OPTIONS: readonly ChipGroupOption<string>[] = [
  { value: '0', label: 'D1' },
  { value: '1', label: 'D2' },
  { value: '2', label: 'D3' },
  { value: '3', label: 'D4' },
  { value: '4', label: 'D5' },
  { value: '5', label: 'D6' },
];

describe('ChipGroup', () => {
  it('renders an accessible group of chips with aria-pressed reflecting the selected value', () => {
    render(<ChipGroup label="NCA Dosing Interval" options={OPTIONS} value="5" onChange={vi.fn()} />);

    const group = screen.getByRole('group', { name: 'NCA Dosing Interval' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons).toHaveLength(6);
    expect(within(group).getByRole('button', { name: 'D6' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(group).getByRole('button', { name: 'D1' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('calls onChange with the clicked chip value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<ChipGroup label="NCA Dosing Interval" options={OPTIONS} value="5" onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: 'D3' }));
    expect(onChange).toHaveBeenCalledWith('2');
  });
});

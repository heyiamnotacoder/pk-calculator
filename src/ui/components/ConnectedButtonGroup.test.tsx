import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConnectedButtonGroup } from './ConnectedButtonGroup';

type Route = 'iv-bolus' | 'oral' | null;

const OPTIONS = [
  { value: null, label: 'Auto' },
  { value: 'iv-bolus', label: 'IV Bolus' },
  { value: 'oral', label: 'Oral' },
] as const satisfies readonly { value: Route; label: string }[];

function renderGroup(value: Route, onChange = vi.fn()) {
  render(
    <ConnectedButtonGroup<Route>
      label="Administration Route"
      options={OPTIONS}
      value={value}
      onChange={onChange}
    />,
  );
  return onChange;
}

describe('ConnectedButtonGroup', () => {
  it('renders a labelled group with one button per option', () => {
    renderGroup('iv-bolus');

    const group = screen.getByRole('group', { name: 'Administration Route' });
    expect(group.querySelectorAll('button')).toHaveLength(3);
  });

  it('marks only the selected option as pressed', () => {
    renderGroup('iv-bolus');

    expect(screen.getByRole('button', { name: 'IV Bolus' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Oral' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('reports the clicked option value, including a null value', async () => {
    const onChange = renderGroup('oral');

    await userEvent.click(screen.getByRole('button', { name: 'Auto' }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('does not report a click on the already selected option', async () => {
    const onChange = renderGroup('oral');

    await userEvent.click(screen.getByRole('button', { name: 'Oral' }));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('never submits an enclosing form', async () => {
    const onSubmit = vi.fn((e: Event) => e.preventDefault());
    render(
      <form onSubmit={(e) => onSubmit(e.nativeEvent)}>
        <ConnectedButtonGroup<Route>
          label="Administration Route"
          options={OPTIONS}
          value={null}
          onChange={vi.fn()}
        />
      </form>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Oral' }));

    expect(onSubmit).not.toHaveBeenCalled();
  });
});

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PROFILE_STORAGE_KEY, createMemoryStorageAdapter } from '../storage/profileStorage';
import { App } from './App';

describe('PK Calculator Workbench (Seam 2 — Real PK Engine)', () => {
  it('renders the 4-stage Material Design 3 workbench shell, toggles light/dark theme, and omits upfront Route/T_inf/F inputs', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} />);

    // 4-stage navigation shell
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    expect(within(nav).getByRole('button', { name: /input & dose/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /plot & model id/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /parameters & proof/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /clinical dosing/i })).toBeInTheDocument();

    // Upfront screen must not ask for Administration Route, T_inf, or bioavailability F
    expect(screen.queryByLabelText(/administration route/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/infusion duration|t_inf/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/bioavailability/i)).not.toBeInTheDocument();

    // Theme toggle switches between light and dark Material Design 3 tokens
    const shell = screen.getByTestId('workbench-root');
    expect(shell).toHaveAttribute('data-theme', 'light');
    await user.click(screen.getByRole('button', { name: /switch to dark theme/i }));
    expect(shell).toHaveAttribute('data-theme', 'dark');
    await user.click(screen.getByRole('button', { name: /switch to light theme/i }));
    expect(shell).toHaveAttribute('data-theme', 'light');
  });

  it('enforces the mandatory gate (including conditional Body Weight) and reactively renders Linear & Semi-Log plots as Observations or Units change', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} />);

    // Initially blocked
    expect(screen.getByTestId('gate-status-banner')).toHaveTextContent(/enter a positive administered dose/i);
    expect(screen.queryByRole('figure', { name: /linear concentration–time plot/i })).not.toBeInTheDocument();

    // Body weight is hidden for fixed mg dose
    expect(screen.queryByLabelText(/body weight/i)).not.toBeInTheDocument();

    // Enter Dose = 500
    await user.type(screen.getByLabelText(/^dose$/i), '500');

    // Type 3 positive observations in the inline table
    const timeInputs = screen.getAllByLabelText(/observation time/i);
    const concInputs = screen.getAllByLabelText(/observation concentration/i);

    await user.type(timeInputs[0]!, '0.5');
    await user.type(concInputs[0]!, '18.4');
    await user.type(timeInputs[1]!, '2');
    await user.type(concInputs[1]!, '11.2');
    await user.type(timeInputs[2]!, '6');
    await user.type(concInputs[2]!, '4.1');

    // Gate now passes and both Linear and Semi-Log plots appear reactively
    expect(screen.getByRole('figure', { name: /linear concentration–time plot/i })).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: /semi-log concentration–time plot/i })).toBeInTheDocument();

    // Insert a 4th observation and verify plot updates reactively
    await user.click(screen.getByRole('button', { name: /add observation/i }));
    const updatedTimes = screen.getAllByLabelText(/observation time/i);
    const updatedConcs = screen.getAllByLabelText(/observation concentration/i);
    await user.type(updatedTimes[3]!, '12');
    await user.type(updatedConcs[3]!, '1.5');
    expect(screen.getAllByTestId(/^obs-point-active-/)).toHaveLength(8); // 4 active points x 2 plots

    // Change units and verify table header and both plot axes update reactively
    await user.selectOptions(screen.getByLabelText(/time unit/i), 'min');
    await user.selectOptions(screen.getByLabelText(/concentration unit/i), 'ng/mL');
    expect(screen.getByRole('columnheader', { name: 'Time (min)' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('figure', { name: /linear concentration–time plot/i })).getByText(
        'Time (min)',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('figure', { name: /linear concentration–time plot/i })).getByText(
        'Concentration (ng/mL)',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('figure', { name: /semi-log concentration–time plot/i })).getByText(
        'Time (min)',
      ),
    ).toBeInTheDocument();

    // Delete 1 observation and confirm plot updates from 4 to 3 points
    const deleteButtons = screen.getAllByRole('button', { name: /delete observation/i });
    await user.click(deleteButtons[3]!);
    expect(screen.getAllByTestId(/^obs-point-active-/)).toHaveLength(6); // 3 active points x 2 plots

    // Switch Dose unit to weight-based mg/kg -> gate blocks until Body Weight is provided
    await user.selectOptions(screen.getByLabelText(/dose unit/i), 'mg/kg');
    const bodyWeightInput = screen.getByLabelText(/body weight/i);
    expect(bodyWeightInput).toBeInTheDocument();
    expect(screen.queryByRole('figure', { name: /linear concentration–time plot/i })).not.toBeInTheDocument();

    await user.type(bodyWeightInput, '70');
    expect(screen.getByRole('figure', { name: /linear concentration–time plot/i })).toBeInTheDocument();

    // Navigate to Plot & Model ID stage
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /plot & model id/i }));
    expect(screen.getByRole('figure', { name: /linear concentration–time plot/i })).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: /semi-log concentration–time plot/i })).toBeInTheDocument();
  });

  it('keeps persistence intact and table status accurate during partial or invalid observation edits', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    const { unmount } = render(<App storage={storage} />);

    await user.type(screen.getByLabelText(/^dose$/i), '500');
    const timeInputs = screen.getAllByLabelText(/observation time/i);
    const concInputs = screen.getAllByLabelText(/observation concentration/i);

    await user.type(timeInputs[0]!, '1');
    await user.type(concInputs[0]!, '20');
    await user.type(timeInputs[1]!, '2');
    await user.type(concInputs[1]!, '12');
    await user.type(timeInputs[2]!, '4');
    await user.type(concInputs[2]!, '6');

    // Add a 4th observation and type concentration BEFORE time
    await user.click(screen.getByRole('button', { name: /add observation/i }));
    const nextConcs = screen.getAllByLabelText(/observation concentration/i);
    await user.type(nextConcs[3]!, '2.5');

    // Incomplete observation must show "Incomplete" (never "Active") and must not plot as fake BLQ
    expect(screen.getByRole('button', { name: /observation 4 \(currently incomplete\)/i })).toBeInTheDocument();
    expect(screen.queryByTestId(/^obs-point-blq-/)).not.toBeInTheDocument();

    // Reloading with a partial row must preserve the saved valid profile (never wipe storage)
    unmount();
    render(<App storage={storage} />);
    expect(screen.getByLabelText(/^dose$/i)).toHaveValue('500');
    expect(screen.getByRole('figure', { name: /linear concentration–time plot/i })).toBeInTheDocument();
  });

  it('auto-persists active profile state to storage and resets cleanly via Reset / New Profile', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    const { unmount } = render(<App storage={storage} />);

    await user.clear(screen.getByLabelText(/subject id/i));
    await user.type(screen.getByLabelText(/subject id/i), 'PT-204');
    await user.type(screen.getByLabelText(/^dose$/i), '250');

    const timeInputs = screen.getAllByLabelText(/observation time/i);
    const concInputs = screen.getAllByLabelText(/observation concentration/i);
    await user.type(timeInputs[0]!, '1');
    await user.type(concInputs[0]!, '20');
    await user.type(timeInputs[1]!, '3');
    await user.type(concInputs[1]!, '10');
    await user.type(timeInputs[2]!, '6');
    await user.type(concInputs[2]!, '4');

    expect(storage.getItem(PROFILE_STORAGE_KEY)).toContain('PT-204');

    // Remount with same storage adapter -> profile restores automatically
    unmount();
    render(<App storage={storage} />);

    expect(screen.getByLabelText(/subject id/i)).toHaveValue('PT-204');
    expect(screen.getByLabelText(/^dose$/i)).toHaveValue('250');
    expect(screen.getByRole('figure', { name: /linear concentration–time plot/i })).toBeInTheDocument();

    // Click Reset / New Profile -> clears persisted storage and restores fresh blank state
    await user.click(screen.getByRole('button', { name: /reset \/ new profile/i }));

    expect(storage.getItem(PROFILE_STORAGE_KEY)).toBeNull();
    expect(screen.getByLabelText(/subject id/i)).toHaveValue('SUBJ-01');
    expect(screen.getByLabelText(/^dose$/i)).toHaveValue('');
    expect(screen.queryByRole('figure', { name: /linear concentration–time plot/i })).not.toBeInTheDocument();
  });
});

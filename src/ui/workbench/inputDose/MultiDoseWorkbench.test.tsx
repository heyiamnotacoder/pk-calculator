import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectObservationInputMode } from '../../../test/workbenchHelpers';
import { App } from '../../App';

describe('Multi-Dose 3-Mode Dose Input, Quick-Repeat, NONMEM CSV Import & Plot Markers (Seam 2 — Real PK Engine)', () => {
  it('switches across all three dosing modes, builds a loading + maintenance Dosing History, edits individual events, and renders D1..DN markers on the plot', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    // Default is Single Dose (zero-friction V1 default)
    const dosingModeGroup = screen.getByRole('group', { name: /dosing mode/i });
    expect(
      within(dosingModeGroup).getByRole('button', { name: /single dose/i }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/^dose$/i)).toBeInTheDocument();

    // Switch to Steady-State Interval -> shows Maintenance Dose + Dosing Interval tau and enforces [0, tau]
    await user.click(
      within(dosingModeGroup).getByRole('button', { name: /steady-state interval/i }),
    );
    expect(screen.getByLabelText(/maintenance dose/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/dosing interval τ/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/maintenance dose/i), '500');
    await user.type(screen.getByLabelText(/dosing interval τ/i), '12');

    // Paste steady-state observations with one out-of-range point t=16 > 12 -> gate blocks cleanly
    await selectObservationInputMode(user, /paste data/i);
    const pasteBox = screen.getByLabelText(/paste spreadsheet data/i);
    await user.click(pasteBox);
    await user.paste('Time\tConc\n0\t4.5\n2\t15.2\n8\t7.4\n16\t3.0');

    expect(screen.getByTestId('gate-status-banner')).toHaveTextContent(/\[0, 12 h\]/i);

    // Fix the out-of-range observation to t=12 -> unlocks Steady-State Interval plot anchored to [0, 12 h]
    await selectObservationInputMode(user, /manual entry/i);
    const obsTimeInputs = screen.getAllByLabelText(/observation time/i);
    await user.clear(obsTimeInputs[3]!);
    await user.type(obsTimeInputs[3]!, '12');

    const ssLinearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    expect(within(ssLinearPlot).getByText(/SS \[0, 12 h\]/)).toBeInTheDocument();
    expect(within(ssLinearPlot).queryByTestId(/^dose-marker-/)).not.toBeInTheDocument();

    // Switch to Multiple Doses (Dosing History) and build a loading + maintenance schedule via Quick-Repeat
    await user.click(within(dosingModeGroup).getByRole('button', { name: /multiple doses/i }));

    const quickRepeat = screen.getByTestId('quick-repeat-generator');
    await user.type(within(quickRepeat).getByLabelText(/loading dose/i), '1000');
    await user.clear(within(quickRepeat).getByLabelText(/maintenance dose/i));
    await user.type(within(quickRepeat).getByLabelText(/maintenance dose/i), '500');
    await user.clear(within(quickRepeat).getByLabelText(/dosing interval τ/i));
    await user.type(within(quickRepeat).getByLabelText(/dosing interval τ/i), '12');
    await user.clear(within(quickRepeat).getByLabelText(/total doses/i));
    await user.type(within(quickRepeat).getByLabelText(/total doses/i), '3');

    await user.click(within(quickRepeat).getByRole('button', { name: /generate schedule/i }));

    // Verify 3 generated Dosing Events (D1=1000@0, D2=500@12, D3=500@24)
    expect(screen.getByLabelText(/dosing event 1 amount/i)).toHaveValue('1000');
    expect(screen.getByLabelText(/dosing event 2 time/i)).toHaveValue('12');
    expect(screen.getByLabelText(/dosing event 3 time/i)).toHaveValue('24');

    // Add a 4th event, edit it, sort, and verify D1..D4 markers render with tooltip on the Concentration-Time plot
    await user.click(screen.getByRole('button', { name: /add dose/i }));
    await user.type(screen.getByLabelText(/dosing event 4 time/i), '36');
    await user.clear(screen.getByLabelText(/dosing event 4 amount/i));
    await user.type(screen.getByLabelText(/dosing event 4 amount/i), '250');

    // Edit D2 amount inline
    await user.clear(screen.getByLabelText(/dosing event 2 amount/i));
    await user.type(screen.getByLabelText(/dosing event 2 amount/i), '600');

    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    const markers = within(linearPlot).getAllByTestId(/^dose-marker-/);
    expect(markers).toHaveLength(4);
    expect(markers.map((el) => el.getAttribute('data-dose-label'))).toEqual([
      'D1',
      'D2',
      'D3',
      'D4',
    ]);

    // Hover D2 marker -> verify updated 600 mg dose tooltip
    fireEvent.mouseEnter(markers[1]!);
    const tooltip = within(linearPlot).getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Dosing Event D2');
    expect(tooltip).toHaveTextContent('600 mg');
    expect(tooltip).toHaveTextContent('12 h');
    fireEvent.mouseLeave(markers[1]!);

    // Delete D4 -> plot reactively updates to 3 markers (D1..D3)
    await user.click(screen.getByLabelText(/delete dosing event 4/i));
    expect(within(linearPlot).getAllByTestId(/^dose-marker-/)).toHaveLength(3);
  });

  it('imports a multi-dose NONMEM CSV (AMT/II/ADDL) and renders Dosing History events and plot markers cleanly', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const nonmemCsv = [
      'ID,TIME (h),DV (mg/L),AMT (mg),II (h),ADDL',
      'PT-MD,0,.,1000,.,.',
      'PT-MD,2,18.4,.,.,.',
      'PT-MD,12,.,500,12,2',
      'PT-MD,14,16.8,.,.,.',
      'PT-MD,26,17.5,.,.,.',
      'PT-MD,38,18.1,.,.,.',
    ].join('\n');

    await selectObservationInputMode(user, /upload csv\/tsv/i);
    const file = new File([nonmemCsv], 'nonmem-multidose.csv', { type: 'text/csv' });
    fireEvent.drop(screen.getByTestId('csv-dropzone'), { dataTransfer: { files: [file] } });

    expect(await screen.findByTestId('import-dosing-mode-pill')).toHaveTextContent(
      /dosing history · 4 doses/i,
    );

    const dosingModeGroup = screen.getByRole('group', { name: /dosing mode/i });
    expect(
      within(dosingModeGroup).getByRole('button', { name: /multiple doses/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    expect(screen.getByLabelText(/dosing event 1 amount/i)).toHaveValue('1000');
    expect(screen.getByLabelText(/dosing event 4 time/i)).toHaveValue('36');

    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    const markers = within(linearPlot).getAllByTestId(/^dose-marker-/);
    expect(markers).toHaveLength(4);
    expect(markers.map((el) => el.getAttribute('data-dose-label'))).toEqual([
      'D1',
      'D2',
      'D3',
      'D4',
    ]);
  });
});

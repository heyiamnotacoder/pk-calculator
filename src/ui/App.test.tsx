import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PROFILE_STORAGE_KEY, createMemoryStorageAdapter } from '../storage/profileStorage';
import { selectObservationInputMode } from '../test/workbenchHelpers';
import { App } from './App';

describe('PK Calculator Workbench (Seam 2 — Real PK Engine)', () => {
  it('opens on the M3 Expressive Landing Page with dual entry routes, hides Export when empty, toggles theme, and omits upfront Route/T_inf/F inputs', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} />);

    // Default entry is the Landing Page with dual routes and no premature Export button
    expect(screen.getByTestId('landing-page')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^export json$/i })).not.toBeInTheDocument();

    // Each route is offered exactly once; the 4 guided steps explain the flow, they are not buttons
    expect(screen.getAllByRole('button', { name: /clinical dosing/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /pk analysis|input & dose/i })).toHaveLength(1);
    const steps = within(screen.getByTestId('landing-page')).getByRole('list');
    expect(within(steps).getAllByRole('listitem')).toHaveLength(4);
    expect(within(steps).queryByRole('button')).not.toBeInTheDocument();

    // Direct Clinical Dosing route jumps straight to Stage 4 standalone dosing
    await user.click(screen.getByRole('button', { name: /direct clinical dosing/i }));
    expect(screen.queryByTestId('landing-page')).not.toBeInTheDocument();
    expect(screen.getByTestId('clinical-dosing-standalone-form')).toBeInTheDocument();

    // Clicking the brand logo returns to the Landing Page
    await user.click(screen.getByRole('button', { name: /pk calculator/i }));
    expect(screen.getByTestId('landing-page')).toBeInTheDocument();

    // Primary route launches Stage 1 (Input & Dose) with the 4-stage workbench nav
    await user.click(screen.getByRole('button', { name: /start pk analysis/i }));

    // 4-stage navigation shell
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    expect(within(nav).getByRole('button', { name: /input & dose/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /plot & model id/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /parameters & proof/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /clinical dosing/i })).toBeInTheDocument();

    // Export JSON remains hidden on a blank empty profile
    expect(screen.queryByRole('button', { name: /^export json$/i })).not.toBeInTheDocument();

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

    render(<App storage={storage} initialView="workbench" />);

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

    const { unmount } = render(<App storage={storage} initialView="workbench" />);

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

    const { unmount } = render(<App storage={storage} initialView="workbench" />);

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

  it('uploads a multi-subject CSV, filters by Subject ID, and allows manual column-mapping overrides', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const multiSubjectCsv = [
      'ID,TIME (h),CONC_PRIMARY (mg/L),CONC_ALT (mg/L),DOSE (mg)',
      'SUBJ-A,0.5,22.0,11.0,500',
      'SUBJ-A,2,14.0,7.0,500',
      'SUBJ-A,6,6.0,3.0,500',
      'SUBJ-B,0,BLQ,BLQ,',
      'SUBJ-B,1,30.0,15.0,',
      'SUBJ-B,4,18.0,9.0,',
      'SUBJ-B,8,8.0,4.0,',
    ].join('\n');

    await selectObservationInputMode(user, /upload file/i);
    const file = new File([multiSubjectCsv], 'multi-subject-study.csv', { type: 'text/csv' });
    const dropzone = screen.getByTestId('csv-dropzone');
    fireEvent.drop(dropzone, { dataTransfer: { files: [file] } });

    // Multi-subject ID filter appears once the async CSV drop finishes
    const subjectFilter = await screen.findByLabelText(/subject id filter/i);

    // Loads first subject automatically with detected dose and unlocks plots
    expect(screen.getByLabelText(/^subject id$/i)).toHaveValue('SUBJ-A');
    expect(screen.getByLabelText(/^dose$/i)).toHaveValue('500');
    expect(screen.getByRole('figure', { name: /linear concentration–time plot/i })).toBeInTheDocument();

    // Switching to SUBJ-B (which has no dose in CSV) must NOT leak SUBJ-A's dose
    await user.selectOptions(subjectFilter, 'SUBJ-B');
    expect(screen.getByLabelText(/^subject id$/i)).toHaveValue('SUBJ-B');
    expect(screen.getByLabelText(/^dose$/i)).toHaveValue('');

    // Manual column mapping override switches concentration column from CONC_PRIMARY to CONC_ALT
    const concColumnSelect = screen.getByLabelText(/concentration column/i);
    await user.selectOptions(concColumnSelect, '3');

    await user.click(screen.getByRole('button', { name: /view table/i }));
    const concInputs = screen.getAllByLabelText(/observation concentration/i);
    expect(concInputs[0]).toHaveValue('BLQ');
    expect(concInputs[1]).toHaveValue('15.0');
    expect(concInputs[2]).toHaveValue('9.0');
    expect(concInputs[3]).toHaveValue('4.0');

    // Return to Upload File to unmap Subject ID column and upload another CSV
    await selectObservationInputMode(user, /upload file/i);
    // Unmapping Subject ID column resets Subject ID back to default instead of leaking SUBJ-B
    await user.selectOptions(screen.getByLabelText(/subject id column/i), '');
    expect(screen.getByLabelText(/^subject id$/i)).toHaveValue('SUBJ-01');

    // File-picker upload replaces the table cleanly with a fresh single-subject CSV
    const pickerFile = new File(['time,conc,dose\n1,20,250\n3,10,250\n6,5,250\n'], 'single.csv', {
      type: 'text/csv',
    });
    await user.upload(screen.getByLabelText(/upload csv file/i), pickerFile);
    expect(await screen.findByDisplayValue('250')).toBeInTheDocument();
  });

  it('imports tab-delimited spreadsheet clipboard paste with BLQ tokens and updates plots reactively on BLQ Policy toggle', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    const { unmount } = render(<App storage={storage} initialView="workbench" />);

    const tsvPaste = [
      'Time\tConc',
      '0\tBLQ',
      '1\t8.5',
      '2\t14.2',
      '6\t5.4',
      '12\t<0.1',
    ].join('\n');

    await selectObservationInputMode(user, /paste data/i);
    const pasteBox = screen.getByLabelText(/paste spreadsheet data/i);
    await user.click(pasteBox);
    await user.paste(tsvPaste);

    // Enter dose to unlock plots
    await user.type(screen.getByLabelText(/^dose$/i), '320');

    // Switch to Manual to inspect BLQ Policy & loaded observations
    await user.click(screen.getByRole('button', { name: /view table/i }));

    // Default BLQ Policy is regulatory (pre-Tmax = 0 for AUC, post-Tmax omitted)
    const blqPolicyGroup = screen.getByRole('group', { name: /blq policy/i });
    expect(
      within(blqPolicyGroup).getByRole('button', { name: /regulatory/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });

    const linearBlqPoints = within(linearPlot).getAllByTestId(/^obs-point-blq-/);
    expect(linearBlqPoints).toHaveLength(2);
    expect(linearBlqPoints[0]).toHaveAttribute('data-blq-disposition', 'blq-zero-for-auc');
    expect(linearBlqPoints[1]).toHaveAttribute('data-blq-disposition', 'blq-omitted');

    // Semi-log plot renders BLQ markers cleanly with zero NaN
    const semiLogBlqPoints = within(semiLogPlot).getAllByTestId(/^obs-point-blq-/);
    expect(semiLogBlqPoints).toHaveLength(2);
    expect(semiLogBlqPoints[0]?.getAttribute('transform')).not.toContain('NaN');

    // Toggle BLQ Policy to Omit all BLQ -> pre-Tmax BLQ switches reactively to blq-omitted
    await user.click(within(blqPolicyGroup).getByRole('button', { name: /omit all blq/i }));

    expect(
      within(blqPolicyGroup).getByRole('button', { name: /omit all blq/i }),
    ).toHaveAttribute('aria-pressed', 'true');
    const updatedLinearBlq = within(linearPlot).getAllByTestId(/^obs-point-blq-/);
    expect(updatedLinearBlq[0]).toHaveAttribute('data-blq-disposition', 'blq-omitted');
    expect(updatedLinearBlq[1]).toHaveAttribute('data-blq-disposition', 'blq-omitted');

    // BLQ Policy persists across reloads
    unmount();
    render(<App storage={storage} />);
    expect(
      within(screen.getByRole('group', { name: /blq policy/i })).getByRole('button', {
        name: /omit all blq/i,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('combines all four Observation input methods behind a pill switcher showing one option at a time and counts included over total in the status chip', async () => {
    const user = userEvent.setup();
    render(<App storage={createMemoryStorageAdapter()} initialView="workbench" />);

    const pane = screen.getByRole('region', { name: /concentration–time observations/i });
    const modeGroup = within(pane).getByRole('group', { name: /observation input method/i });

    // Defaults to Manual Entry: table + BLQ policy visible; file, paste, presets hidden
    expect(within(modeGroup).getByRole('button', { name: /manual/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(pane).getByRole('table')).toBeInTheDocument();
    expect(within(pane).getByRole('group', { name: /blq policy/i })).toBeInTheDocument();
    expect(within(pane).queryByTestId('csv-dropzone')).not.toBeInTheDocument();
    expect(within(pane).queryByLabelText(/paste spreadsheet data/i)).not.toBeInTheDocument();
    expect(
      within(pane).queryByRole('group', { name: /textbook verification presets/i }),
    ).not.toBeInTheDocument();

    // Switch to Upload File: only CSV dropzone visible
    await user.click(within(modeGroup).getByRole('button', { name: /upload file/i }));
    expect(within(pane).getByTestId('csv-dropzone')).toBeInTheDocument();
    expect(within(pane).queryByRole('table')).not.toBeInTheDocument();
    expect(within(pane).queryByLabelText(/paste spreadsheet data/i)).not.toBeInTheDocument();

    // Switch to Paste Data: only spreadsheet paste textarea visible
    await user.click(within(modeGroup).getByRole('button', { name: /paste data/i }));
    expect(within(pane).getByLabelText(/paste spreadsheet data/i)).toBeInTheDocument();
    expect(within(pane).queryByTestId('csv-dropzone')).not.toBeInTheDocument();
    expect(within(pane).queryByRole('table')).not.toBeInTheDocument();

    // Switch to Presets: only verification presets visible
    await user.click(within(modeGroup).getByRole('button', { name: /presets/i }));
    expect(within(pane).getByRole('group', { name: /textbook verification presets/i })).toBeInTheDocument();
    expect(within(pane).queryByRole('table')).not.toBeInTheDocument();

    await user.click(within(pane).getByRole('button', { name: /1-comp iv bolus/i }));
    const chip = screen.getByTitle('10/10 observations included');
    expect(chip).toHaveTextContent('10/10 observations');

    // Switch back to Manual to inspect and exclude an observation
    await user.click(within(modeGroup).getByRole('button', { name: /manual/i }));
    await user.click(within(pane).getByRole('button', { name: /exclude observation 1 \(/i }));
    expect(chip).toHaveTextContent('9/10 observations');
    expect(chip).toHaveAttribute('title', '9/10 observations included');
  });

  it('loads all five built-in textbook verification presets in one click with accurate units and doses', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const expectedPresets = [
      { button: /1-comp iv bolus/i, subjectId: 'PRESET-IV1', dose: '500', concUnit: 'mg/L' },
      { button: /2-comp iv bolus/i, subjectId: 'PRESET-IV2', dose: '500', concUnit: 'mg/L' },
      { button: /iv infusion/i, subjectId: 'PRESET-INF', dose: '1000', concUnit: 'µg/mL' },
      { button: /1-comp oral/i, subjectId: 'PRESET-ORAL', dose: '320', concUnit: 'µg/mL' },
      { button: /michaelis–menten/i, subjectId: 'PRESET-MM', dose: '1000', concUnit: 'mg/L' },
    ] as const;

    await selectObservationInputMode(user, /presets/i);
    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });

    for (const preset of expectedPresets) {
      await user.click(within(presetGroup).getByRole('button', { name: preset.button }));

      expect(screen.getByLabelText(/^subject id$/i)).toHaveValue(preset.subjectId);
      expect(screen.getByLabelText(/^dose$/i)).toHaveValue(preset.dose);
      expect(screen.getByLabelText(/concentration unit/i)).toHaveValue(preset.concUnit);
      expect(screen.getByRole('figure', { name: /linear concentration–time plot/i })).toBeInTheDocument();
      expect(screen.getByRole('figure', { name: /semi-log concentration–time plot/i })).toBeInTheDocument();
    }

    // Editing a loaded preset clears its active preset banner so metadata never goes stale
    expect(screen.getByTestId('active-preset-summary')).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/^dose$/i));
    await user.type(screen.getByLabelText(/^dose$/i), '750');
    expect(screen.queryByTestId('active-preset-summary')).not.toBeInTheDocument();

    // Loading presets still never exposes upfront Administration Route, T_inf, or bioavailability F
    expect(screen.queryByLabelText(/administration route/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/infusion duration|t_inf/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/bioavailability/i)).not.toBeInTheDocument();
  });
});

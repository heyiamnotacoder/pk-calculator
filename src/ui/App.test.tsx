import { fireEvent, render, screen, within } from '@testing-library/react';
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

  it('uploads a multi-subject CSV, filters by Subject ID, and allows manual column-mapping overrides', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} />);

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

    const concInputs = screen.getAllByLabelText(/observation concentration/i);
    expect(concInputs[0]).toHaveValue('BLQ');
    expect(concInputs[1]).toHaveValue('15.0');
    expect(concInputs[2]).toHaveValue('9.0');
    expect(concInputs[3]).toHaveValue('4.0');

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

    const { unmount } = render(<App storage={storage} />);

    const tsvPaste = [
      'Time\tConc',
      '0\tBLQ',
      '1\t8.5',
      '2\t14.2',
      '6\t5.4',
      '12\t<0.1',
    ].join('\n');

    const pasteBox = screen.getByLabelText(/paste spreadsheet data/i);
    await user.click(pasteBox);
    await user.paste(tsvPaste);

    // Enter dose to unlock plots
    await user.type(screen.getByLabelText(/^dose$/i), '320');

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

  it('loads all five built-in textbook verification presets in one click with accurate units and doses', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} />);

    const expectedPresets = [
      { button: /1-comp iv bolus/i, subjectId: 'PRESET-IV1', dose: '500', concUnit: 'mg/L' },
      { button: /2-comp iv bolus/i, subjectId: 'PRESET-IV2', dose: '500', concUnit: 'mg/L' },
      { button: /iv infusion/i, subjectId: 'PRESET-INF', dose: '1000', concUnit: 'µg/mL' },
      { button: /1-comp oral/i, subjectId: 'PRESET-ORAL', dose: '320', concUnit: 'µg/mL' },
      { button: /michaelis–menten/i, subjectId: 'PRESET-MM', dose: '1000', concUnit: 'mg/L' },
    ] as const;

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

  it('switches Trapezoidal Rule between Linear-Up / Log-Down and Linear Trapezoidal with live NCA updates and persistence', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    const { unmount } = render(<App storage={storage} />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    expect(within(ncaPanel).getByTestId('nca-metric-aucLast')).toHaveTextContent('mg/L·h');
    expect(within(ncaPanel).getByTestId('nca-metric-cl')).toHaveTextContent('L/h');
    expect(within(ncaPanel).getByTestId('nca-metric-vz')).toHaveTextContent('L');
    expect(within(ncaPanel).getByTestId('nca-metric-vss')).toHaveTextContent('L');

    const initialAucLastText = within(ncaPanel).getByTestId('nca-metric-aucLast').textContent;

    const trapGroup = screen.getByRole('group', { name: /trapezoidal rule/i });
    expect(
      within(trapGroup).getByRole('button', { name: /linear-up \/ log-down/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(trapGroup).getByRole('button', { name: /linear trapezoidal/i }));
    expect(
      within(trapGroup).getByRole('button', { name: /linear trapezoidal/i }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(within(ncaPanel).getByTestId('nca-metric-aucLast').textContent).not.toBe(
      initialAucLastText,
    );

    // Selected Trapezoidal Rule persists across reload
    unmount();
    render(<App storage={storage} />);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    expect(
      within(screen.getByRole('group', { name: /trapezoidal rule/i })).getByRole('button', {
        name: /linear trapezoidal/i,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('excludes and re-includes outliers by clicking plot points while keeping excluded markers visible and updating NCA live', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    const initialAucLastText = within(ncaPanel).getByTestId('nca-metric-aucLast').textContent;

    await user.click(within(linearPlot).getByTestId('obs-point-active-obs-12'));

    expect(within(linearPlot).getByTestId('obs-point-excluded-obs-12')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('obs-point-excluded-obs-12')).toBeInTheDocument();
    expect(within(ncaPanel).getByTestId('nca-metric-aucLast').textContent).not.toBe(
      initialAucLastText,
    );

    // Clicking the excluded marker re-includes it and restores AUC
    await user.click(within(linearPlot).getByTestId('obs-point-excluded-obs-12'));
    expect(within(linearPlot).getByTestId('obs-point-active-obs-12')).toBeInTheDocument();
    expect(within(ncaPanel).getByTestId('nca-metric-aucLast').textContent).toBe(initialAucLastText);
  });

  it('overrides Terminal Phase membership by clicking plot points, updates lambdaZ live, and resets to Auto', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(semiLogPlot).getByTestId('terminal-regression-line')).toBeInTheDocument();
    const initialLambdaZText = within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent;

    const clickModeGroup = screen.getByRole('group', { name: /plot click mode/i });
    await user.click(
      within(clickModeGroup).getByRole('button', { name: /toggle terminal phase/i }),
    );
    await user.click(within(semiLogPlot).getByTestId('obs-point-active-obs-3'));

    expect(within(semiLogPlot).getByTestId('obs-point-active-obs-3')).toHaveAttribute(
      'data-terminal',
      'true',
    );
    expect(within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent).not.toBe(
      initialLambdaZText,
    );

    await user.click(screen.getByRole('button', { name: /reset terminal phase to auto/i }));
    expect(within(semiLogPlot).getByTestId('obs-point-active-obs-3')).toHaveAttribute(
      'data-terminal',
      'false',
    );
    expect(within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent).toBe(initialLambdaZText);
  });

  it('displays an NCA warning when fewer than 3 post-Cmax positive Observations exist', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} />);

    await user.type(screen.getByLabelText(/^dose$/i), '500');
    const times = screen.getAllByLabelText(/observation time/i);
    const concs = screen.getAllByLabelText(/observation concentration/i);
    await user.type(times[0]!, '0.5');
    await user.type(concs[0]!, '18.555');
    await user.type(times[1]!, '2');
    await user.type(concs[1]!, '14.816');
    await user.type(times[2]!, '6');
    await user.type(concs[2]!, '8.1314');

    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    expect(screen.getByTestId('nca-warnings')).toHaveTextContent(/fewer than 3 post-cmax/i);
  });

  it('displays a regulatory warning when %AUC_extrap exceeds 20%', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} />);

    await user.type(screen.getByLabelText(/^dose$/i), '500');
    await user.click(screen.getByRole('button', { name: /add observation/i }));
    const times = screen.getAllByLabelText(/observation time/i);
    const concs = screen.getAllByLabelText(/observation concentration/i);
    await user.type(times[0]!, '0.5');
    await user.type(concs[0]!, '18.555');
    await user.type(times[1]!, '2');
    await user.type(concs[1]!, '14.816');
    await user.type(times[2]!, '4');
    await user.type(concs[2]!, '10.976');
    await user.type(times[3]!, '6');
    await user.type(concs[3]!, '8.1314');

    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    expect(screen.getByTestId('nca-warnings')).toHaveTextContent(/exceeds the 20% regulatory threshold/i);
  });
});

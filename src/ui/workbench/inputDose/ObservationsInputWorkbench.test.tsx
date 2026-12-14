import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PROFILE_STORAGE_KEY, createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectObservationInputMode } from '../../../test/workbenchHelpers';
import { App } from '../../App';

describe('Observations Input Methods & Pill Switcher (Seam 2 — Real PK Engine)', () => {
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

    await selectObservationInputMode(user, /upload csv\/tsv/i);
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

    await selectObservationInputMode(user, /manual entry/i);
    const concInputs = screen.getAllByLabelText(/observation concentration/i);
    expect(concInputs[0]).toHaveValue('BLQ');
    expect(concInputs[1]).toHaveValue('15.0');
    expect(concInputs[2]).toHaveValue('9.0');
    expect(concInputs[3]).toHaveValue('4.0');

    // Return to Upload File to unmap Subject ID column and upload another CSV
    await selectObservationInputMode(user, /upload csv\/tsv/i);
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

    // Switch to Manual Entry to inspect BLQ Policy & loaded observations
    await selectObservationInputMode(user, /manual entry/i);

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

  it('combines all four Observation input methods behind a pill switcher showing one option at a time without persisting an empty profile', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} initialView="workbench" />);

    const pane = screen.getByRole('region', { name: /concentration–time observations/i });
    const modeGroup = within(pane).getByRole('group', { name: /observation input method/i });

    // Defaults to Manual Entry: table + BLQ policy visible; file, paste, presets hidden
    expect(within(modeGroup).getByRole('button', { name: /^manual entry$/i })).toHaveAttribute(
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

    // Switch to Upload CSV/TSV: only CSV dropzone visible
    await user.click(within(modeGroup).getByRole('button', { name: /^upload csv\/tsv$/i }));
    expect(within(pane).getByTestId('csv-dropzone')).toBeInTheDocument();
    expect(within(pane).queryByRole('table')).not.toBeInTheDocument();
    expect(within(pane).queryByLabelText(/paste spreadsheet data/i)).not.toBeInTheDocument();

    // Switch to Paste Data: type unparsed draft text, switch away, and confirm it is preserved
    await user.click(within(modeGroup).getByRole('button', { name: /^paste data$/i }));
    const pasteBox = within(pane).getByLabelText(/paste spreadsheet data/i);
    await user.type(pasteBox, 'Time\tConc');
    expect(within(pane).queryByTestId('csv-dropzone')).not.toBeInTheDocument();
    expect(within(pane).queryByRole('table')).not.toBeInTheDocument();

    // Switching pills on an empty workspace must NOT persist a blank profile to storage
    await user.click(within(modeGroup).getByRole('button', { name: /^presets$/i }));
    expect(storage.getItem(PROFILE_STORAGE_KEY)).toBeNull();
    expect(within(pane).getByRole('group', { name: /textbook verification presets/i })).toBeInTheDocument();
    expect(within(pane).queryByRole('table')).not.toBeInTheDocument();

    await user.click(within(modeGroup).getByRole('button', { name: /^paste data$/i }));
    expect(within(pane).getByLabelText(/paste spreadsheet data/i)).toHaveValue('Time\tConc');

    // Load a preset and switch back to Manual Entry to inspect and exclude an observation
    await user.click(within(modeGroup).getByRole('button', { name: /^presets$/i }));
    await user.click(within(pane).getByRole('button', { name: /1-comp iv bolus/i }));
    const chip = screen.getByTitle('10/10 observations included');
    expect(chip).toHaveTextContent('10/10 observations');

    await user.click(within(modeGroup).getByRole('button', { name: /^manual entry$/i }));
    await user.click(within(pane).getByRole('button', { name: /exclude observation 1 \(/i }));
    expect(chip).toHaveTextContent('9/10 observations');
    expect(chip).toHaveAttribute('title', '9/10 observations included');
  });

  it('loads built-in textbook verification presets in one click with accurate units and doses', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const expectedPresets = [
      { button: /1-comp iv bolus/i, subjectId: 'PRESET-IV1', dose: '500', concUnit: 'mg/L' },
      { button: /2-comp iv bolus/i, subjectId: 'PRESET-IV2', dose: '500', concUnit: 'mg/L' },
      { button: /1-comp iv infusion/i, subjectId: 'PRESET-INF', dose: '1000', concUnit: 'µg/mL' },
      { button: /2-comp iv infusion/i, subjectId: 'PRESET-INF2', dose: '1000', concUnit: 'mg/L' },
      { button: /3-comp iv infusion/i, subjectId: 'PRESET-INF3', dose: '400', concUnit: 'mg/L' },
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

    // Editing a loaded preset clears its active preset banner without hiding the populated table
    expect(screen.getByTestId('active-preset-summary')).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/^dose$/i));
    await user.type(screen.getByLabelText(/^dose$/i), '750');
    expect(screen.queryByTestId('active-preset-summary')).not.toBeInTheDocument();
    expect(screen.getByTestId('preset-observations-table')).toBeInTheDocument();
    expect(screen.getByTestId('preset-observations-table')).not.toHaveAttribute('data-preset-filled');

    // Loading presets still never exposes upfront Administration Route, T_inf, or bioavailability F
    expect(screen.queryByLabelText(/administration route/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/infusion duration|t_inf/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/bioavailability/i)).not.toBeInTheDocument();
  });

  it('renders the populated Concentration–Time table directly below Presets on selection and preserves editing focus', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} initialView="workbench" />);

    const pane = screen.getByRole('region', { name: /concentration–time observations/i });
    const modeGroup = within(pane).getByRole('group', { name: /observation input method/i });

    // Switching to Presets on a blank workspace keeps the table hidden until a preset fills it
    await user.click(within(modeGroup).getByRole('button', { name: /^presets$/i }));
    expect(within(pane).queryByRole('table')).not.toBeInTheDocument();

    // Selecting 2-Comp IV Bolus stays on Presets and reveals the populated form table below
    await user.click(within(pane).getByRole('button', { name: /2-comp iv bolus/i }));
    expect(within(modeGroup).getByRole('button', { name: /^presets$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(pane).getByRole('button', { name: /sort by time/i })).toBeInTheDocument();
    expect(within(pane).getByRole('button', { name: /add observation/i })).toBeInTheDocument();
    expect(within(pane).getByRole('group', { name: /blq policy/i })).toBeInTheDocument();

    const populatedSection = within(pane).getByTestId('preset-observations-table');
    expect(populatedSection).toHaveAttribute('data-preset-filled', 'true');
    const concInputsIv2 = within(populatedSection).getAllByLabelText(/observation concentration/i);
    expect(concInputsIv2).toHaveLength(12);
    expect(concInputsIv2[0]).toHaveValue('37.196');

    // Switching presets in one click updates the table rows right below without leaving Presets
    await user.click(within(pane).getByRole('button', { name: /1-comp iv bolus/i }));
    const updatedSection = within(pane).getByTestId('preset-observations-table');
    const concInputsIv1 = within(updatedSection).getAllByLabelText(/observation concentration/i);
    expect(concInputsIv1).toHaveLength(10);
    expect(concInputsIv1[0]).toHaveValue('19.264');

    // Editing a populated cell clears the active preset summary & fill flag without hiding or unmounting the table
    const firstConc = concInputsIv1[0]!;
    await user.click(firstConc);
    await user.type(firstConc, '5');
    expect(firstConc).toHaveFocus();
    expect(firstConc).toHaveValue('19.2645');
    expect(within(pane).queryByTestId('active-preset-summary')).not.toBeInTheDocument();
    expect(within(pane).getByRole('table')).toBeInTheDocument();
    expect(within(pane).getByTestId('preset-observations-table')).not.toHaveAttribute(
      'data-preset-filled',
    );
  });
});

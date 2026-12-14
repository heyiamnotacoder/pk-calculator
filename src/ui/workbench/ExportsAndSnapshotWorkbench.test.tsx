import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryExportAdapter } from '../../export';
import { parseDelimitedTable } from '../../pk';
import { createMemoryStorageAdapter } from '../../storage/profileStorage';
import { selectObservationInputMode, selectPreset, waitForLazyContent } from '../../test/workbenchHelpers';
import { App } from '../App';

describe('V1.10 Exports, Deterministic Snapshot & Print Report (Seam 2 — Real PK Engine)', () => {
  it('exports Linear, Semi-Log, Residual, and Regimen Preview plots as clean vector SVG and high-DPI PNG', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    const exportAdapter = createMemoryExportAdapter();

    render(<App storage={storage} exportAdapter={exportAdapter} initialView="workbench" />);

    // Load 2-Comp IV Bolus preset and open Plot & Model ID
    await selectPreset(user, /2-comp iv bolus/i);
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /plot & model id/i }));

    // Export Linear plot as SVG and PNG
    const linearFigure = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    await user.click(within(linearFigure).getByRole('button', { name: /export .* as svg/i }));
    await user.click(within(linearFigure).getByRole('button', { name: /export .* as png/i }));

    // Export Semi-Log plot as SVG
    const semiLogFigure = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    await user.click(within(semiLogFigure).getByRole('button', { name: /export .* as svg/i }));

    // Export Residual Diagnostics subplot as SVG and PNG
    const residualTimeFigure = screen.getByRole('figure', {
      name: /% prediction error vs\. time/i,
    });
    await user.click(within(residualTimeFigure).getByRole('button', { name: /export .* as svg/i }));
    await user.click(within(residualTimeFigure).getByRole('button', { name: /export .* as png/i }));

    // Navigate to Clinical Dosing, compute Target Css regimen, and export Regimen Preview plot
    await user.click(within(nav).getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();
    fireEvent.change(screen.getByRole('textbox', { name: /target css,avg/i }), {
      target: { value: '10' },
    });
    const regimenFigure = screen.getByTestId('regimen-preview-plot');
    await user.click(within(regimenFigure).getByRole('button', { name: /export .* as svg/i }));
    await user.click(within(regimenFigure).getByRole('button', { name: /export .* as png/i }));

    await waitFor(() => {
      expect(exportAdapter.downloads).toHaveLength(7);
    });

    const filenames = exportAdapter.downloads.map((d) => d.filename);
    expect(filenames.some((f) => f.includes('linear') && f.endsWith('.svg'))).toBe(true);
    expect(filenames.some((f) => f.includes('linear') && f.endsWith('.png'))).toBe(true);
    expect(filenames.some((f) => f.includes('semi-log') && f.endsWith('.svg'))).toBe(true);
    expect(filenames.some((f) => f.includes('residuals-time') && f.endsWith('.svg'))).toBe(true);
    expect(filenames.some((f) => f.includes('residuals-time') && f.endsWith('.png'))).toBe(true);
    expect(filenames.some((f) => f.includes('regimen-preview') && f.endsWith('.svg'))).toBe(true);
    expect(filenames.some((f) => f.includes('regimen-preview') && f.endsWith('.png'))).toBe(true);

    // Every exported SVG is self-contained XML with no unresolved CSS custom properties
    const svgDownloads = exportAdapter.downloads.filter((d) => d.filename.endsWith('.svg'));
    for (const svgItem of svgDownloads) {
      expect(typeof svgItem.content).toBe('string');
      expect(svgItem.content as string).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(svgItem.content as string).not.toContain('var(--');
    }

    // Exported Linear and Semi-Log SVGs preserve the Terminal Phase window label
    const exportedLinearSvg = svgDownloads.find((d) => d.filename.includes('linear'))!.content as string;
    const exportedSemiLogSvg = svgDownloads.find((d) => d.filename.includes('semi-log'))!.content as string;
    expect(exportedLinearSvg).toMatch(/\d+ pts, .+ h, auto/);
    expect(exportedSemiLogSvg).toMatch(/\d+ pts, .+ h, auto/);

    // All PNG exports requested 3x high-DPI scaling
    expect(exportAdapter.pngRenderCalls.every((call) => call.scale === 3)).toBe(true);
  });

  it('exports derived NCA and Structural Model parameters (with SE, %CV, 95% CI, units) as CSV', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    const exportAdapter = createMemoryExportAdapter();

    render(<App storage={storage} exportAdapter={exportAdapter} initialView="workbench" />);

    await selectPreset(user, /2-comp iv bolus/i);
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /parameters & proof/i }));
    await waitForLazyContent();

    await user.click(screen.getByRole('button', { name: /export parameters csv/i }));

    expect(exportAdapter.downloads).toHaveLength(1);
    const csvDownload = exportAdapter.downloads[0]!;
    expect(csvDownload.filename).toMatch(/^pk-parameters-PRESET-IV2\.csv$/);
    expect(csvDownload.mimeType).toContain('text/csv');

    const parsed = parseDelimitedTable(csvDownload.content as string);
    expect(parsed.rows.some((row) => row[0] === 'NCA' && row[3] === 'AUC0-inf')).toBe(true);
    const clRow = parsed.rows.find((row) => row[0] === 'Structural Model' && row[3] === 'CL');
    expect(clRow).toBeDefined();
    expect(clRow?.[5]).toBe('L/h');
    expect(clRow?.[6]).not.toBe('');
    expect(clRow?.[7]).not.toBe('');
    expect(clRow?.[8]).not.toBe('');
    expect(clRow?.[9]).not.toBe('');

    // Export actions sit in their own left group while Continue to Clinical Dosing is separated on the right
    const exportBar = screen.getByTestId('parameters-export-bar');
    const exportGroup = within(exportBar).getByRole('group', { name: /export actions/i });
    expect(within(exportGroup).getByRole('button', { name: /export parameters csv/i })).toBeInTheDocument();
    expect(within(exportGroup).getByRole('button', { name: /export snapshot \(json\)/i })).toBeInTheDocument();
    expect(within(exportGroup).getByRole('button', { name: /print \/ save as pdf/i })).toBeInTheDocument();
    expect(
      within(exportGroup).queryByRole('button', { name: /continue to clinical dosing/i }),
    ).not.toBeInTheDocument();

    const continueBtn = within(exportBar).getByRole('button', {
      name: /continue to clinical dosing/i,
    });
    expect(continueBtn).toHaveClass('pk-export-next-btn');
    await user.click(continueBtn);
    expect(screen.getByRole('region', { name: /clinical dosing target-to-dose queries/i })).toBeInTheDocument();
  });

  it('round-trips a deterministic JSON snapshot across Reset / New Profile and rejects invalid snapshot files', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    const exportAdapter = createMemoryExportAdapter();

    render(<App storage={storage} exportAdapter={exportAdapter} initialView="workbench" />);

    // Configure Oral preset with custom BLQ Policy, Weighting Scheme, exclusion, and bioavailability F
    await selectPreset(user, /1-comp oral/i);
    await selectObservationInputMode(user, /manual/i);
    const blqGroup = screen.getByRole('group', { name: /blq policy/i });
    await user.click(within(blqGroup).getByRole('button', { name: /omit all/i }));

    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /plot & model id/i }));
    fireEvent.change(screen.getByLabelText(/bioavailability \(f\)/i), { target: { value: '0.8' } });
    const weightingGroup = screen.getByRole('group', { name: /weighting scheme/i });
    await user.click(within(weightingGroup).getByRole('button', { name: /1\/c$/i }));

    const obsControls = screen.getByRole('table', {
      name: /observation outlier and terminal phase controls/i,
    });
    await user.click(within(obsControls).getByRole('button', { name: /exclude observation 4/i }));

    // Open Parameters & Proof and record active analytical outputs
    await user.click(within(nav).getByRole('button', { name: /parameters & proof/i }));
    await waitForLazyContent();
    const originalAucText = screen.getByTestId('nca-metric-aucInf').textContent;
    const originalClText = screen.getByTestId('comp-param-cl').textContent;

    // Export deterministic JSON snapshot via the clearly labeled top-bar button
    const exportJsonBtn = screen.getByRole('button', { name: /export json/i });
    expect(exportJsonBtn).toHaveTextContent(/^Export JSON$/);
    await user.click(exportJsonBtn);
    expect(exportAdapter.downloads).toHaveLength(1);
    const snapshotPayload = exportAdapter.downloads[0]!;
    expect(snapshotPayload.filename).toMatch(/^pk-snapshot-PRESET-ORAL\.json$/);
    const snapshotJson = snapshotPayload.content as string;

    // Reset profile completely
    await user.click(screen.getByRole('button', { name: /reset \/ new profile/i }));
    expect(screen.getByLabelText(/^dose$/i)).toHaveValue('');

    // Re-import the exported JSON snapshot via the top-bar Import JSON control
    const fileInput = screen.getByLabelText(/import json snapshot/i);
    expect(fileInput.closest('label')).toHaveTextContent(/^Import JSON$/);
    const snapshotFile = new File([snapshotJson], 'pk-snapshot-PRESET-ORAL.json', {
      type: 'application/json',
    });
    await user.upload(fileInput, snapshotFile);

    // Stage, NCA output, Structural Model output, and overrides are reproduced identically
    await waitFor(() => {
      expect(screen.getByTestId('nca-metric-aucInf').textContent).toBe(originalAucText);
    });
    expect(exportAdapter.readFiles).toContain('pk-snapshot-PRESET-ORAL.json');
    expect(screen.getByTestId('comp-param-cl').textContent).toBe(originalClText);
    expect(screen.getByTestId('snapshot-feedback-banner')).toHaveTextContent(/restored/i);

    // Verify bioavailability F = 0.8 and exclusion survived in Plot & Model ID
    await user.click(within(nav).getByRole('button', { name: /plot & model id/i }));
    expect(screen.getByLabelText(/bioavailability \(f\)/i)).toHaveValue('0.8');

    // Uploading corrupt JSON surfaces an error banner without wiping the restored profile
    const invalidFile = new File(['{"broken": true}'], 'bad.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText(/import json snapshot/i), invalidFile);
    await waitFor(() => {
      expect(screen.getByTestId('snapshot-feedback-banner')).toHaveTextContent(
        /unsupported snapshot format/i,
      );
    });
    expect(screen.getByLabelText(/bioavailability \(f\)/i)).toHaveValue('0.8');
  });

  it('opens the consolidated Print / Save-as-PDF Report view with plots, parameters, and expanded KaTeX Derivation Trace', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    const exportAdapter = createMemoryExportAdapter();

    render(<App storage={storage} exportAdapter={exportAdapter} initialView="workbench" />);

    await selectPreset(user, /1-comp iv bolus/i);

    await user.click(screen.getByRole('button', { name: /print \/ pdf report/i }));
    await waitForLazyContent();

    const report = screen.getByTestId('printable-report');
    expect(report).toBeInTheDocument();
    const reportLinear = within(report).getByRole('figure', {
      name: /linear concentration–time plot/i,
    });
    const reportSemiLog = within(report).getByRole('figure', {
      name: /semi-log concentration–time plot/i,
    });
    expect(reportLinear).toBeInTheDocument();
    expect(reportSemiLog).toBeInTheDocument();
    expect(within(reportLinear).getByTestId('terminal-window-label')).toHaveTextContent(
      /\d+ pts, .+ h, auto/,
    );
    expect(within(reportSemiLog).getByTestId('terminal-window-label')).toHaveTextContent(
      /\d+ pts, .+ h, auto/,
    );
    expect(within(report).getByTestId('residual-diagnostics-panel')).toBeInTheDocument();
    const reportNca = within(report).getByTestId('nca-metrics-panel');
    expect(reportNca).toBeInTheDocument();
    expect(within(reportNca).queryByRole('group', { name: /trapezoidal rule/i })).not.toBeInTheDocument();
    expect(within(report).getByTestId('compartmental-parameters-panel')).toBeInTheDocument();

    // KaTeX Derivation Trace is pre-expanded in the print report with zero errors
    const reportTrace = within(report).getByTestId('print-derivation-trace');
    expect(reportTrace.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(8);
    expect(reportTrace.querySelectorAll('.katex-error').length).toBe(0);

    // Clicking Print / Save as PDF delegates to exportAdapter.print()
    await user.click(within(report).getByRole('button', { name: /print \/ save as pdf/i }));
    expect(exportAdapter.printCount).toBe(1);

    // Returning to Workbench closes the print report cleanly
    await user.click(within(report).getByRole('button', { name: /back to workbench/i }));
    expect(screen.queryByTestId('printable-report')).not.toBeInTheDocument();
  });
});

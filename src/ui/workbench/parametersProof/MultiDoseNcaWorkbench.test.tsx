import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectObservationInputMode, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

function oneCompIvMultiDoseConc(
  dose: number,
  v: number,
  ke: number,
  tau: number,
  doseNumber: number,
  tRel: number,
): number {
  const accum = (1 - Math.exp(-doseNumber * ke * tau)) / (1 - Math.exp(-ke * tau));
  return (dose / v) * accum * Math.exp(-ke * tRel);
}

function buildSixDoseNonmemCsv(): string {
  const dose = 500;
  const v = 25;
  const ke = 0.1;
  const tau = 12;
  const rows: string[] = ['ID,TIME (h),DV (mg/L),AMT (mg),II (h),ADDL'];

  // 6 doses q12h (t = 0, 12, 24, 36, 48, 60) via NONMEM AMT/II/ADDL
  rows.push('PT-SS,0,.,500,12,5');

  const relTimes = [0.5, 2, 4, 8, 12];
  // Dose 1 [0, 12]
  for (const tRel of relTimes) {
    rows.push(`PT-SS,${tRel},${oneCompIvMultiDoseConc(dose, v, ke, tau, 1, tRel).toFixed(4)},.,.,.`);
  }
  // Dose 3 [24, 36] with pre-dose trough at t = 24
  rows.push(`PT-SS,24,${oneCompIvMultiDoseConc(dose, v, ke, tau, 2, tau).toFixed(4)},.,.,.`);
  for (const tRel of relTimes) {
    rows.push(
      `PT-SS,${24 + tRel},${oneCompIvMultiDoseConc(dose, v, ke, tau, 3, tRel).toFixed(4)},.,.,.`,
    );
  }
  // Dose 6 [60, 72] (elapsed 60 h >= 5 * 6.93 h) with pre-dose trough at t = 60
  rows.push(`PT-SS,60,${oneCompIvMultiDoseConc(dose, v, ke, tau, 5, tau).toFixed(4)},.,.,.`);
  for (const tRel of relTimes) {
    rows.push(
      `PT-SS,${60 + tRel},${oneCompIvMultiDoseConc(dose, v, ke, tau, 6, tRel).toFixed(4)},.,.,.`,
    );
  }

  return rows.join('\n');
}

describe('V2.6 Multi-Dose & Steady-State NCA Workbench (Seam 2 — Real PK Engine)', () => {
  it('switches NCA intervals on a multi-interval Dosing History, guards CLss on non-steady-state intervals, shades active-interval AUC, and renders Multi-Dose Derivation Trace & Audit', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    // Import 6-dose NONMEM CSV with D1, D3, and D6 sampled
    await selectObservationInputMode(user, /upload csv\/tsv/i);
    const csvFile = new File([buildSixDoseNonmemCsv()], 'six-dose-iv.csv', { type: 'text/csv' });
    fireEvent.drop(screen.getByTestId('csv-dropzone'), { dataTransfer: { files: [csvFile] } });

    expect(await screen.findByTestId('import-dosing-mode-pill')).toHaveTextContent(
      /dosing history · 6 doses/i,
    );

    // Stage 1 preview shows AUC0->tau instead of single-dose AUC0->inf
    const previewCol = screen.getByTestId('input-dose-preview-col');
    expect(within(previewCol).getByText('AUC₀→τ')).toBeInTheDocument();

    // Open Stage 2 (Plot & Model ID)
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // Confirm IV Bolus route so back-extrapolation matches exact IV bolus curve
    const routeGroup = screen.getByRole('group', { name: /administration route/i });
    await user.click(within(routeGroup).getByRole('button', { name: /iv bolus/i }));

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });

    // Defaults to D6 (last well-sampled interval >= 3 active obs) with auto-confirmed steady state (>= 5 t1/2)
    expect(within(ncaPanel).getByTestId('nca-active-interval-pill')).toHaveTextContent(
      /D6 \[60–72 h\]/i,
    );
    expect(within(ncaPanel).getByTestId('nca-steady-state-pill')).toHaveTextContent(
      /steady state confirmed/i,
    );
    expect(within(ncaPanel).getByTestId('nca-metric-aucTau')).toHaveTextContent('mg/L·h');
    expect(within(ncaPanel).getByTestId('nca-metric-cAvg')).toHaveTextContent('mg/L');
    expect(within(ncaPanel).getByTestId('nca-metric-ptf')).toHaveTextContent('%');
    expect(within(ncaPanel).getByTestId('nca-metric-swing')).toHaveTextContent('%');
    expect(within(ncaPanel).getByTestId('nca-metric-clSs')).toHaveTextContent('L/h');
    expect(within(ncaPanel).getByTestId('nca-metric-clSs')).not.toHaveTextContent('—');

    // Observed Accumulation Ratios (D6 vs. D1) displayed
    const accPanel = within(ncaPanel).getByTestId('nca-accumulation-panel');
    expect(within(accPanel).getByTestId('nca-metric-racAuc')).toHaveTextContent(/1\.4299|1\.43/);
    expect(within(accPanel).getByTestId('nca-metric-racCMax')).toHaveTextContent(/1\.4299|1\.43/);

    // Active-interval AUC fill on linear plot is strictly scoped to D6 [60, 72]
    const aucFillD6 = within(linearPlot).getByTestId('active-nca-interval-auc-fill');
    expect(aucFillD6).toHaveAttribute('data-interval-label', 'D6');
    expect(aucFillD6).toHaveAttribute('data-interval-start', '60');
    expect(aucFillD6).toHaveAttribute('data-interval-end', '72');

    // Switch NCA interval to D1 -> CLss withheld with warning, Rac hidden, AUC fill shifts to D1 [0, 12]
    const intervalGroup = within(ncaPanel).getByRole('group', { name: /nca dosing interval/i });
    await user.click(within(intervalGroup).getByRole('button', { name: 'D1' }));

    expect(within(ncaPanel).getByTestId('nca-active-interval-pill')).toHaveTextContent(
      /D1 \[0–12 h\]/i,
    );
    expect(within(ncaPanel).getByTestId('nca-metric-clSs')).toHaveTextContent('—');
    expect(within(ncaPanel).getByTestId('nca-warnings')).toHaveTextContent(
      /not equal to clss/i,
    );
    expect(
      within(ncaPanel).queryByRole('button', { name: /confirm steady state/i }),
    ).not.toBeInTheDocument();
    expect(within(ncaPanel).queryByTestId('nca-accumulation-panel')).not.toBeInTheDocument();

    const aucFillD1 = within(linearPlot).getByTestId('active-nca-interval-auc-fill');
    expect(aucFillD1).toHaveAttribute('data-interval-label', 'D1');
    expect(aucFillD1).toHaveAttribute('data-interval-start', '0');
    expect(aucFillD1).toHaveAttribute('data-interval-end', '12');

    // Switch NCA interval to D3 (24 h < 5 t1/2) -> CLss guarded initially, then unlocked via Confirm Steady State toggle
    await user.click(within(intervalGroup).getByRole('button', { name: 'D3' }));
    expect(within(ncaPanel).getByTestId('nca-active-interval-pill')).toHaveTextContent(
      /D3 \[24–36 h\]/i,
    );
    expect(within(ncaPanel).getByTestId('nca-metric-clSs')).toHaveTextContent('—');
    expect(within(ncaPanel).getByTestId('nca-warnings')).toHaveTextContent(
      /below the ≥ 5 t½ steady-state threshold/i,
    );
    expect(within(ncaPanel).getByTestId('nca-accumulation-panel')).toBeInTheDocument();

    const confirmBtn = within(ncaPanel).getByRole('button', { name: /confirm steady state/i });
    await user.click(confirmBtn);
    expect(within(ncaPanel).getByTestId('nca-steady-state-pill')).toHaveTextContent(
      /user confirmed/i,
    );
    expect(within(ncaPanel).getByTestId('nca-metric-clSs')).not.toHaveTextContent('—');
    expect(within(ncaPanel).queryByTestId('nca-warnings')).not.toBeInTheDocument();

    const aucFillD3 = within(linearPlot).getByTestId('active-nca-interval-auc-fill');
    expect(aucFillD3).toHaveAttribute('data-interval-label', 'D3');
    expect(aucFillD3).toHaveAttribute('data-interval-start', '24');
    expect(aucFillD3).toHaveAttribute('data-interval-end', '36');

    // Navigate to Stage 3 (Parameters & Proof) -> verify Multi-Dose NCA Derivation Trace & Trapezoidal Audit for D3
    await user.click(screen.getByRole('button', { name: /continue to parameters & proof/i }));
    await waitForLazyContent();
    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();

    expect(tracePanel).toHaveTextContent(/Multi-Dose NCA \(D3\)/);
    expect(tracePanel).toHaveTextContent(/Peak-to-Trough Fluctuation \(%PTF\)/);
    expect(tracePanel).toHaveTextContent(/Observed Accumulation Ratios \(D3 vs\. D1\)/);

    const auditTable = within(tracePanel).getByRole('table', {
      name: /trapezoidal integration audit/i,
    });
    expect(auditTable).toHaveTextContent('24 → 24.5');
    expect(auditTable).toHaveTextContent('32 → 36');
    expect(auditTable).not.toHaveTextContent('0 → 0.5');
  });

  it('computes Steady-State Interval NCA with t_last < tau extrapolation, active-interval AUC shading, and Steady-State Derivation Trace', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const dosingModeGroup = screen.getByRole('group', { name: /dosing mode/i });
    await user.click(
      within(dosingModeGroup).getByRole('button', { name: /steady-state interval/i }),
    );
    await user.type(screen.getByLabelText(/maintenance dose/i), '500');
    await user.type(screen.getByLabelText(/dosing interval τ/i), '12');

    // Paste Steady-State IV Bolus curve sampled up to t_last = 8 < tau = 12
    const c0ss = (500 / 25) / (1 - Math.exp(-1.2));
    const pasteRows = [
      'Time\tConc',
      `0\t${(c0ss * Math.exp(-1.2)).toFixed(4)}`,
      `0.5\t${(c0ss * Math.exp(-0.05)).toFixed(4)}`,
      `2\t${(c0ss * Math.exp(-0.2)).toFixed(4)}`,
      `4\t${(c0ss * Math.exp(-0.4)).toFixed(4)}`,
      `6\t${(c0ss * Math.exp(-0.6)).toFixed(4)}`,
      `8\t${(c0ss * Math.exp(-0.8)).toFixed(4)}`,
    ].join('\n');

    await selectObservationInputMode(user, /paste data/i);
    const pasteBox = screen.getByLabelText(/paste spreadsheet data/i);
    await user.click(pasteBox);
    await user.paste(pasteRows);

    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    await user.click(
      within(screen.getByRole('group', { name: /administration route/i })).getByRole('button', {
        name: /iv bolus/i,
      }),
    );

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    expect(within(ncaPanel).getByTestId('nca-steady-state-pill')).toHaveTextContent(
      /mode declared/i,
    );
    expect(within(ncaPanel).getByTestId('nca-metric-aucTau')).toHaveTextContent(/200/);
    expect(within(ncaPanel).getByTestId('nca-metric-clSs')).toHaveTextContent(/2\.5/);
    expect(within(ncaPanel).getByTestId('nca-metric-cAvg')).toHaveTextContent(/16\.667/);

    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    const aucFill = within(linearPlot).getByTestId('active-nca-interval-auc-fill');
    expect(aucFill).toHaveAttribute('data-interval-label', 'SS');
    expect(aucFill).toHaveAttribute('data-interval-start', '0');
    expect(aucFill).toHaveAttribute('data-interval-end', '12');

    // Open Parameters & Proof and verify extrapolation step to exact tau = 12 in Derivation Trace
    await user.click(screen.getByRole('button', { name: /continue to parameters & proof/i }));
    await waitForLazyContent();
    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(tracePanel).toHaveTextContent(/Interval End Boundary Extrapolation to Exact τ/i);
  });
});

import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import { openStage, selectPreset } from './helpers';

async function startWorkbench(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /start pk analysis/i }).click();
}

async function downloadText(page: Page, trigger: () => Promise<void>): Promise<{ name: string; text: string }> {
  const [download]: [Download, void] = await Promise.all([page.waitForEvent('download'), trigger()]);
  return { name: download.suggestedFilename(), text: await readFile(await download.path(), 'utf8') };
}

async function expectKatexTraceRendered(page: Page, testId: string): Promise<void> {
  const trace = page.getByTestId(testId);
  await expect(trace.locator('.katex').first()).toBeVisible();
  expect(await trace.locator('.katex').count()).toBeGreaterThanOrEqual(8);
  expect(await trace.locator('.katex-error').count()).toBe(0);
}

test.describe('PK Calculator V2 Browser Smoke Suite', () => {
  test('renders a multi-dose Dosing History and Steady-State Interval workflow: event markers, Multi-Dose NCA, Feathering, KaTeX, print and export', async ({
    page,
  }) => {
    await startWorkbench(page);

    // Dosing History: D1–D4 event markers, fitted superposed curve, active-interval AUC shading
    await selectPreset(page, /multi-dose history/i);
    await openStage(page, /plot & model id/i);
    const linearFigure = page.getByRole('figure', { name: /^linear concentration–time plot/i });
    await expect(linearFigure.getByTestId('fitted-curve-line')).toBeVisible();
    for (const label of ['D1', 'D2', 'D3', 'D4']) {
      const marker = linearFigure.locator(`[data-dose-label="${label}"]`);
      await expect(marker.locator('.pk-plot-dose-marker-label')).toHaveText(label);
      // A vertical dashed line has zero bounding-box width, so check its drawn height instead
      const line = await marker.locator('.pk-plot-dose-marker-line').boundingBox();
      expect(line?.height ?? 0).toBeGreaterThan(100);
    }
    await expect(linearFigure.getByTestId('active-nca-interval-auc-fill')).toHaveAttribute(
      'data-interval-label',
      'D4',
    );

    // The exported SVG keeps the Dosing Event markers and the active-interval AUC shading
    const linearSvg = await downloadText(page, () =>
      linearFigure.getByRole('button', { name: /export .* as svg/i }).click(),
    );
    expect(linearSvg.text).toContain('pk-plot-dose-marker-line');
    expect(linearSvg.text).toContain('>D4</text>');
    expect(linearSvg.text).toContain('active-nca-interval-auc-fill');
    expect(linearSvg.text).not.toContain('var(--');
    const [pngDownload] = await Promise.all([
      page.waitForEvent('download'),
      linearFigure.getByRole('button', { name: /export .* as png/i }).click(),
    ]);
    const pngBytes = await readFile(await pngDownload.path());
    expect(pngBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
    expect(pngBytes.byteLength).toBeGreaterThan(2000);

    // Multi-Dose NCA and KaTeX Derivation Trace; CSV carries the Dosing History
    await openStage(page, /parameters & proof/i);
    const ncaPanel = page.getByTestId('nca-metrics-panel');
    await expect(ncaPanel.getByTestId('nca-active-interval-pill')).toContainText('D4');
    await expect(ncaPanel.getByTestId('nca-metric-aucTau')).toContainText('mg/L·h');
    await page.getByTestId('parameters-derivation-trace').getByRole('button', { name: /expand all/i }).click();
    await expectKatexTraceRendered(page, 'parameters-derivation-trace');
    const csv = await downloadText(page, () =>
      page.getByRole('button', { name: /export parameters csv/i }).click(),
    );
    expect(csv.text).toContain('Dosing History,Dosing Event,Dose 4,D4,300,mg');
    expect(csv.text).toContain('AUC0-tau');

    // JSON Workspace Snapshot (schemaVersion 2) restores a user-selected NCA interval after Reset
    await ncaPanel.getByRole('group', { name: /nca dosing interval/i }).getByRole('button', { name: 'D1' }).click();
    await expect(ncaPanel.getByTestId('nca-active-interval-pill')).toContainText('D1');
    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /^export json$/i }).click(),
    ]);
    const snapshotPath = await jsonDownload.path();
    const snapshot = JSON.parse(await readFile(snapshotPath, 'utf8')) as { schemaVersion: number };
    expect(snapshot.schemaVersion).toBe(2);
    await page.getByRole('button', { name: /reset \/ new profile/i }).click();
    await page.getByLabel(/import json snapshot/i).setInputFiles(snapshotPath);
    await expect(page.getByTestId('nca-active-interval-pill')).toContainText('D1');

    // Steady-State Interval: semi-log steady-state Feathering overlay renders and exports
    await openStage(page, /input & dose/i);
    await selectPreset(page, /steady-state \[0, τ\]/i);
    await openStage(page, /plot & model id/i);
    await page.getByRole('button', { name: /feathering overlay/i }).click();
    const semiLogFigure = page.getByRole('figure', { name: /semi-log concentration–time plot/i });
    await expect(semiLogFigure.getByTestId('feathering-terminal-line')).toBeVisible();
    await expect(semiLogFigure.getByTestId('feathering-absorption-line')).toBeVisible();
    const semiLogSvg = await downloadText(page, () =>
      semiLogFigure.getByRole('button', { name: /export .* as svg/i }).click(),
    );
    expect(semiLogSvg.text).toContain('pk-plot-feathering-absorption');

    // Printable Report: Steady-State Interval tau, Multi-Dose NCA, and KaTeX under print media
    await page.getByRole('button', { name: /print \/ pdf report/i }).click();
    const report = page.getByTestId('printable-report');
    await expect(report.getByTestId('print-steady-state-interval')).toHaveText('12 h');
    await expect(report.getByTestId('nca-metric-aucTau')).toBeVisible();
    await expectKatexTraceRendered(page, 'print-derivation-trace');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.pk-print-toolbar')).toBeHidden();
    await expect(report.getByRole('region', { name: /profile dosing/i })).toBeVisible();
  });

  test('renders a higher-order workflow: absorption lag time and 3-Compartment parameters, KaTeX, and CSV export', async ({
    page,
  }) => {
    await startWorkbench(page);

    // +t_lag: the lag-time model is identified and t_lag is reported in hours
    await selectPreset(page, /delayed oral/i);
    await openStage(page, /parameters & proof/i);
    await expect(page.getByTestId('lag-time-model-pill')).toBeVisible();
    await expect(page.getByTestId('comp-param-tLag')).toContainText('h');

    // 3-Compartment IV Bolus: tri-exponential fit, gamma-phase parameters, KaTeX trace, CSV
    await openStage(page, /input & dose/i);
    await selectPreset(page, /3-comp iv bolus/i);
    await openStage(page, /plot & model id/i);
    await expect(
      page.getByRole('figure', { name: /semi-log concentration–time plot/i }).getByTestId('fitted-curve-line'),
    ).toBeVisible();
    await openStage(page, /parameters & proof/i);
    for (const key of ['gamma', 'v3', 'q3', 'k13', 'k31', 'tHalfGamma']) {
      await expect(page.getByTestId(`comp-param-${key}`)).toBeVisible();
    }
    await page.getByTestId('parameters-derivation-trace').getByRole('button', { name: /expand all/i }).click();
    await expectKatexTraceRendered(page, 'parameters-derivation-trace');

    const csv = await downloadText(page, () =>
      page.getByRole('button', { name: /export parameters csv/i }).click(),
    );
    for (const field of ['V₃', 'Q₃', 'k₁₃', '"Vd,γ"', '"t½,γ"']) {
      expect(csv.text).toContain(`,${field},`);
    }
  });
});

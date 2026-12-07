import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/**
 * Layout contract of every ConnectedButtonGroup on the page (ADR 0004): each label fits inside
 * its button, and the group ends at its right-most button (no empty track tail).
 */
async function connectedGroupLayoutProblems(page: Page): Promise<string[]> {
  return page.locator('.md-connected-group').evaluateAll((groups) =>
    groups.flatMap((group) => {
      const name = group.getAttribute('aria-label') ?? '?';
      const buttons = [...group.querySelectorAll('button')];
      const problems = buttons
        .filter((b) => b.scrollWidth > b.clientWidth + 1)
        .map((b) => `${name}: "${b.textContent}" overflows its button`);
      const groupRight = group.getBoundingClientRect().right;
      const buttonsRight = Math.max(...buttons.map((b) => b.getBoundingClientRect().right));
      if (groupRight - buttonsRight > 1) problems.push(`${name}: empty track tail`);
      return problems;
    }),
  );
}

/**
 * Every metric grid with a known item count shows only full rows (design rules §5): each grid
 * whose visual rows hold different numbers of metrics is reported as "testid-or-index: 5/5/2".
 */
async function partialMetricRows(page: Page): Promise<string[]> {
  return page.locator('.pk-open-metrics-grid[data-count]').evaluateAll((grids) =>
    grids.flatMap((grid, index) => {
      const rows = new Map<number, number>();
      for (const metric of grid.children) {
        const top = Math.round(metric.getBoundingClientRect().top);
        rows.set(top, (rows.get(top) ?? 0) + 1);
      }
      const counts = [...rows.values()];
      const name = grid.closest('[data-testid]')?.getAttribute('data-testid') ?? `grid ${index}`;
      return counts.every((count) => count === counts[0]) ? [] : [`${name}: ${counts.join('/')}`];
    }),
  );
}

async function selectPreset(page: Page, presetName: RegExp): Promise<void> {
  await page
    .getByRole('group', { name: /observation input method/i })
    .getByRole('button', { name: /presets/i })
    .click();
  await page.getByRole('button', { name: presetName }).click();
}

test.describe('PK Calculator Browser Smoke Suite', () => {
  test('renders Material Design 3 surfaces, D3/SVG log-scale charts, KaTeX Derivation Trace, and reproducible SVG/PNG/CSV/JSON exports', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Verify Landing Page, dual routes, empty Export hidden, and live theme toggle
    const root = page.getByTestId('workbench-root');
    await expect(root).toBeVisible();
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await expect(page.getByRole('button', { name: /^export json$/i })).toHaveCount(0);
    await expect(root).toHaveAttribute('data-theme', 'light');
    const lightBg = await root.evaluate((el) => getComputedStyle(el).backgroundColor);

    await page.getByRole('button', { name: /switch to dark theme/i }).click();
    await expect(root).toHaveAttribute('data-theme', 'dark');
    const darkBg = await root.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(darkBg).not.toBe(lightBg);

    await page.getByRole('button', { name: /switch to light theme/i }).click();
    await expect(root).toHaveAttribute('data-theme', 'light');

    // Enter Stage 1 via primary Landing Page CTA: starts centered before gate unlocks
    await page.getByRole('button', { name: /start pk analysis/i }).click();
    await expect(page.getByRole('button', { name: /^export json$/i })).toHaveCount(0);
    expect(await connectedGroupLayoutProblems(page)).toEqual([]);

    const inputStage = page.getByRole('region', { name: /input and dose/i });
    const inputCol = page.getByTestId('input-dose-input-col');
    await expect(inputStage).toHaveAttribute('data-layout', 'centered');
    await expect(page.getByTestId('input-dose-preview-col')).toHaveCount(0);
    const inputStageBox = await inputStage.boundingBox();
    const inputCenteredBox = await inputCol.boundingBox();
    expect(inputStageBox).not.toBeNull();
    expect(inputCenteredBox).not.toBeNull();
    expect(
      Math.abs(
        inputStageBox!.x +
          inputStageBox!.width / 2 -
          (inputCenteredBox!.x + inputCenteredBox!.width / 2),
      ),
    ).toBeLessThan(8);

    // 2. Switch to Presets pill, load 2-Comp IV Bolus preset (glides Stage 1 to split), and open Plot & Model ID
    await selectPreset(page, /2-comp iv bolus/i);
    await expect(inputStage).toHaveAttribute('data-layout', 'split');
    await expect(page.getByTestId('input-dose-preview-col')).toBeVisible();
    await expect
      .poll(async () => {
        const box = await inputCol.boundingBox();
        return box ? Math.abs(box.x - inputStageBox!.x) : Number.POSITIVE_INFINITY;
      })
      .toBeLessThan(8);
    expect(await partialMetricRows(page)).toEqual([]);
    await page.getByRole('navigation', { name: /workbench stages/i })
      .getByRole('button', { name: /plot & model id/i })
      .click();

    // Verify real D3/SVG Linear, Semi-Log (with log10 minor gridlines), and Residual plots
    const semiLogFigure = page.getByRole('figure', { name: /semi-log concentration–time plot/i });
    await expect(semiLogFigure).toBeVisible();
    const semiLogSvg = semiLogFigure.locator('svg.pk-plot-svg');
    const svgBox = await semiLogSvg.boundingBox();
    expect(svgBox).not.toBeNull();
    expect(svgBox!.width).toBeGreaterThan(250);
    expect(svgBox!.height).toBeGreaterThan(150);
    expect(await semiLogFigure.locator('.pk-plot-grid-minor').count()).toBeGreaterThan(5);
    await expect(semiLogFigure.getByTestId('fitted-curve-line')).toBeVisible();
    expect(await connectedGroupLayoutProblems(page)).toEqual([]);
    await expect(page.getByTestId('residual-diagnostics-panel')).toBeVisible();
    expect(await partialMetricRows(page)).toEqual([]);

    // 3. Verify real browser SVG and high-DPI PNG plot downloads
    const [svgDownload] = await Promise.all([
      page.waitForEvent('download'),
      semiLogFigure.getByRole('button', { name: /export .* as svg/i }).click(),
    ]);
    expect(svgDownload.suggestedFilename()).toMatch(/semi-log.*\.svg$/);
    const svgPath = await svgDownload.path();
    expect(svgPath).toBeTruthy();
    const svgContent = await readFile(svgPath, 'utf8');
    expect(svgContent).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svgContent).not.toContain('var(--');

    const [pngDownload] = await Promise.all([
      page.waitForEvent('download'),
      semiLogFigure.getByRole('button', { name: /export .* as png/i }).click(),
    ]);
    expect(pngDownload.suggestedFilename()).toMatch(/semi-log.*\.png$/);
    const pngPath = await pngDownload.path();
    expect(pngPath).toBeTruthy();
    const pngBytes = await readFile(pngPath);
    // Real PNG file magic signature: 89 50 4E 47 0D 0A 1A 0A
    expect(pngBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(
      true,
    );
    expect(pngBytes.byteLength).toBeGreaterThan(2000);

    // 4. Open Parameters & Proof, verify right-aligned Continue CTA, collapsible Trapezoidal Audit, KaTeX Derivation Trace, and CSV + JSON exports
    await page.getByRole('navigation', { name: /workbench stages/i })
      .getByRole('button', { name: /parameters & proof/i })
      .click();

    const exportBar = page.getByTestId('parameters-export-bar');
    const exportBarBox = await exportBar.boundingBox();
    const continueBtnBox = await exportBar
      .getByRole('button', { name: /continue to clinical dosing/i })
      .boundingBox();
    const printBtnBox = await exportBar
      .getByRole('button', { name: /print \/ save as pdf/i })
      .boundingBox();
    expect(exportBarBox).not.toBeNull();
    expect(continueBtnBox).not.toBeNull();
    expect(printBtnBox).not.toBeNull();
    // Continue CTA sits aligned to the right edge, well separated from the left export group
    expect(continueBtnBox!.x).toBeGreaterThan(printBtnBox!.x + printBtnBox!.width + 40);
    expect(
      Math.abs(exportBarBox!.x + exportBarBox!.width - (continueBtnBox!.x + continueBtnBox!.width)),
    ).toBeLessThan(40);

    const tracePanel = page.getByTestId('parameters-derivation-trace');
    const auditTrigger = tracePanel.getByRole('button', {
      name: /trapezoidal integration audit/i,
    });
    await expect(auditTrigger).toHaveAttribute('aria-expanded', 'false');
    await tracePanel.getByRole('button', { name: /expand all/i }).click();
    await expect(auditTrigger).toHaveAttribute('aria-expanded', 'true');
    const katexCount = await tracePanel.locator('.katex').count();
    expect(katexCount).toBeGreaterThanOrEqual(10);
    expect(await tracePanel.locator('.katex-error').count()).toBe(0);
    const firstKatexBox = await tracePanel.locator('.katex').first().boundingBox();
    expect(firstKatexBox).not.toBeNull();
    expect(firstKatexBox!.width).toBeGreaterThan(10);
    expect(firstKatexBox!.height).toBeGreaterThan(8);

    const originalAucText = await page.getByTestId('nca-metric-aucInf').textContent();

    const [csvDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /export parameters csv/i }).click(),
    ]);
    expect(csvDownload.suggestedFilename()).toMatch(/^pk-parameters-.*\.csv$/);
    const csvContent = await readFile(await csvDownload.path(), 'utf8');
    expect(csvContent).toContain('Category,Model,Parameter,Symbol,Estimate,Unit,SE,CV_Percent');
    expect(csvContent).toContain('Structural Model');

    // 5. Export deterministic JSON snapshot, Reset profile, and re-import to verify exact reproduction
    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /^export json$/i }).click(),
    ]);
    const snapshotPath = await jsonDownload.path();
    expect(snapshotPath).toBeTruthy();

    await page.getByRole('button', { name: /reset \/ new profile/i }).click();
    await expect(page.getByLabel(/^dose$/i)).toHaveValue('');

    await page.getByLabel(/import json snapshot/i).setInputFiles(snapshotPath);
    await expect(page.getByTestId('nca-metric-aucInf')).toHaveText(originalAucText ?? '');
  });

  test('renders Clinical Dosing Regimen Preview Plot and Print / Save-as-PDF report layout cleanly under @media print', async ({
    page,
  }) => {
    await page.goto('/');

    // Verify Direct Clinical Dosing route from Landing Page works in one click
    await page.getByRole('button', { name: /direct clinical dosing/i }).click();
    await expect(page.getByTestId('clinical-dosing-standalone-form')).toBeVisible();

    expect(await connectedGroupLayoutProblems(page)).toEqual([]);

    await page.getByRole('navigation', { name: /workbench stages/i })
      .getByRole('button', { name: /input & dose/i })
      .click();

    // Load 1-Comp Oral preset, configure Target-to-Dose query, and verify centered-to-sideways flow & Regimen Preview SVG
    await selectPreset(page, /1-comp oral/i);
    await page.getByRole('navigation', { name: /workbench stages/i })
      .getByRole('button', { name: /clinical dosing/i })
      .click();

    // Before entering Target Css: header card hugs mode pill width, input column is centered and covers the pill
    const dosingHeaderCard = page.getByTestId('clinical-dosing-header-card');
    const dosingModeTabs = page.getByRole('tablist', { name: /clinical target-to-dose mode/i });
    const dosingPanel = page.getByRole('tabpanel');
    const dosingInputCol = page.getByTestId('clinical-dosing-input-col');
    await expect(dosingPanel).toHaveAttribute('data-layout', 'centered');
    await expect(page.getByTestId('clinical-dosing-results')).toHaveCount(0);
    const headerCardBox = await dosingHeaderCard.boundingBox();
    const modeTabsBox = await dosingModeTabs.boundingBox();
    const panelBox = await dosingPanel.boundingBox();
    const centeredBox = await dosingInputCol.boundingBox();
    expect(headerCardBox).not.toBeNull();
    expect(modeTabsBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    expect(centeredBox).not.toBeNull();
    expect(modeTabsBox!.height).toBeLessThan(48);
    expect(headerCardBox!.width).toBeLessThanOrEqual(modeTabsBox!.width + 140);
    expect(centeredBox!.width).toBeGreaterThanOrEqual(modeTabsBox!.width);
    expect(Math.abs(headerCardBox!.width - centeredBox!.width)).toBeLessThan(8);
    const panelCenterX = panelBox!.x + panelBox!.width / 2;
    const inputCenterX = centeredBox!.x + centeredBox!.width / 2;
    expect(Math.abs(panelCenterX - inputCenterX)).toBeLessThan(8);

    await page.getByRole('textbox', { name: /target css,avg/i }).fill('12');

    // After entering Target Css: layout switches to split, input column moves to left edge, results appear
    await expect(dosingPanel).toHaveAttribute('data-layout', 'split');
    await expect(page.getByTestId('clinical-dosing-results')).toBeVisible();
    await expect
      .poll(async () => {
        const box = await dosingInputCol.boundingBox();
        return box ? Math.abs(box.x - panelBox!.x) : Number.POSITIVE_INFINITY;
      })
      .toBeLessThan(8);

    const regimenPlot = page.getByTestId('regimen-preview-plot');
    await expect(regimenPlot).toBeVisible();
    await expect(regimenPlot.getByTestId('regimen-preview-curve')).toBeVisible();

    // Open consolidated Print / PDF Report view
    await page.getByRole('button', { name: /print \/ pdf report/i }).click();
    const report = page.getByTestId('printable-report');
    await expect(report).toBeVisible();
    await expect(
      report.getByRole('figure', { name: /linear concentration–time plot/i }),
    ).toBeVisible();
    await expect(
      report.getByRole('figure', { name: /semi-log concentration–time plot/i }),
    ).toBeVisible();
    await expect(report.getByTestId('residual-diagnostics-panel')).toBeVisible();
    await expect(report.getByTestId('print-derivation-trace').locator('.katex').first()).toBeVisible();

    // Emulate real print media and assert interactive chrome hides while report charts & KaTeX stay visible
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.pk-topbar')).toBeHidden();
    await expect(page.locator('.pk-nav-rail')).toBeHidden();
    await expect(page.locator('.pk-print-toolbar')).toBeHidden();
    await expect(report).toBeVisible();
    const printPlotBox = await report
      .getByRole('figure', { name: /semi-log concentration–time plot/i })
      .locator('svg.pk-plot-svg')
      .boundingBox();
    expect(printPlotBox).not.toBeNull();
    expect(printPlotBox!.width).toBeGreaterThan(200);
    expect(printPlotBox!.height).toBeGreaterThan(100);
  });

  test('fits every stage inside the viewport with no horizontal page scroll and an unclipped stage rail, from phone to desktop', async ({
    page,
  }) => {
    const stages = [/input & dose/i, /plot & model id/i, /parameters & proof/i, /clinical dosing/i];
    const overflowing: string[] = [];
    const record = async (where: string) => {
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      if (scrollWidth > innerWidth) overflowing.push(`${where}: ${scrollWidth} > ${innerWidth}`);
    };

    for (const width of [375, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await page.evaluate(() => window.localStorage.clear());
      await page.reload();
      await record(`${width}px landing`);
      await page.getByRole('button', { name: /start pk analysis/i }).click();
      await selectPreset(page, /2-comp iv bolus/i);
      const nav = page.getByRole('navigation', { name: /workbench stages/i });
      for (const stage of stages) {
        await nav.getByRole('button', { name: stage }).click();
        await record(`${width}px ${stage.source}`);
      }
      // Clinical Dosing is open: every mode, including the typed-in Michaelis–Menten form
      for (const tab of await page.getByRole('tab').all()) {
        await tab.click();
        await record(`${width}px dosing ${await tab.textContent()}`);
      }
      // From tablet up, every stage button is visible without scrolling the rail
      if (width >= 768) {
        const railClipped = await nav.evaluate((rail) => rail.scrollWidth > rail.clientWidth + 1);
        if (railClipped) overflowing.push(`${width}px stage rail clipped`);
      }
    }

    expect(overflowing).toEqual([]);
  });
});

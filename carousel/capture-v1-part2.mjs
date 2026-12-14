import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = 'https://pk-calculator-five.vercel.app';
const OUT_DIR = path.resolve('carousel/captures-v1');

async function selectPreset(page, presetRegex) {
  await page
    .getByRole('group', { name: /observation input method/i })
    .getByRole('button', { name: /presets/i })
    .click();
  await page.getByRole('button', { name: presetRegex }).click();
  await page.waitForTimeout(350);
}

async function openStage(page, stageRegex) {
  await page
    .getByRole('navigation', { name: /workbench stages/i })
    .getByRole('button', { name: stageRegex })
    .click();
  await page.waitForTimeout(550);
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();

  try {
    const context = await browser.newContext({
      viewport: { width: 1120, height: 1000 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /start pk analysis/i }).click();
    await selectPreset(page, /2-comp iv bolus/i);

    // Stage 3: Parameters & Proof
    await openStage(page, /parameters & proof/i);
    await page.waitForTimeout(600);
    // Unstick header for clean element captures
    await page.evaluate(() => {
      const h = document.querySelector('header');
      if (h) h.style.position = 'static';
    });

    // Capture NCA Metrics panel
    const ncaPanel = page.getByTestId('nca-metrics-panel');
    if (await ncaPanel.count()) {
      await ncaPanel.screenshot({ path: path.join(OUT_DIR, 'stage3-nca.png') });
      console.log('Captured stage3-nca.png');
    }

    // Capture Compartmental Parameter table card
    const paramTable = page.locator('table').filter({ hasText: /95% CI/i }).first();
    if (await paramTable.count()) {
      const paramCard = paramTable.locator('xpath=ancestor::section[1] | ancestor::div[contains(@class,"card") or contains(@class,"panel")][1]').first();
      if (await paramCard.count()) {
        await paramCard.screenshot({ path: path.join(OUT_DIR, 'stage3-params.png') });
        console.log('Captured stage3-params.png');
      }
    }

    // Capture KaTeX Derivation Trace (first accordion expanded)
    const tracePanel = page.getByTestId('parameters-derivation-trace');
    if (await tracePanel.count()) {
      const firstDetailsBtn = tracePanel.locator('button').filter({ hasText: /NCA|Terminal/i }).first();
      if (await firstDetailsBtn.count()) {
        await firstDetailsBtn.click();
      } else {
        await tracePanel.getByRole('button', { name: /expand all/i }).click();
      }
      await tracePanel.locator('.katex').first().waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(350);
      // Capture just the first expanded derivation card cleanly!
      const firstSection = tracePanel.locator('section, article, [class*="trace-section"], [class*="accordion"]').first();
      if (await firstSection.count()) {
        await firstSection.screenshot({ path: path.join(OUT_DIR, 'stage3-katex-step.png') });
        console.log('Captured stage3-katex-step.png');
      }
    }

    // Stage 4: Clinical Dosing with Target Css,avg = 12 -> triggers live Regimen Preview Plot!
    await page.evaluate(() => window.scrollTo(0, 0));
    await openStage(page, /clinical dosing/i);
    await page.waitForTimeout(600);
    await page.locator('input[placeholder*="12"], input[type="number"], input[inputmode="decimal"]').first().fill('12');
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const h = document.querySelector('header');
      if (h) h.style.position = 'static';
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(200);

    // Find the regimen preview plot figure and the right-hand dosing results panel!
    const dosingFigures = page.locator('figure');
    const figCount = await dosingFigures.count();
    console.log('Stage 4 figures:', figCount);
    if (figCount > 0) {
      await dosingFigures.first().screenshot({ path: path.join(OUT_DIR, 'stage4-regimen-plot.png') });
      console.log('Captured stage4-regimen-plot.png');
    }
    const splitEl = page.locator('[data-layout="split"]').first();
    if (await splitEl.count()) {
      await splitEl.screenshot({ path: path.join(OUT_DIR, 'stage4-split.png') });
      console.log('Captured stage4-split.png');
    }

    // Michaelis-Menten preset -> Stage 2 semi-log convex curvature
    await page.evaluate(() => window.scrollTo(0, 0));
    await openStage(page, /input & dose/i);
    await selectPreset(page, /michaelis/i);
    await openStage(page, /plot & model id/i);
    await page.getByTestId('fitted-curve-line').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const h = document.querySelector('header');
      if (h) h.style.position = 'static';
    });
    const mmSemiLog = page.getByRole('figure', { name: /semi-log concentration–time plot/i });
    await mmSemiLog.screenshot({ path: path.join(OUT_DIR, 'stage2-mm-semilog.png') });
    console.log('Captured stage2-mm-semilog.png');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

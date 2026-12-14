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
  await page.waitForTimeout(500);
}

async function setHeaderPosition(page, staticPos) {
  await page.evaluate((isStatic) => {
    const header = document.querySelector('header');
    if (header) {
      header.style.position = isStatic ? 'static' : '';
    }
  }, staticPos);
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();

  try {
    const context = await browser.newContext({
      viewport: { width: 1120, height: 960 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    // 1. Landing Hero (real live V1 app!)
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(450);
    await page.locator('.pk-landing-hero').screenshot({
      path: path.join(OUT_DIR, 'landing-hero.png'),
    });
    console.log('Captured landing-hero.png');

    // Enter workbench -> load 2-Comp IV Bolus (V1 preset)
    await page.getByRole('button', { name: /start pk analysis/i }).click();
    await page.waitForTimeout(350);
    await selectPreset(page, /2-comp iv bolus/i);

    // 2. Stage 2: Plot & Model ID (2-Comp IV Bolus with Feathering Overlay)
    await openStage(page, /plot & model id/i);
    await page.getByTestId('fitted-curve-line').first().waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(450);

    // Enable Feathering Overlay
    const featherBtn = page.getByRole('button', { name: /feathering overlay/i });
    if (await featherBtn.isVisible()) {
      await featherBtn.click();
      await page.waitForTimeout(450);
    }

    // Temporarily un-stick header so element screenshots never get clipped by header
    await setHeaderPosition(page, true);
    await page.waitForTimeout(150);

    // Capture the Semi-Log figure with Feathering Overlay cleanly!
    const semiLogFigure = page.getByRole('figure', { name: /semi-log concentration–time plot/i });
    await semiLogFigure.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await semiLogFigure.screenshot({ path: path.join(OUT_DIR, 'stage2-semilog-feathering.png') });
    console.log('Captured stage2-semilog-feathering.png');

    // Capture both Linear + Semi-Log figures together via their parent container
    const figuresParent = semiLogFigure.locator('xpath=..');
    await figuresParent.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await figuresParent.screenshot({ path: path.join(OUT_DIR, 'stage2-dual-plots.png') });
    console.log('Captured stage2-dual-plots.png');

    // Capture the V1 AICc model comparison card (no 3-comp!)
    const aiccTable = page.locator('table').filter({ hasText: /AICc/i }).first();
    const aiccCard = aiccTable.locator('xpath=ancestor::section[1] | ancestor::div[contains(@class,"card") or contains(@class,"panel")][1]').first();
    await aiccCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await aiccCard.screenshot({ path: path.join(OUT_DIR, 'stage2-aicc-card.png') });
    console.log('Captured stage2-aicc-card.png');

    // 3. Stage 3: Parameters & Proof (2-Comp IV Bolus -> Schematic + KaTeX Derivation Trace + NCA)
    await setHeaderPosition(page, false);
    await openStage(page, /parameters & proof/i);
    await page.waitForTimeout(600);
    await setHeaderPosition(page, true);
    await page.waitForTimeout(150);

    // Capture Compartmental Schematic SVG card (just the schematic wrapper, not full 15-row table)
    const schematicWrap = page.locator('.pk-schematic-card, [data-testid="model-schematic"]').first();
    if (await schematicWrap.count()) {
      await schematicWrap.scrollIntoViewIfNeeded();
      await schematicWrap.screenshot({ path: path.join(OUT_DIR, 'stage3-schematic.png') });
      console.log('Captured stage3-schematic.png via schematicWrap');
    } else {
      const schematicSvg = page.locator('svg').filter({ hasText: /Central|Vc|CL/i }).first();
      const box = await schematicSvg.locator('xpath=..').boundingBox();
      if (box) {
        await schematicSvg.locator('xpath=..').screenshot({ path: path.join(OUT_DIR, 'stage3-schematic.png') });
        console.log('Captured stage3-schematic.png via svg parent');
      }
    }

    // Expand KaTeX Derivation Trace and capture top 2 steps cleanly
    const tracePanel = page.getByTestId('parameters-derivation-trace');
    await tracePanel.scrollIntoViewIfNeeded();
    await tracePanel.getByRole('button', { name: /expand all/i }).click();
    await tracePanel.locator('.katex').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(450);
    const traceFullBox = await tracePanel.boundingBox();
    if (traceFullBox) {
      // Screenshot the element clipped to top 590px so steps 1 & 2 look crisp without cutoff
      await tracePanel.screenshot({
        path: path.join(OUT_DIR, 'stage3-katex-trace.png'),
        clip: { x: 0, y: 0, width: traceFullBox.width, height: Math.min(traceFullBox.height, 560) },
      });
      console.log('Captured stage3-katex-trace.png');
    }

    // 4. Stage 4: Clinical Dosing — fill Target Css,avg = 12 so the split Regimen Preview Plot renders!
    await setHeaderPosition(page, false);
    await openStage(page, /clinical dosing/i);
    await page.waitForTimeout(600);

    // Enter Target Css,avg = 12
    const targetInput = page.getByLabel(/target css,avg/i);
    await targetInput.fill('12');
    await page.waitForTimeout(700);

    await setHeaderPosition(page, true);
    await page.waitForTimeout(200);

    // Capture the Regimen Preview + Recommendations pane (or whole split layout)
    const dosingSplit = page.locator('[data-layout="split"]').first();
    if (await dosingSplit.count()) {
      await dosingSplit.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const box = await dosingSplit.boundingBox();
      await dosingSplit.screenshot({
        path: path.join(OUT_DIR, 'stage4-dosing-split.png'),
        clip: box ? { x: 0, y: 0, width: box.width, height: Math.min(box.height, 740) } : undefined,
      });
      console.log('Captured stage4-dosing-split.png');
    }

    // Also capture Michaelis–Menten Preset (V1 nonlinear phenytoin/MM!) on Stage 2 to show convex curvature!
    await setHeaderPosition(page, false);
    await openStage(page, /input & dose/i);
    await selectPreset(page, /michaelis/i);
    await openStage(page, /plot & model id/i);
    await page.getByTestId('fitted-curve-line').first().waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(450);
    await setHeaderPosition(page, true);
    await page.waitForTimeout(150);
    const mmSemiLog = page.getByRole('figure', { name: /semi-log concentration–time plot/i });
    const mmParent = mmSemiLog.locator('xpath=..');
    await mmParent.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await mmParent.screenshot({ path: path.join(OUT_DIR, 'stage2-mm-dual-plots.png') });
    console.log('Captured stage2-mm-dual-plots.png');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

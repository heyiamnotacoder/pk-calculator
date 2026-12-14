// Captures the top of each redesign trial's landing page for the design-trials deck.
// Needs the trial builds served locally first (see designTrials.mjs).
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { CAPTURE_VIEWPORT, CAPTURES_DIR, DESIGN_TRIALS, captureFile } from './designTrials.mjs';

const BASE_URL = 'http://localhost:4173';

/** Scrolls the whole page so scroll-triggered reveals run, then settles every animation. */
async function settlePage(page) {
  await page.evaluate(async () => {
    const step = window.innerHeight / 2;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo(0, 0);
    document.getAnimations().forEach((animation) => animation.finish());
  });
  await page.waitForTimeout(300);
}

async function main() {
  await fs.mkdir(CAPTURES_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: CAPTURE_VIEWPORT,
      deviceScaleFactor: 1.5,
      colorScheme: 'light',
    });
    const page = await context.newPage();
    for (const trial of DESIGN_TRIALS) {
      await page.goto(`${BASE_URL}/${trial.build}/`, { waitUntil: 'networkidle' });
      await settlePage(page);
      await page.screenshot({
        path: path.join(CAPTURES_DIR, captureFile(trial)),
        fullPage: true,
        clip: { x: 0, y: 0, width: CAPTURE_VIEWPORT.width, height: trial.cropHeight },
      });
      console.log(`Captured ${captureFile(trial)} (${trial.branch})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

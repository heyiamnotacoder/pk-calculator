// Renders the design-trials deck: one overview slide of all six redesign trials,
// then one slide per design. Output is 2× PNG slides for posting on X.
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { CAPTURE_VIEWPORT, CAPTURES_DIR, DESIGN_TRIALS, captureFile } from './designTrials.mjs';
import {
  BASE_CSS,
  FOOTER_CSS,
  HEADING_CSS,
  SHOT_FRAME_CSS,
  fontFaceCss,
  slideFooter,
} from './shared.mjs';

const OUT_DIR = path.resolve('carousel');
const SLIDES_DIR = path.join(OUT_DIR, 'design-trials-slides');
const HTML_PATH = path.join(OUT_DIR, 'design-trials.html');
const TOTAL_SLIDES = DESIGN_TRIALS.length + 1;

const DECK_CSS = `
.trial-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 28px 18px;
}

/* The number badge hangs over the top edge, above each page's empty header centre. */
.trial-cell {
  position: relative;
  overflow: visible;
}

/* The overview shows only the first viewport of each page. */
.trial-cell img {
  aspect-ratio: ${CAPTURE_VIEWPORT.width} / ${CAPTURE_VIEWPORT.height};
  object-fit: cover;
  object-position: top;
}

.trial-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 46px;
  height: 46px;
  border-radius: 14px;
  background: #6750A4;
  color: #FFFFFF;
  font-family: 'JetBrains Mono', monospace;
  font-size: 24px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.trial-cell .trial-badge {
  position: absolute;
  top: -20px;
  left: 50%;
  transform: translateX(-50%);
  box-shadow: 0 6px 16px -6px rgba(20, 18, 24, 0.6);
}

.trial-heading {
  display: flex;
  align-items: center;
  gap: 18px;
}

.trial-heading .slide-h2 {
  margin-bottom: 0;
}

.trial-stage {
  flex: 1;
  display: flex;
  align-items: center;
  padding: 22px 0;
}

.trial-stage .shot-frame {
  width: 100%;
}
`;

const captureSrc = (trial) => `${path.basename(CAPTURES_DIR)}/${captureFile(trial)}`;

function overviewSlide() {
  const cells = DESIGN_TRIALS.map(
    (trial) => `
      <div class="trial-cell shot-frame shot-frame-tight">
        <img src="${captureSrc(trial)}" alt="Design ${trial.number}"/>
        <span class="trial-badge">${trial.number}</span>
      </div>`,
  ).join('');
  return `
<section class="slide slide-dark" id="slide-01">
  <div>
    <h2 class="slide-h2 slide-h2-dark">Six landing pages for one calculator. Which would you ship?</h2>
    <p class="slide-lead slide-lead-dark">Same app, six redesign trials. Reply with a number.</p>
    <div class="trial-grid">${cells}</div>
  </div>
  ${slideFooter(1, TOTAL_SLIDES, 'dark')}
</section>`;
}

function trialSlide(trial, index) {
  const id = `slide-${String(index).padStart(2, '0')}`;
  return `
<section class="slide slide-light" id="${id}">
  <div class="trial-heading">
    <span class="trial-badge">${trial.number}</span>
    <h2 class="slide-h2">Design ${trial.number}</h2>
  </div>
  <div class="trial-stage">
    <div class="shot-frame shot-frame-tight">
      <img src="${captureSrc(trial)}" alt="Design ${trial.number} landing page"/>
    </div>
  </div>
  ${slideFooter(index, TOTAL_SLIDES, 'light')}
</section>`;
}

async function buildHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>PK Calculator — Landing page design trials</title>
<style>
${await fontFaceCss()}
${BASE_CSS}
${HEADING_CSS}
${SHOT_FRAME_CSS}
${FOOTER_CSS}
${DECK_CSS}
</style>
</head>
<body>
${overviewSlide()}
${DESIGN_TRIALS.map((trial, i) => trialSlide(trial, i + 2)).join('\n')}
</body>
</html>`;
}

async function main() {
  await fs.mkdir(SLIDES_DIR, { recursive: true });
  await fs.writeFile(HTML_PATH, await buildHtml(), 'utf8');

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1080, height: 1350 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.goto(pathToFileURL(HTML_PATH).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);

    for (let i = 1; i <= TOTAL_SLIDES; i += 1) {
      const id = `slide-${String(i).padStart(2, '0')}`;
      const slide = page.locator(`#${id}`);
      const overflow = await slide.evaluate((el) => el.scrollHeight - el.clientHeight);
      if (overflow > 0) throw new Error(`${id} overflows its slide by ${overflow}px`);
      await slide.screenshot({ path: path.join(SLIDES_DIR, `${id}.png`) });
      console.log(`Rendered ${id}.png`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import {
  BASE_CSS,
  BRAND_MARK_SVG,
  FOOTER_CSS,
  HEADING_CSS,
  SHOT_FRAME_CSS,
  fontFaceCss,
  slideFooter,
} from './shared.mjs';

const OUT_DIR = path.resolve('carousel');
const SLIDES_DIR = path.join(OUT_DIR, 'slides');
const CAPTURES_DIR = path.join(OUT_DIR, 'captures-v1');

async function imgDataUri(filename) {
  const buf = await fs.readFile(path.join(CAPTURES_DIR, filename));
  return `data:image/png;base64,${buf.toString('base64')}`;
}

/** Exact biexponential 2-Comp IV Bolus semi-log plot (C(t) = 40*e^-1.5t + 10*e^-0.12t) */
function buildCoverHeroSvg() {
  const W = 860;
  const H = 430;
  const padL = 78;
  const padR = 28;
  const padT = 26;
  const padB = 54;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const tMax = 25;
  const logMin = Math.log10(0.35);
  const logMax = Math.log10(75);
  const xOf = (t) => padL + (t / tMax) * innerW;
  const yOf = (c) => {
    const lc = Math.log10(Math.max(0.35, c));
    return padT + (1 - (lc - logMin) / (logMax - logMin)) * innerH;
  };

  // Fitted curve C(t) = 40*e^(-1.5t) + 10*e^(-0.12t)
  const fitPts = [];
  for (let i = 0; i <= 120; i += 1) {
    const t = (i / 120) * 24;
    const c = 40 * Math.exp(-1.5 * t) + 10 * Math.exp(-0.12 * t);
    fitPts.push(`${xOf(t).toFixed(1)},${yOf(c).toFixed(1)}`);
  }
  const fitPath = `M ${fitPts.join(' L ')}`;

  // Extrapolated terminal phase: 10*e^(-0.12t) from t=0 to t=24
  const termStart = `${xOf(0).toFixed(1)},${yOf(10).toFixed(1)}`;
  const termEnd = `${xOf(24).toFixed(1)},${yOf(10 * Math.exp(-0.12 * 24)).toFixed(1)}`;

  // Peeled distribution residuals: 40*e^(-1.5t) from t=0 to t=3.1
  const distStart = `${xOf(0).toFixed(1)},${yOf(40).toFixed(1)}`;
  const distEnd = `${xOf(3.15).toFixed(1)},${yOf(40 * Math.exp(-1.5 * 3.15)).toFixed(1)}`;

  // Exact preset observations
  const obs = [
    { t: 0.25, c: 37.196, term: false },
    { t: 0.5, c: 28.312, term: false },
    { t: 1, c: 17.794, term: false },
    { t: 1.5, c: 12.569, term: false },
    { t: 2, c: 9.8578, term: false },
    { t: 3, c: 7.4211, term: false },
    { t: 4, c: 6.287, term: true },
    { t: 6, c: 4.8725, term: true },
    { t: 8, c: 3.8292, term: true },
    { t: 12, c: 2.3693, term: true },
    { t: 16, c: 1.4661, term: true },
    { t: 24, c: 0.56135, term: true },
  ];

  const yTicks = [0.5, 1, 5, 10, 50];
  const xTicks = [0, 5, 10, 15, 20, 25];

  return `
  <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="fitGlow" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#7EE2B8" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#7EE2B8" stop-opacity="0.0"/>
      </linearGradient>
    </defs>

    <!-- Plot area subtle surface -->
    <rect x="${padL}" y="${padT}" width="${innerW}" height="${innerH}" rx="14" fill="#18161E" stroke="rgba(230,224,233,0.08)" stroke-width="1"/>

    <!-- Horizontal grid lines -->
    ${yTicks
      .map((v) => {
        const y = yOf(v).toFixed(1);
        return `
          <line x1="${padL}" y1="${y}" x2="${padL + innerW}" y2="${y}" stroke="rgba(230,224,233,0.08)" stroke-width="1"/>
          <text x="${padL - 12}" y="${Number(y) + 5}" text-anchor="end" fill="#938F99" font-family="JetBrains Mono" font-size="14">${v}</text>
        `;
      })
      .join('')}

    <!-- Vertical grid lines -->
    ${xTicks
      .map((t) => {
        const x = xOf(t).toFixed(1);
        return `
          <line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + innerH}" stroke="rgba(230,224,233,0.06)" stroke-width="1"/>
          <text x="${x}" y="${padT + innerH + 26}" text-anchor="middle" fill="#938F99" font-family="JetBrains Mono" font-size="14">${t} h</text>
        `;
      })
      .join('')}

    <!-- Axis titles -->
    <text x="20" y="${padT + innerH / 2}" transform="rotate(-90 20 ${padT + innerH / 2})" text-anchor="middle" fill="#CAC4D0" font-family="Plus Jakarta Sans" font-size="14" font-weight="600">Conc. (mg/L, log₁₀)</text>

    <!-- Area fill under fitted curve -->
    <path d="${fitPath} L ${xOf(24).toFixed(1)},${(padT + innerH).toFixed(1)} L ${xOf(0).toFixed(1)},${(padT + innerH).toFixed(1)} Z" fill="url(#fitGlow)"/>

    <!-- Peeled distribution residual line -->
    <line x1="${distStart.split(',')[0]}" y1="${distStart.split(',')[1]}" x2="${distEnd.split(',')[0]}" y2="${distEnd.split(',')[1]}"
      stroke="#FCD34D" stroke-width="2.5" stroke-dasharray="8 6" stroke-linecap="round"/>

    <!-- Extrapolated terminal phase line -->
    <line x1="${termStart.split(',')[0]}" y1="${termStart.split(',')[1]}" x2="${termEnd.split(',')[0]}" y2="${termEnd.split(',')[1]}"
      stroke="#F48FB1" stroke-width="2.5" stroke-dasharray="9 6" stroke-linecap="round"/>

    <!-- Fitted biexponential curve -->
    <path d="${fitPath}" fill="none" stroke="#7EE2B8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>

    <!-- Observations -->
    ${obs
      .map((p) => {
        const x = xOf(p.t).toFixed(1);
        const y = yOf(p.c).toFixed(1);
        if (p.term) {
          return `
            <circle cx="${x}" cy="${y}" r="10.5" fill="rgba(244,143,177,0.14)" stroke="#F48FB1" stroke-width="2.2"/>
            <circle cx="${x}" cy="${y}" r="4.8" fill="#F48FB1"/>
          `;
        }
        return `
          <circle cx="${x}" cy="${y}" r="6.2" fill="#18161E"/>
          <circle cx="${x}" cy="${y}" r="4.8" fill="#D0BCFF"/>
        `;
      })
      .join('')}

    <!-- Clean plot annotations -->
    <text x="${xOf(2.55).toFixed(1)}" y="${(yOf(1.65) + 4).toFixed(1)}" fill="#FCD34D" font-family="JetBrains Mono" font-size="13.5" font-weight="500">Peeled A·e⁻ᵅᵗ</text>
    <text x="${xOf(14.5).toFixed(1)}" y="${(yOf(3.2)).toFixed(1)}" fill="#F48FB1" font-family="JetBrains Mono" font-size="13.5" font-weight="500">Terminal B·e⁻ᵝᵗ (λz = 0.120 h⁻¹)</text>
    <text x="${xOf(5.8).toFixed(1)}" y="${(yOf(16.5)).toFixed(1)}" fill="#7EE2B8" font-family="JetBrains Mono" font-size="14" font-weight="600">2-Comp IV Bolus Fit</text>
  </svg>`;
}

async function buildHtml() {
  const fontsCss = await fontFaceCss();
  const imgLanding = await imgDataUri('landing-hero.png');
  const imgFeathering = await imgDataUri('stage2-semilog-feathering.png');
  const imgMm = await imgDataUri('stage2-mm-semilog.png');
  const imgNca = await imgDataUri('stage3-nca.png');
  const imgKatex = await imgDataUri('stage3-katex-clean.png');
  const imgDosingRec = await imgDataUri('stage4-rec-crop.png');
  const imgDosingPlot = await imgDataUri('stage4-regimen-plot.png');

  const TOTAL = 8;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>PK Calculator — LinkedIn Carousel</title>
<style>
${fontsCss}

${BASE_CSS}/* Header / Brand Bar on Cover */
.cover-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 34px;
}

.brand-pill {
  display: inline-flex;
  align-items: center;
  gap: 14px;
}

.brand-icon-lg {
  width: 48px;
  height: 48px;
  border-radius: 15px;
  background: #4F378B;
  color: #EADDFF;
  display: flex;
  align-items: center;
  justify-content: center;
}

.brand-icon-lg svg {
  width: 26px;
  height: 26px;
}

.brand-name-lg {
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #F5EFFA;
}

.meta-pill-dark {
  font-family: 'JetBrains Mono', monospace;
  font-size: 16px;
  font-weight: 500;
  color: #D0BCFF;
  background: #2B2930;
  padding: 10px 18px;
  border-radius: 999px;
}

/* Typography */
.cover-h1 {
  font-size: 70px;
  line-height: 1.04;
  font-weight: 800;
  letter-spacing: -0.038em;
  color: #F7F2FA;
  margin-bottom: 24px;
}

.cover-lead {
  font-size: 27px;
  line-height: 1.42;
  font-weight: 400;
  color: #CAC4D0;
  max-width: 880px;
  margin-bottom: 34px;
}

${HEADING_CSS}
.mono {
  font-family: 'JetBrains Mono', monospace;
  font-variant-numeric: tabular-nums;
}

/* Cover Visual Box */
.cover-chart-card {
  background: #1D1B20;
  border-radius: 28px;
  padding: 24px 24px 22px 24px;
  border: 1px solid rgba(230, 224, 233, 0.08);
  box-shadow: 0 18px 42px -12px rgba(0, 0, 0, 0.55);
}

.cover-chart-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  padding: 0 8px;
}

.cover-chart-title {
  font-size: 18px;
  font-weight: 600;
  color: #E6E0E9;
}

.cover-chart-sub {
  font-family: 'JetBrains Mono', monospace;
  font-size: 15px;
  color: #938F99;
}

.cover-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
  margin-top: 16px;
}

.cover-stat {
  background: #2B2930;
  border-radius: 18px;
  padding: 16px 20px;
}

.cover-stat-label {
  font-size: 14.5px;
  color: #CAC4D0;
  margin-bottom: 4px;
}

.cover-stat-val {
  font-family: 'JetBrains Mono', monospace;
  font-size: 25px;
  font-weight: 700;
  color: #7EE2B8;
}

.cover-stat-val.rose {
  color: #F48FB1;
}

.cover-stat-val.violet {
  color: #D0BCFF;
}

.cover-cta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 26px;
}

.swipe-pill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  background: #4F378B;
  color: #F5EFFA;
  font-size: 19px;
  font-weight: 600;
  padding: 13px 24px;
  border-radius: 999px;
}

/* Problem Slide (Slide 2) */
.problem-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  margin-top: 16px;
}

.tonal-card {
  background: #FFFFFF;
  border-radius: 28px;
  padding: 36px 34px 34px 34px;
  border: 1px solid rgba(29, 27, 32, 0.07);
  box-shadow: 0 2px 10px -4px rgba(103, 80, 164, 0.08);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.tonal-card.soft {
  background: #F3EDF7;
  border-color: transparent;
  box-shadow: none;
}

.problem-title {
  font-size: 25px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #1D1B20;
  margin-bottom: 10px;
}

.problem-examples {
  font-family: 'JetBrains Mono', monospace;
  font-size: 15.5px;
  color: #6750A4;
  background: #F3EDF7;
  display: inline-block;
  padding: 6px 12px;
  border-radius: 10px;
  margin-bottom: 16px;
  align-self: flex-start;
}

.problem-body {
  font-size: 21px;
  line-height: 1.46;
  color: #49454F;
}

.plum-banner {
  margin-top: 28px;
  background: #21005D;
  color: #FEF7FF;
  border-radius: 28px;
  padding: 38px 40px;
}

.plum-banner-title {
  font-size: 25px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #EADDFF;
  margin-bottom: 8px;
}

.plum-banner-body {
  font-size: 22px;
  line-height: 1.45;
  color: #F7F2FA;
}

${SHOT_FRAME_CSS}/* 4-Step Grid (Slide 3) */
.steps-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  margin-top: 22px;
}

.step-card {
  background: #F3EDF7;
  border-radius: 22px;
  padding: 22px 24px;
}

.step-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.step-num {
  font-family: 'JetBrains Mono', monospace;
  font-size: 16px;
  font-weight: 700;
  color: #FFFFFF;
  background: #6750A4;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.step-title {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #1D1B20;
}

.step-desc {
  font-size: 19px;
  line-height: 1.42;
  color: #49454F;
}

.direct-note {
  margin-top: 16px;
  background: #EADDFF;
  color: #21005D;
  border-radius: 18px;
  padding: 16px 22px;
  font-size: 19px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

/* Info Strip (3-col / 2-col below plots) */
.info-strip-3 {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin-top: 20px;
}

.info-strip-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
  margin-top: 20px;
}

.info-tile {
  background: #F3EDF7;
  border-radius: 22px;
  padding: 20px 22px;
}

.info-tile-teal {
  background: #D7F3EF;
}

.info-tile-title {
  font-size: 19.5px;
  font-weight: 700;
  color: #1D1B20;
  margin-bottom: 6px;
  letter-spacing: -0.015em;
}

.info-tile-teal .info-tile-title {
  color: #063B36;
}

.info-tile-body {
  font-size: 17.5px;
  line-height: 1.42;
  color: #49454F;
}

.info-tile-teal .info-tile-body {
  color: #0B4D46;
}

/* Stacked Screenshots (Slide 6 & Slide 7) */
.stack-shots {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* Dark Closing Slide (Slide 8) */
.dark-proof-stack {
  display: flex;
  flex-direction: column;
  gap: 22px;
  margin-top: 14px;
}

.dark-card {
  background: #211F26;
  border-radius: 26px;
  padding: 30px 32px;
  border: 1px solid rgba(230, 224, 233, 0.07);
}

.dark-card-title {
  font-size: 23px;
  font-weight: 700;
  color: #F5EFFA;
  margin-bottom: 7px;
  display: flex;
  align-items: center;
  gap: 12px;
}

.accent-dot {
  width: 11px;
  height: 11px;
  border-radius: 999px;
  background: #7EE2B8;
  flex-shrink: 0;
}

.accent-dot.violet {
  background: #D0BCFF;
}

.accent-dot.rose {
  background: #F48FB1;
}

.dark-card-body {
  font-size: 20px;
  line-height: 1.44;
  color: #CAC4D0;
}

.cta-box-dark {
  margin-top: 22px;
  background: #4F378B;
  border-radius: 28px;
  padding: 30px 34px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.cta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.cta-label {
  font-size: 18px;
  font-weight: 600;
  color: #EADDFF;
}

.cta-link {
  font-family: 'JetBrains Mono', monospace;
  font-size: 21px;
  font-weight: 700;
  color: #FFFFFF;
  background: rgba(20, 18, 24, 0.34);
  padding: 10px 18px;
  border-radius: 14px;
}

.disclaimer {
  margin-top: 16px;
  font-size: 15.5px;
  line-height: 1.42;
  color: #938F99;
}

${FOOTER_CSS}</style>
</head>
<body>

<!-- ==================== SLIDE 1: COVER ==================== -->
<section class="slide slide-dark" id="slide-01">
  <div>
    <div class="cover-topbar">
      <div class="brand-pill">
        <span class="brand-icon-lg">${BRAND_MARK_SVG}</span>
        <span class="brand-name-lg">PK Calculator</span>
      </div>
      <span class="meta-pill-dark">Open Source · Apache-2.0</span>
    </div>

    <h1 class="cover-h1">A deterministic PK workbench in your browser.</h1>
    <p class="cover-lead">
      Run non-compartmental analysis, automatic structural model fitting, step-by-step KaTeX derivations, and clinical dosing locally with zero backend.
    </p>

    <div class="cover-chart-card">
      <div class="cover-chart-header">
        <span class="cover-chart-title">2-Compartment IV Bolus · Semi-Log Feathering</span>
        <span class="cover-chart-sub">Dose 500 mg · 1/C² LM Fit</span>
      </div>
      ${buildCoverHeroSvg()}
      <div class="cover-stats">
        <div class="cover-stat">
          <div class="cover-stat-label">Systemic Clearance (CL)</div>
          <div class="cover-stat-val">4.55 L/h</div>
        </div>
        <div class="cover-stat">
          <div class="cover-stat-label">Terminal Half-Life (t½,β)</div>
          <div class="cover-stat-val rose">5.78 h</div>
        </div>
        <div class="cover-stat">
          <div class="cover-stat-label">Steady-State Volume (Vss)</div>
          <div class="cover-stat-val violet">29.4 L</div>
        </div>
      </div>
    </div>

    <div class="cover-cta-row">
      <span class="mono" style="font-size: 17.5px; color: #CAC4D0;">Free · No login · Runs locally</span>
      <span class="swipe-pill">Swipe to see how it works →</span>
    </div>
  </div>
  ${slideFooter(1, TOTAL, 'dark')}
</section>

<!-- ==================== SLIDE 2: THE PROBLEM ==================== -->
<section class="slide slide-light" id="slide-02">
  <div>
    <h2 class="slide-h2">Most pharmacokinetic tools force an awkward trade-off.</h2>
    <p class="slide-lead">
      Students, clinicians, and researchers usually end up picking between four imperfect setups for single-profile PK work.
    </p>

    <div class="problem-grid">
      <div class="tonal-card">
        <div>
          <span class="problem-examples">WinNonlin · Monolix</span>
          <h3 class="problem-title">Commercial desktop suites</h3>
          <p class="problem-body">Industry-standard estimation, locked behind institutional licenses and heavy desktop installs.</p>
        </div>
      </div>

      <div class="tonal-card">
        <div>
          <span class="problem-examples">R PKNCA · nlmixr2 · Julia</span>
          <h3 class="problem-title">Code-first scripting stacks</h3>
          <p class="problem-body">Reproducible and flexible, yet slow to spin up for a single plasma profile or classroom walkthrough.</p>
        </div>
      </div>

      <div class="tonal-card">
        <div>
          <span class="problem-examples">Excel macros · PKSolver</span>
          <h3 class="problem-title">Legacy spreadsheets</h3>
          <p class="problem-body">Fragile cell formulas that hide assumptions, break across OS updates, and resist quick auditing.</p>
        </div>
      </div>

      <div class="tonal-card">
        <div>
          <span class="problem-examples">Online bedside formulas</span>
          <h3 class="problem-title">Single-equation calculators</h3>
          <p class="problem-body">Handy for one quick number, with no curve plots, residual diagnostics, or parameter uncertainty.</p>
        </div>
      </div>
    </div>

    <div class="plum-banner">
      <div class="plum-banner-title">The goal behind PK Calculator</div>
      <div class="plum-banner-body">
        Put the full single-profile workflow in one fast browser tab: deterministic TypeScript math, live interactive plots, and equations you can check by hand.
      </div>
    </div>
  </div>
  ${slideFooter(2, TOTAL, 'light')}
</section>

<!-- ==================== SLIDE 3: 4-STAGE WORKBENCH ==================== -->
<section class="slide slide-light" id="slide-03">
  <div>
    <h2 class="slide-h2">From plasma samples to a verified regimen in four stages.</h2>
    <p class="slide-lead">
      Start with a concentration–time table, or jump straight into standalone dosing when clearance and volume are already known.
    </p>

    <div class="shot-frame">
      <img src="${imgLanding}" alt="PK Calculator landing page with interactive half-life preview"/>
    </div>

    <div class="steps-grid">
      <div class="step-card">
        <div class="step-head">
          <span class="step-num">01</span>
          <span class="step-title">Input &amp; Dose</span>
        </div>
        <p class="step-desc">Enter values manually, upload CSV, paste from spreadsheets, or load 5 built-in textbook presets.</p>
      </div>

      <div class="step-card">
        <div class="step-head">
          <span class="step-num">02</span>
          <span class="step-title">Plot &amp; Model ID</span>
        </div>
        <p class="step-desc">Inspect linear and semi-log curves, Feathering lines, % prediction error residuals, and AICc ranking.</p>
      </div>

      <div class="step-card">
        <div class="step-head">
          <span class="step-num">03</span>
          <span class="step-title">Parameters &amp; Proof</span>
        </div>
        <p class="step-desc">Review regulatory NCA metrics, parameter SE / %CV / 95% CI, and expandable KaTeX derivations.</p>
      </div>

      <div class="step-card">
        <div class="step-head">
          <span class="step-num">04</span>
          <span class="step-title">Clinical Dosing</span>
        </div>
        <p class="step-desc">Calculate Target Css, Peak/Trough windows, dose adjustments, or Michaelis–Menten regimens.</p>
      </div>
    </div>

    <div class="direct-note">
      <span>Already know CL, Vd, or Vmax &amp; Km?</span>
      <span class="mono" style="font-size: 17px;">Direct Clinical Dosing →</span>
    </div>
  </div>
  ${slideFooter(3, TOTAL, 'light')}
</section>

<!-- ==================== SLIDE 4: MODEL IDENTIFICATION ==================== -->
<section class="slide slide-light" id="slide-04">
  <div>
    <h2 class="slide-h2">Two-stage deterministic fitting with zero random guesses.</h2>
    <p class="slide-lead">
      The engine infers the route (IV bolus, IV infusion with Tinf, or oral), seeds parameters by Feathering, and refines with weighted Levenberg–Marquardt.
    </p>

    <div class="shot-frame shot-frame-tight">
      <img src="${imgFeathering}" alt="Semi-log 2-compartment IV bolus plot with Feathering overlay"/>
    </div>

    <div class="info-strip-3">
      <div class="info-tile">
        <div class="info-tile-title">5 compartmental models</div>
        <p class="info-tile-body">1- &amp; 2-Comp IV Bolus/Infusion and 1-Comp Oral, plus 1-Comp Michaelis–Menten.</p>
      </div>
      <div class="info-tile">
        <div class="info-tile-title">Weighted least-squares</div>
        <p class="info-tile-body">1/C² default weighting (1/C and uniform selectable) with % prediction error residuals.</p>
      </div>
      <div class="info-tile info-tile-teal">
        <div class="info-tile-title">Identifiability checks</div>
        <p class="info-tile-body">Candidates rank by AICc with runs tests, Jacobian checks, and %CV ≤ 100% guardrails.</p>
      </div>
    </div>
  </div>
  ${slideFooter(4, TOTAL, 'light')}
</section>

<!-- ==================== SLIDE 5: NONLINEAR & CURVATURE ==================== -->
<section class="slide slide-light" id="slide-05">
  <div>
    <h2 class="slide-h2">Flags capacity-limited kinetics from curve shape alone.</h2>
    <p class="slide-lead">
      Concave semi-log decay indicates 2-compartment distribution; convex "hockey-stick" curvature triggers Michaelis–Menten RK4 ODE fitting.
    </p>

    <div class="shot-frame shot-frame-tight">
      <img src="${imgMm}" alt="Convex Michaelis-Menten semi-log plot with RK4 ODE fit and BLQ marker"/>
    </div>

    <div class="info-strip-2">
      <div class="info-tile">
        <div class="info-tile-title">Regulatory BLQ handling</div>
        <p class="info-tile-body">Pre-Tmax BLQ values anchor AUC at zero; post-Tmax BLQ points are omitted and marked on the baseline.</p>
      </div>
      <div class="info-tile info-tile-teal">
        <div class="info-tile-title">Instant interactive overrides</div>
        <p class="info-tile-body">Click any observation to exclude an outlier or adjust the terminal-phase window; every fit and proof updates live.</p>
      </div>
    </div>
  </div>
  ${slideFooter(5, TOTAL, 'light')}
</section>

<!-- ==================== SLIDE 6: NCA & KATEX PROOFS ==================== -->
<section class="slide slide-light" id="slide-06">
  <div>
    <h2 class="slide-h2">Every parameter shows its math.</h2>
    <p class="slide-lead">
      Regulatory Linear-Up / Log-Down NCA pairs with KaTeX derivation traces showing each symbolic equation and your substituted numbers.
    </p>

    <div class="stack-shots">
      <div class="shot-frame shot-frame-tight">
        <img src="${imgNca}" alt="Non-Compartmental Analysis 12-metric summary grid"/>
      </div>
      <div class="shot-frame shot-frame-tight">
        <img src="${imgKatex}" alt="KaTeX Derivation Trace showing symbolic and substituted half-life formula"/>
      </div>
    </div>
  </div>
  ${slideFooter(6, TOTAL, 'light')}
</section>

<!-- ==================== SLIDE 7: CLINICAL DOSING ==================== -->
<section class="slide slide-light" id="slide-07">
  <div>
    <h2 class="slide-h2">Carry fitted parameters straight into clinical dosing.</h2>
    <p class="slide-lead">
      Calculate linear intermittent or continuous IV regimens, or Michaelis–Menten doses with salt factor S, bioavailability F, and Ludden estimation.
    </p>

    <div class="stack-shots">
      <div class="shot-frame shot-frame-tight">
        <img src="${imgDosingRec}" alt="Recommended maintenance dose, loading dose, and predicted peak/trough"/>
      </div>
      <div class="shot-frame shot-frame-tight">
        <img src="${imgDosingPlot}" alt="Live multi-dose regimen preview plot hitting target 12 mg/L"/>
      </div>
    </div>
  </div>
  ${slideFooter(7, TOTAL, 'light')}
</section>

<!-- ==================== SLIDE 8: VERIFIED, PRIVATE, OPEN SOURCE ==================== -->
<section class="slide slide-dark" id="slide-08">
  <div>
    <h2 class="slide-h2 slide-h2-dark">Private by architecture. Benchmarked on published studies.</h2>
    <p class="slide-lead slide-lead-dark">
      Built for pharmacology teaching, clinical decision-support practice, and transparent single-profile PK analysis.
    </p>

    <div class="dark-proof-stack">
      <div class="dark-card">
        <div class="dark-card-title"><span class="accent-dot"></span>Zero backend, zero data upload</div>
        <p class="dark-card-body">All calculations execute inside your browser. Patient and study concentrations never leave your device, and workspaces persist locally.</p>
      </div>

      <div class="dark-card">
        <div class="dark-card-title"><span class="accent-dot violet"></span>6 published-study verification benchmarks</div>
        <p class="dark-card-body">Verified against Indomethacin (Kwan 1976), Theophylline (Boeckmann 1994), Phenytoin (Martin &amp; Ludden 1977), and ACOP 2016 datasets (Schoemaker 2019).</p>
      </div>

      <div class="dark-card">
        <div class="dark-card-title"><span class="accent-dot rose"></span>Reproducible exports in one click</div>
        <p class="dark-card-body">Export vector SVG and high-DPI PNG plots (Light or Dark theme), structured parameter CSVs, print-ready PDF summaries, and JSON workspace snapshots.</p>
      </div>
    </div>

    <div class="cta-box-dark">
      <div class="cta-row">
        <span class="cta-label">Try the live app</span>
        <span class="cta-link">pk-calculator.by-dhruvik.in</span>
      </div>
      <div class="cta-row">
        <span class="cta-label">Source code (Apache-2.0)</span>
        <span class="cta-link">github.com/heyiamnotacoder/pk-calculator</span>
      </div>
    </div>

    <p class="disclaimer">
      Educational and clinical decision-support tool. Always verify dosing with clinical judgment, TDM, and institutional protocols.
    </p>
  </div>
  ${slideFooter(8, TOTAL, 'dark')}
</section>

</body>
</html>`;
}

async function main() {
  await fs.mkdir(SLIDES_DIR, { recursive: true });
  const html = await buildHtml();
  const htmlPath = path.join(OUT_DIR, 'carousel.html');
  await fs.writeFile(htmlPath, html, 'utf8');

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1080, height: 1350 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);

    // Export individual crisp 4:5 PNG slides
    for (let i = 1; i <= 8; i += 1) {
      const id = `slide-${String(i).padStart(2, '0')}`;
      const el = page.locator(`#${id}`);
      await el.screenshot({ path: path.join(SLIDES_DIR, `${id}.png`) });
      console.log(`Rendered ${id}.png`);
    }

    // Export ready-to-upload LinkedIn Carousel PDF (vector text + crisp 2x screenshots)
    const pdfPath = path.join(OUT_DIR, 'pk-calculator-linkedin-carousel.pdf');
    await page.pdf({
      path: pdfPath,
      width: '1080px',
      height: '1350px',
      printBackground: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
      preferCSSPageSize: true,
    });
    console.log(`Rendered ${pdfPath}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

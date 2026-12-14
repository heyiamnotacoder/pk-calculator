// Pieces of the carousel design system (design.md) shared by every deck script.
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve('.');
const FONT_SANS_DIR = path.join(ROOT, 'node_modules/@fontsource/plus-jakarta-sans/files');
const FONT_MONO_DIR = path.join(ROOT, 'node_modules/@fontsource/jetbrains-mono/files');

export async function fontFaceCss() {
  const sansWeights = [400, 500, 600, 700, 800];
  const monoWeights = [400, 500, 600, 700];
  let css = '';
  for (const w of sansWeights) {
    const file = path.join(FONT_SANS_DIR, `plus-jakarta-sans-latin-${w}-normal.woff2`);
    const buf = await fs.readFile(file);
    css += `@font-face { font-family: 'Plus Jakarta Sans'; font-weight: ${w}; font-style: normal; src: url(data:font/woff2;base64,${buf.toString('base64')}) format('woff2'); }\n`;
  }
  for (const w of monoWeights) {
    const file = path.join(FONT_MONO_DIR, `jetbrains-mono-latin-${w}-normal.woff2`);
    const buf = await fs.readFile(file);
    css += `@font-face { font-family: 'JetBrains Mono'; font-weight: ${w}; font-style: normal; src: url(data:font/woff2;base64,${buf.toString('base64')}) format('woff2'); }\n`;
  }
  return css;
}

export const BRAND_MARK_SVG = `
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M3 19C5.5 19 6.5 5 9 5C11.5 5 12.2 13.5 15.5 16.2C17.6 17.9 19.6 18.6 21.5 18.9"
    stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="9" cy="5" r="2.3" fill="currentColor"/>
</svg>`;

export function slideFooter(index, total, theme = 'light') {
  const num = String(index).padStart(2, '0');
  const tot = String(total).padStart(2, '0');
  const isDark = theme === 'dark';
  return `
    <footer class="slide-footer ${isDark ? 'footer-dark' : 'footer-light'}">
      <div class="footer-brand">
        <span class="footer-mark ${isDark ? 'mark-dark' : 'mark-light'}">${BRAND_MARK_SVG}</span>
        <span>PK Calculator</span>
      </div>
      <div class="footer-right">
        <span class="footer-url">pk-calculator.by-dhruvik.in</span>
        <span class="footer-counter">${num} / ${tot}</span>
      </div>
    </footer>
  `;
}

/** Page size, reset, the fixed 1080 × 1350 slide box and the two themes. */
export const BASE_CSS = `@page {
  size: 1080px 1350px;
  margin: 0;
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  background: #0d0b10;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

.slide {
  width: 1080px;
  height: 1350px;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 64px 68px 46px 68px;
  page-break-after: always;
  break-after: page;
}

.slide:last-child {
  page-break-after: auto;
  break-after: auto;
}

/* Themes matching src/ui/theme/tokens.css */
.slide-light {
  background: #FEF7FF;
  color: #1D1B20;
}

.slide-dark {
  background: #141218;
  color: #E6E0E9;
}

`;

/** Slide headline and lead paragraph, light and dark. */
export const HEADING_CSS = `.slide-h2 {
  font-size: 54px;
  line-height: 1.09;
  font-weight: 800;
  letter-spacing: -0.035em;
  color: #1D1B20;
  margin-bottom: 16px;
}

.slide-h2-dark {
  color: #F7F2FA;
}

.slide-lead {
  font-size: 24.5px;
  line-height: 1.44;
  font-weight: 400;
  color: #49454F;
  margin-bottom: 28px;
}

.slide-lead-dark {
  color: #CAC4D0;
}
`;

export const SHOT_FRAME_CSS = `/* Framed Real App Screenshots */
.shot-frame {
  background: #FFFFFF;
  border-radius: 24px;
  padding: 12px;
  border: 1px solid rgba(29, 27, 32, 0.09);
  box-shadow: 0 12px 32px -12px rgba(29, 27, 32, 0.14), 0 2px 6px rgba(103, 80, 164, 0.06);
  overflow: hidden;
}

.shot-frame img {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 15px;
}

.shot-frame-tight {
  padding: 8px;
}

`;

export const FOOTER_CSS = `/* Footer */
.slide-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 18px;
  margin-top: auto;
  border-top: 1px solid;
  font-size: 16.5px;
  font-weight: 600;
}

.footer-light {
  border-color: rgba(29, 27, 32, 0.09);
  color: #49454F;
}

.footer-dark {
  border-color: rgba(230, 224, 233, 0.1);
  color: #CAC4D0;
}

.footer-brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.footer-mark {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.footer-mark svg {
  width: 17px;
  height: 17px;
}

.mark-light {
  background: #6750A4;
  color: #FFFFFF;
}

.mark-dark {
  background: #4F378B;
  color: #EADDFF;
}

.footer-right {
  display: flex;
  align-items: center;
  gap: 20px;
}

.footer-url {
  font-family: 'JetBrains Mono', monospace;
  font-size: 15px;
  font-weight: 500;
  opacity: 0.78;
}

.footer-counter {
  font-family: 'JetBrains Mono', monospace;
  font-size: 15.5px;
  font-weight: 700;
  padding: 5px 12px;
  border-radius: 999px;
}

.footer-light .footer-counter {
  background: #EADDFF;
  color: #21005D;
}

.footer-dark .footer-counter {
  background: #2B2930;
  color: #D0BCFF;
}
`;

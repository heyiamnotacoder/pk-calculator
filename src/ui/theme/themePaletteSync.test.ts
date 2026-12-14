import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLOT_EXPORT_PALETTES, PLOT_PALETTE_TOKENS } from '../../export/plotExport';

/*
 * tokens.css is the single source of the theme palette. Two places must repeat
 * it because they cannot read CSS custom properties at the time they run:
 * the standalone SVG/PNG plot export fallback, and the print stylesheet that
 * forces the light palette onto paper. These tests fail when either drifts.
 */

type Block = Readonly<Record<string, string>>;

function readCss(file: string): string {
  return readFileSync(new URL(file, import.meta.url), 'utf8');
}

/** Custom properties declared in the first rule whose selector ends with `selector` (which ends in `{`). */
function blockAfter(css: string, selector: string): Block {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`Selector not found: ${selector}`);
  const open = start + selector.length - 1;
  const close = css.indexOf('}', open);
  const body = css.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, '');
  const vars: Record<string, string> = {};
  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const [, name, value] = match;
    if (name && value) vars[name] = value.replace(/\s+/g, ' ').trim();
  }
  return vars;
}

const tokensCss = readCss('./tokens.css');
const THEME_TOKENS: Readonly<Record<'light' | 'dark', Block>> = {
  light: blockAfter(tokensCss, ":root,\n[data-theme='light'] {"),
  dark: blockAfter(tokensCss, "[data-theme='dark'] {"),
};

const firstFamily = (stack: string | undefined) =>
  (stack ?? '').split(',')[0]?.replace(/['"]/g, '').trim();

describe('theme palette sync', () => {
  for (const theme of ['light', 'dark'] as const) {
    it(`keeps the ${theme} plot export palette equal to tokens.css`, () => {
      const palette = PLOT_EXPORT_PALETTES[theme];
      for (const [key, token] of Object.entries(PLOT_PALETTE_TOKENS)) {
        expect({ key, value: palette[key as keyof typeof PLOT_PALETTE_TOKENS] }).toEqual({
          key,
          value: THEME_TOKENS[theme][token],
        });
      }
    });
  }

  it('exports plots with the same font families as the app', () => {
    for (const theme of ['light', 'dark'] as const) {
      expect(firstFamily(PLOT_EXPORT_PALETTES[theme].fontSans)).toBe(
        firstFamily(THEME_TOKENS.light['--md-sys-typescale-font-sans']),
      );
      expect(firstFamily(PLOT_EXPORT_PALETTES[theme].fontMono)).toBe(
        firstFamily(THEME_TOKENS.light['--md-sys-typescale-font-mono']),
      );
    }
  });

  // Print keeps its own white paper surfaces and darker grids; the data colours must match light.
  it('prints plots with the light palette data colours', () => {
    const printVars = blockAfter(readCss('./print.css'), "[data-theme='light'] {");
    const colourVars = Object.entries(printVars).filter(
      ([name]) => name.startsWith('--pk-plot-') && !name.includes('grid'),
    );
    expect(colourVars.length).toBeGreaterThan(0);
    for (const [name, value] of colourVars) {
      expect({ name, value }).toEqual({ name, value: THEME_TOKENS.light[name] });
    }
  });
});

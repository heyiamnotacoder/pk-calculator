import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLOT_EXPORT_PALETTES, PLOT_PALETTE_TOKENS } from '../../export/plotExport';

/*
 * tokens.css is the single source of the theme palette. The standalone SVG/PNG
 * plot export must repeat it, because it cannot read CSS custom properties for a
 * theme that is not on screen; these tests fail when that copy drifts. Print
 * repeats nothing: the dark palette is scoped to screens, so paper inherits light.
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
  return resolveLocalVars(vars);
}

/** Replace `var(--x)` with the value of `--x` declared in the same block. */
function resolveLocalVars(vars: Record<string, string>): Block {
  const resolve = (value: string, depth = 0): string =>
    depth > 8
      ? value
      : value.replace(/var\((--[\w-]+)\)/g, (ref, name: string) =>
          vars[name] === undefined ? ref : resolve(vars[name], depth + 1),
        );
  return Object.fromEntries(Object.entries(vars).map(([name, value]) => [name, resolve(value)]));
}

const tokensCss = readCss('./tokens.css');
const THEME_TOKENS: Readonly<Record<'light' | 'dark', Block>> = {
  light: blockAfter(tokensCss, ":root,\n[data-theme='light'] {"),
  // The dark block must stay screen-only (and the pre-hydration default): this selector asserts it.
  dark: blockAfter(
    tokensCss,
    "@media screen {\n  :root:not([data-theme='light']),\n  [data-theme='dark'] {",
  ),
};

const fontStack = (stack: string | undefined) =>
  (stack ?? '')
    .split(',')
    .map((family) => family.replace(/['"]/g, '').trim())
    .join(', ');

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
      expect(fontStack(PLOT_EXPORT_PALETTES[theme].fontSans)).toBe(
        fontStack(THEME_TOKENS.light['--md-sys-typescale-font-sans']),
      );
      expect(fontStack(PLOT_EXPORT_PALETTES[theme].fontMono)).toBe(
        fontStack(THEME_TOKENS.light['--md-sys-typescale-font-mono']),
      );
    }
  });

  // Print only whitens surfaces and darkens grids; every data colour comes from the light palette.
  it('prints plots without overriding any data colour', () => {
    const printVars = blockAfter(readCss('./print.css'), "[data-theme='light'] {");
    expect(Object.keys(printVars).length).toBeGreaterThan(0);
    const dataColours = Object.keys(printVars).filter(
      (name) =>
        (name.startsWith('--pk-plot-') && !name.includes('grid')) ||
        name === '--md-sys-color-primary' ||
        name.startsWith('--pk-kinetic'),
    );
    expect(dataColours).toEqual([]);
  });
});

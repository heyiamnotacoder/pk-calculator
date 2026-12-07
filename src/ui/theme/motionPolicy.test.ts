import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Motion policy (ADR 0005): M3 Expressive motion, timed only by --md-sys-motion-* tokens,
 * declared only in theme/motion.css or a primitive's own stylesheet, and switched off for
 * people who ask for reduced motion.
 */

const UI_ROOT = join(__dirname, '..');
const MOTION_SHEET = join(UI_ROOT, 'theme', 'motion.css');

const stylesheets = readdirSync(UI_ROOT, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.css'))
  .map((file) => join(UI_ROOT, file));

/** The stylesheet without its prefers-reduced-motion blocks (they switch motion off on purpose). */
function withoutReducedMotionBlocks(css: string): string {
  const marker = '@media (prefers-reduced-motion';
  let result = css;
  for (let start = result.indexOf(marker); start !== -1; start = result.indexOf(marker)) {
    let depth = 0;
    let end = result.indexOf('{', start);
    for (; end < result.length; end += 1) {
      if (result[end] === '{') depth += 1;
      if (result[end] === '}' && --depth === 0) break;
    }
    result = result.slice(0, start) + result.slice(end + 1);
  }
  return result;
}

const MOTION_DECLARATION = /(?:^|[\s;{])((?:transition|animation)(?:-[a-z-]+)?)\s*:\s*([^;}]+)/g;

function motionDeclarations(path: string): { property: string; value: string }[] {
  const css = withoutReducedMotionBlocks(readFileSync(path, 'utf8'));
  return [...css.matchAll(MOTION_DECLARATION)].map(([, property = '', value = '']) => ({
    property,
    value: value.trim(),
  }));
}

describe('UI motion policy', () => {
  it('times every transition and animation with an M3 motion token', () => {
    const untimed = stylesheets.flatMap((path) =>
      motionDeclarations(path)
        .filter(({ property, value }) => {
          if (value === 'none' || /^(transition|animation)-(property|delay|fill-mode|name)$/.test(property)) {
            return false;
          }
          return !value.includes('var(--md-sys-motion-') || /(^|[\s,(])\d+(\.\d+)?m?s\b/.test(value);
        })
        .map(({ property, value }) => `${relative(UI_ROOT, path)}: ${property}: ${value}`),
    );
    expect(untimed).toEqual([]);
  });

  it('declares motion only in theme/motion.css or a primitive stylesheet', () => {
    const elsewhere = stylesheets
      .filter((path) => path !== MOTION_SHEET && !path.includes(join(UI_ROOT, 'components')))
      .filter((path) => {
        const css = readFileSync(path, 'utf8');
        return motionDeclarations(path).length > 0 || css.includes('@keyframes');
      })
      .map((path) => relative(UI_ROOT, path));
    expect(elsewhere).toEqual([]);
  });

  it('switches every animation and transition off when reduced motion is requested', () => {
    const css = readFileSync(MOTION_SHEET, 'utf8');
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toMatch(/animation-duration:\s*1ms\s*!important/);
    expect(block).toMatch(/transition-duration:\s*1ms\s*!important/);
  });
});

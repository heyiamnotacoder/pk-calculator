import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Motion policy (ADR 0005): M3 Expressive motion, timed only by motion tokens, declared only
 * in theme/motion.css or a primitive's own stylesheet, and switched off for people who ask
 * for reduced motion.
 */

const UI_ROOT = join(__dirname, '..');
const MOTION_SHEET = join(UI_ROOT, 'theme', 'motion.css');

function filesUnder(matches: (file: string) => boolean): string[] {
  return readdirSync(UI_ROOT, { recursive: true, encoding: 'utf8' })
    .filter(matches)
    .map((file) => join(UI_ROOT, file));
}

const stylesheets = filesUnder((file) => file.endsWith('.css'));
const components = filesUnder((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The stylesheet without its `prefers-reduced-motion: reduce` blocks (they switch motion off on purpose). */
function withoutReducedMotionBlocks(css: string): string {
  const marker = /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/;
  let result = css;
  for (let match = marker.exec(result); match; match = marker.exec(result)) {
    let depth = 0;
    let end = result.indexOf('{', match.index);
    for (; end < result.length; end += 1) {
      if (result[end] === '{') depth += 1;
      if (result[end] === '}' && --depth === 0) break;
    }
    result = result.slice(0, match.index) + result.slice(end + 1);
  }
  return result;
}

const MOTION_DECLARATION =
  /(?:^|[\s;{])(?:-[a-z]+-)?((?:transition|animation)(?:-[a-z-]+)?)\s*:\s*([^;}]+)/g;
const KEYFRAMES = /@(?:-[a-z]+-)?keyframes/;
const RAW_TIME = /(^|[\s,(])\d*\.?\d+m?s\b/;

function motionCss(path: string): string {
  return withoutReducedMotionBlocks(withoutComments(readFileSync(path, 'utf8')));
}

function motionDeclarations(path: string): { property: string; value: string }[] {
  return [...motionCss(path).matchAll(MOTION_DECLARATION)].map(([, property = '', value = '']) => ({
    property,
    value: value.trim(),
  }));
}

/** Why a motion declaration breaks the timing rule, or null when it is token-timed. */
function timingProblem({ property, value }: { property: string; value: string }): string | null {
  if (value === 'none' || /-(property|fill-mode|name|iteration-count|direction|play-state)$/.test(property)) {
    return null;
  }
  if (property.endsWith('-delay')) {
    return /^0m?s?$/.test(value) || value.includes('var(--pk-motion-stagger)') ? null : 'raw delay';
  }
  if (!value.includes('var(--md-sys-motion-')) return 'no motion token';
  return RAW_TIME.test(value) ? 'raw duration' : null;
}

describe('UI motion policy', () => {
  it('times every transition and animation with an M3 motion token, and every delay with the stagger token', () => {
    const untimed = stylesheets.flatMap((path) =>
      motionDeclarations(path).flatMap((declaration) => {
        const problem = timingProblem(declaration);
        return problem === null
          ? []
          : [`${relative(UI_ROOT, path)}: ${declaration.property}: ${declaration.value} (${problem})`];
      }),
    );
    expect(untimed).toEqual([]);
  });

  it('declares motion only in theme/motion.css or a primitive stylesheet', () => {
    const elsewhere = stylesheets
      .filter((path) => path !== MOTION_SHEET && !path.includes(join(UI_ROOT, 'components')))
      .filter((path) => motionDeclarations(path).length > 0 || KEYFRAMES.test(motionCss(path)))
      .map((path) => relative(UI_ROOT, path));
    expect(elsewhere).toEqual([]);
  });

  it('uses no inline motion, motion classes or animation APIs in components', () => {
    const motionApi = /\.transition\(|\.animate\(|requestAnimationFrame|behavior:\s*['"]smooth/;
    const inlineMotion = /\b(transition|animation)[A-Za-z]*\s*:\s*['"`]/;
    const motionClass = /className=.*(?<![\w-])(transition(-[a-z]+)?|animate-[a-z-]+)(?![\w-])/;
    const offenders = components.flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          motionApi.test(line) || inlineMotion.test(line) || motionClass.test(line)
            ? [`${relative(UI_ROOT, path)}:${index + 1}`]
            : [],
        ),
    );
    expect(offenders).toEqual([]);
  });

  it('switches every animation and transition off, and stops the press squish, when reduced motion is requested', () => {
    const css = readFileSync(MOTION_SHEET, 'utf8');
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toMatch(/animation-duration:\s*1ms\s*!important/);
    expect(block).toMatch(/transition-duration:\s*1ms\s*!important/);
    expect(block).toMatch(/:active\s*\{\s*scale:\s*none\s*!important/);
  });
});

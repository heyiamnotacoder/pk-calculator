import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The UI has no motion (design rules §5, ADR 0005). These checks fail on any that creeps back. */

const SRC_ROOT = join(__dirname, '..', '..');

function filesUnder(dir: string, matches: (file: string) => boolean): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter(matches)
    .map((file) => join(dir, file));
}

/** "file:line" for every line of every file that matches the pattern. */
function offendingLines(paths: readonly string[], pattern: RegExp, onlyLinesWith?: RegExp): string[] {
  return paths.flatMap((path) =>
    readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        (onlyLinesWith === undefined || onlyLinesWith.test(line)) && pattern.test(line)
          ? [`${path.slice(SRC_ROOT.length + 1)}:${index + 1}`]
          : [],
      ),
  );
}

const stylesheets = filesUnder(SRC_ROOT, (file) => file.endsWith('.css'));
const components = filesUnder(
  SRC_ROOT,
  (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
);

describe('UI motion policy', () => {
  it('declares no transitions, animations, keyframes or smooth scrolling in any stylesheet', () => {
    const motion =
      /(^|[\s;{])(-[a-z]+-)?(transition|animation)(-[a-z-]+)?\s*:|@(-[a-z]+-)?keyframes|scroll-behavior\s*:\s*smooth/;
    expect(offendingLines(stylesheets, motion)).toEqual([]);
  });

  it('never moves an element on hover', () => {
    const hoverRule = /([^{}]*:hover[^{}]*)\{([^}]*)\}/g;
    const offenders = stylesheets.flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(hoverRule)]
        .filter(([, , body]) => /(^|[\s;])(transform|translate|scale|rotate)\s*:/.test(body ?? ''))
        .map(([, selector]) => `${path.slice(SRC_ROOT.length + 1)}: ${(selector ?? '').trim()}`),
    );
    expect(offenders).toEqual([]);
  });

  it('uses no motion classes, D3 transitions or animation APIs in components', () => {
    const motionApi = /\.transition\(|\.animate\(|requestAnimationFrame|behavior:\s*['"]smooth/;
    const motionClass = /(?<![\w-])(transition(-[a-z]+)?|animate-[a-z-]+)(?![\w-])/;
    expect([
      ...offendingLines(components, motionApi),
      ...offendingLines(components, motionClass, /className=/),
    ]).toEqual([]);
  });
});

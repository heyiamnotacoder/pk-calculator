import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const UI_ROOT = join(__dirname, '..');
const MOTION_DECLARATION = /(^|[\s;{])(transition|animation)(-[a-z-]+)?\s*:|@keyframes/;

function stylesheetsUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.css'))
    .map((file) => join(dir, file));
}

describe('UI motion policy', () => {
  it('declares no transitions, animations or keyframes in any UI stylesheet', () => {
    const offenders = stylesheetsUnder(UI_ROOT).flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          MOTION_DECLARATION.test(line) ? [`${path.slice(UI_ROOT.length + 1)}:${index + 1}`] : [],
        ),
    );

    expect(offenders).toEqual([]);
  });
});

import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Structure rule (AGENTS.md "Code Structure Rules"): no folder under src/ holds more than
 * MAX_FILES_PER_FOLDER files (tests included, dotfiles ignored; subfolders are counted separately).
 * Split a folder by domain before it grows past the limit.
 */
const MAX_FILES_PER_FOLDER = 40;

/**
 * Folders that predate the rule. Each ceiling is that folder's file count when it was recorded:
 * the folder may shrink but never grow. Delete the entry once the folder is back under the limit.
 */
// Intentionally empty: every src/ folder is now within the limit. Never add a new entry for a
// folder that grows past the limit; split that folder instead.
const OVERSIZED_FOLDER_CEILINGS: Readonly<Record<string, number>> = {};

const SRC_ROOT = import.meta.dirname;
const REPO_ROOT = join(SRC_ROOT, '..');

function countFilesPerFolder(dir: string, counts = new Map<string, number>()): Map<string, number> {
  const entries = readdirSync(dir, { withFileTypes: true });
  const fileCount = entries.filter((entry) => entry.isFile() && !entry.name.startsWith('.')).length;
  counts.set(relative(REPO_ROOT, dir), fileCount);
  for (const entry of entries) {
    if (entry.isDirectory()) {
      countFilesPerFolder(join(dir, entry.name), counts);
    }
  }
  return counts;
}

describe('src/ folder size', () => {
  const counts = countFilesPerFolder(SRC_ROOT);

  it(`keeps every folder at or under ${MAX_FILES_PER_FOLDER} files, or under its recorded ceiling`, () => {
    const overLimit = [...counts]
      .filter(([folder, count]) => count > (OVERSIZED_FOLDER_CEILINGS[folder] ?? MAX_FILES_PER_FOLDER))
      .map(([folder, count]) => `${folder}: ${count} files`);
    expect(overLimit).toEqual([]);
  });

  it('drops a recorded ceiling once its folder is back under the limit', () => {
    const stale = Object.keys(OVERSIZED_FOLDER_CEILINGS).filter(
      (folder) => (counts.get(folder) ?? 0) <= MAX_FILES_PER_FOLDER,
    );
    expect(stale).toEqual([]);
  });
});

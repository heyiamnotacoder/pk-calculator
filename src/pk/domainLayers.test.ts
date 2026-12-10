import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * ADR-0009: the src/pk domain folders form a one-way dependency stack. Production code in a folder
 * may import from its own folder and from folders in lower layers only — never from a sibling in
 * the same layer or from a layer above, and never from the src/pk root (the `index.ts` barrel sits
 * on top of every layer). Tests are exempt (they may reach up to exercise a seam), and so are the
 * root's own files.
 *
 * A new domain folder must be placed in a layer here before its code can land.
 */
const PK_LAYERS: readonly (readonly string[])[] = [
  ['core'],
  ['profile'],
  ['io', 'nca'],
  ['fitting'],
  ['kinetics'],
  ['compartmental'],
  ['feathering'],
  ['iv', 'extravascular', 'michaelisMenten'],
  ['modelIdentification', 'clinicalDosing'],
];

/** Folders that may hold no production code (fixtures and smoke tests only). */
const UNLAYERED_FOLDERS: readonly string[] = ['publishedStudies'];

const PK_ROOT = import.meta.dirname;
const LAYERED_FOLDERS = PK_LAYERS.flat();
const LAYER_OF = new Map(PK_LAYERS.flatMap((folders, layer) => folders.map((f) => [f, layer] as const)));

function listProductionSources(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      listProductionSources(path, files);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

type PkLocation = { readonly kind: 'folder'; readonly folder: string } | { readonly kind: 'root' | 'outside' };

/** Where a path sits relative to src/pk: inside a domain folder, at the root, or outside it. */
function locate(path: string): PkLocation {
  const parts = relative(PK_ROOT, path).split(sep);
  if (parts[0] === '..') {
    return { kind: 'outside' };
  }
  return parts.length > 1 ? { kind: 'folder', folder: parts[0]! } : { kind: 'root' };
}

function findLayerViolations(): string[] {
  const violations: string[] = [];
  for (const file of listProductionSources(PK_ROOT)) {
    const from = locate(file);
    if (from.kind !== 'folder') {
      continue;
    }
    const fromLayer = LAYER_OF.get(from.folder);
    if (fromLayer === undefined) {
      violations.push(`${relative(PK_ROOT, file)}: production code in a folder with no layer`);
      continue;
    }
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true);
    for (const { fileName: specifier } of importedFiles) {
      if (!specifier.startsWith('.')) {
        continue;
      }
      const to = locate(resolve(dirname(file), specifier));
      if (to.kind === 'outside' || (to.kind === 'folder' && to.folder === from.folder)) {
        continue;
      }
      const toLayer = to.kind === 'folder' ? LAYER_OF.get(to.folder) : undefined;
      if (toLayer === undefined || toLayer >= fromLayer) {
        violations.push(`${relative(PK_ROOT, file)} -> ${specifier}`);
      }
    }
  }
  return violations;
}

describe('src/pk domain layering', () => {
  it('places every domain folder in exactly one layer', () => {
    const folders = readdirSync(PK_ROOT, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !UNLAYERED_FOLDERS.includes(entry.name))
      .map((entry) => entry.name)
      .sort();
    expect([...LAYERED_FOLDERS].sort()).toEqual(folders);
  });

  it('imports only from the same folder or a lower layer', () => {
    expect(findLayerViolations()).toEqual([]);
  });
});

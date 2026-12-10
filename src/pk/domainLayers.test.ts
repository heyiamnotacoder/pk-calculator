import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * ADR-0009: the src/pk domain folders form a one-way dependency stack. Production code in a folder
 * may import from its own folder and from folders in lower layers only — never from a sibling in
 * the same layer or from a layer above. Tests are exempt (they may reach up to exercise a seam),
 * and so is the src/pk root (the `index.ts` barrel sits on top of every layer).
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

/** Folders that hold no production code (fixtures and smoke tests only). */
const UNLAYERED_FOLDERS: readonly string[] = ['publishedStudies'];

const PK_ROOT = import.meta.dirname;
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

/** The src/pk domain folder a path belongs to, or null for the src/pk root and paths outside it. */
function domainFolderOf(path: string): string | null {
  const parts = relative(PK_ROOT, path).split(sep);
  return parts.length > 1 && parts[0] !== '..' ? parts[0]! : null;
}

function findLayerViolations(): string[] {
  const violations: string[] = [];
  for (const file of listProductionSources(PK_ROOT)) {
    const fromFolder = domainFolderOf(file);
    if (fromFolder === null) {
      continue;
    }
    const fromLayer = LAYER_OF.get(fromFolder)!;
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true);
    for (const { fileName: specifier } of importedFiles) {
      if (!specifier.startsWith('.')) {
        continue;
      }
      const toFolder = domainFolderOf(resolve(dirname(file), specifier));
      if (toFolder === null || toFolder === fromFolder) {
        continue;
      }
      const toLayer = LAYER_OF.get(toFolder);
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
    expect([...LAYER_OF.keys()].sort()).toEqual(folders);
  });

  it('imports only from the same folder or a lower layer', () => {
    expect(findLayerViolations()).toEqual([]);
  });
});

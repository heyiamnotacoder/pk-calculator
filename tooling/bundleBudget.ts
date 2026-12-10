/** The parts of a Rollup output chunk the bundle budget needs. */
export interface BudgetChunk {
  readonly fileName: string;
  readonly code: string;
  readonly isEntry: boolean;
  /** File names of chunks this chunk imports statically (loaded before it runs). */
  readonly imports: readonly string[];
}

export interface InitialLoadReport {
  readonly entryFileName: string;
  /** The entry chunk plus every chunk it pulls in through static imports, in visit order. */
  readonly fileNames: readonly string[];
  readonly gzipBytes: number;
}

/**
 * Measures the JavaScript a visitor downloads before the app can start: an entry chunk plus its
 * transitive static imports. Dynamically imported (lazy) chunks are excluded. Counting the whole
 * static graph keeps the budget honest when code is moved into separately named vendor chunks.
 */
export function measureInitialLoad(
  chunks: readonly BudgetChunk[],
  gzipSize: (code: string) => number,
): InitialLoadReport {
  const byFileName = new Map(chunks.map((c) => [c.fileName, c]));
  const entry = chunks.find((c) => c.isEntry);
  if (!entry) {
    throw new Error('Bundle budget: the build produced no entry chunk.');
  }
  const visited: string[] = [];
  const visit = (fileName: string): void => {
    const current = byFileName.get(fileName);
    if (!current || visited.includes(fileName)) {
      return;
    }
    visited.push(fileName);
    current.imports.forEach(visit);
  };
  visit(entry.fileName);
  return {
    entryFileName: entry.fileName,
    fileNames: visited,
    gzipBytes: visited.reduce((sum, name) => sum + gzipSize(byFileName.get(name)!.code), 0),
  };
}

export type BudgetVerdict = { readonly ok: true } | { readonly ok: false; readonly message: string };

const kib = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KiB`;

export function checkBundleBudget(report: InitialLoadReport, maxGzipBytes: number): BudgetVerdict {
  if (report.gzipBytes <= maxGzipBytes) {
    return { ok: true };
  }
  return {
    ok: false,
    message:
      `Initial JS load is ${kib(report.gzipBytes)} gzip, over the ${kib(maxGzipBytes)} budget ` +
      `(${report.fileNames.join(', ')}). ` +
      'Code-split the new code (React.lazy / dynamic import) or raise the budget in vite.config.ts.',
  };
}

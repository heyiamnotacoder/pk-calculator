import { gzipSync } from 'node:zlib';
import { type Plugin } from 'vite';
import { checkBundleBudget, measureInitialLoad, type BudgetChunk } from './bundleBudget';

export interface BundleBudgetOptions {
  /** Largest allowed gzip size of the entry chunk plus its static imports. */
  readonly maxInitialJsGzipBytes: number;
}

/** Fails `vite build` when the JavaScript needed to start the app grows past its gzip budget. */
export function bundleBudget({ maxInitialJsGzipBytes }: BundleBudgetOptions): Plugin {
  return {
    name: 'pk-bundle-budget',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks: BudgetChunk[] = Object.values(bundle).flatMap((output) =>
        output.type === 'chunk'
          ? [
              {
                fileName: output.fileName,
                code: output.code,
                isEntry: output.isEntry,
                imports: output.imports,
              },
            ]
          : [],
      );
      const report = measureInitialLoad(chunks, (code) => gzipSync(code).length);
      const verdict = checkBundleBudget(report, maxInitialJsGzipBytes);
      if (!verdict.ok) {
        this.error(verdict.message);
      }
      this.info(
        `Initial JS load ${(report.gzipBytes / 1024).toFixed(1)} KiB gzip ` +
          `(budget ${(maxInitialJsGzipBytes / 1024).toFixed(1)} KiB).`,
      );
    },
  };
}

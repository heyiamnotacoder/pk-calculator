import { describe, expect, it } from 'vitest';
import { checkBundleBudget, measureInitialLoad, type BudgetChunk } from './bundleBudget';

/** Fake sizer: one "gzip byte" per source character, so expected sizes are easy to read. */
const lengthSizer = (code: string): number => code.length;

function chunk(fileName: string, code: string, extra: Partial<BudgetChunk> = {}): BudgetChunk {
  return { fileName, code, isEntry: false, imports: [], ...extra };
}

describe('measureInitialLoad', () => {
  it('counts the entry chunk and its static imports, not dynamically imported chunks', () => {
    const chunks = [
      chunk('index.js', 'aaaa', { isEntry: true, imports: ['vendor.js'] }),
      chunk('vendor.js', 'bb'),
      chunk('lazyStage.js', 'cccccccc'),
    ];

    expect(measureInitialLoad(chunks, lengthSizer)).toEqual({
      entryFileName: 'index.js',
      fileNames: ['index.js', 'vendor.js'],
      gzipBytes: 6,
    });
  });

  it('counts a chunk shared by several static importers once', () => {
    const chunks = [
      chunk('index.js', 'a', { isEntry: true, imports: ['ui.js', 'pk.js'] }),
      chunk('ui.js', 'bb', { imports: ['react.js'] }),
      chunk('pk.js', 'ccc', { imports: ['react.js'] }),
      chunk('react.js', 'dddd'),
    ];

    expect(measureInitialLoad(chunks, lengthSizer).gzipBytes).toBe(10);
  });
});

describe('checkBundleBudget', () => {
  const report = { entryFileName: 'index.js', fileNames: ['index.js', 'vendor.js'], gzipBytes: 204_800 };

  it('passes when the initial load is within the budget', () => {
    expect(checkBundleBudget(report, 204_800)).toEqual({ ok: true });
  });

  it('fails with the measured size, budget and chunk names when the initial load is over budget', () => {
    expect(checkBundleBudget(report, 200_000)).toEqual({
      ok: false,
      message:
        'Initial JS load is 200.0 KiB gzip, over the 195.3 KiB budget (index.js, vendor.js). ' +
        'Code-split the new code (React.lazy / dynamic import) or raise the budget in vite.config.ts.',
    });
  });
});

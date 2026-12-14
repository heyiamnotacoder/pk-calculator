/**
 * Rollup `manualChunks` rules. Rarely-changing React goes into its own chunk so browsers keep it
 * cached across releases. It does not shrink the initial download; the bundle budget measures the
 * entry chunk together with its static imports.
 *
 * `src/pk` deliberately has no manual chunk: Rollup pulls everything a manual chunk's modules use
 * into that chunk and loads it eagerly, which would put the Structural Model fitters (only needed by
 * the worker and the lazy no-Worker fallback) and the Clinical Dosing calculators (only needed by
 * the lazy Clinical Dosing stage) back into the initial JS. Rollup's own splitting follows what
 * the code actually uses (ADR-0010, issue #73).
 */
export function manualChunks(id: string): string | undefined {
  if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
    return 'react-vendor';
  }
  return undefined;
}

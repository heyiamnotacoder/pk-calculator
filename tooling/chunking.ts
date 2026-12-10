/**
 * Rollup `manualChunks` rules. Splitting rarely-changing React and the main-thread PK domain code
 * into their own chunks keeps every chunk under Vite's size warning and lets browsers cache them
 * across UI-only releases. It does not shrink the initial download; the bundle budget measures
 * the entry chunk together with these static imports. Lazy stages and KaTeX stay separate.
 *
 * Rollup also pulls unassigned dependencies of a manual chunk into it, so PK code reached through
 * the `src/pk` barrel (including Clinical Dosing calculators) loads with `pk-engine`, not lazily.
 */
export function manualChunks(id: string): string | undefined {
  if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
    return 'react-vendor';
  }
  if (/[\\/]src[\\/]pk[\\/]/.test(id)) {
    return 'pk-engine';
  }
  return undefined;
}

/**
 * Loads the KaTeX renderer chunk. Shared by `KatexFormula` and the lazy stages that show
 * formulas, so a stage fetches KaTeX in parallel with its own chunk instead of after it.
 */
export const loadKatexMarkup = () => import('./KatexMarkup');

/** Starts fetching KaTeX; never rejects, since `KatexFormula` handles a failed load itself. */
export function preloadKatex(): Promise<unknown> {
  return loadKatexMarkup().catch(() => undefined);
}

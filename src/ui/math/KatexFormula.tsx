import { lazy, Suspense } from 'react';
import { LoadErrorBoundary } from '../LoadErrorBoundary';
import { loadKatexMarkup } from './katexLoader';
import { KatexSlot, type KatexFormulaProps } from './KatexSlot';

export type { KatexFormulaProps } from './KatexSlot';

const KatexMarkup = lazy(loadKatexMarkup);

/**
 * KaTeX math renderer. KaTeX (~260 kB) is fetched the first time any formula mounts; until then
 * an empty, busy slot keeps the layout. If KaTeX cannot be fetched, the LaTeX source is shown.
 */
export function KatexFormula(props: KatexFormulaProps) {
  return (
    <LoadErrorBoundary fallback={<KatexSlot {...props} content={{ kind: 'source' }} />}>
      <Suspense fallback={<KatexSlot {...props} content={{ kind: 'loading' }} />}>
        <KatexMarkup {...props} />
      </Suspense>
    </LoadErrorBoundary>
  );
}

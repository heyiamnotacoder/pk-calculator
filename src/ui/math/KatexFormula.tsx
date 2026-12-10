import { lazy, Suspense } from 'react';
import { katexClassName, type KatexFormulaProps } from './katexFormulaProps';

export type { KatexFormulaProps } from './katexFormulaProps';

const KatexMarkup = lazy(() => import('./KatexMarkup'));

/**
 * KaTeX math renderer. KaTeX (~260 kB) is fetched the first time any formula mounts; until then
 * an empty, busy placeholder with the same class keeps the layout slot.
 */
export function KatexFormula(props: KatexFormulaProps) {
  const { latex, displayMode = false, className, ariaLabel } = props;
  return (
    <Suspense
      fallback={
        <span
          className={katexClassName(displayMode, className)}
          data-latex={latex}
          aria-label={ariaLabel}
          aria-busy="true"
        />
      }
    >
      <KatexMarkup {...props} />
    </Suspense>
  );
}

// The one sanctioned KaTeX import: this module is itself loaded on demand (ADR-0010).
// eslint-disable-next-line no-restricted-imports
import katex from 'katex';
import { useMemo } from 'react';
import { KatexSlot, type KatexFormulaProps } from './KatexSlot';

/**
 * Renders deterministic engine LaTeX to HTML + accessible MathML. The only module that imports
 * KaTeX; loaded on demand by {@link KatexFormula} so KaTeX stays out of the initial load.
 */
export default function KatexMarkup(props: KatexFormulaProps) {
  const { latex, displayMode = false } = props;
  const html = useMemo(
    () =>
      katex.renderToString(latex, {
        displayMode,
        output: 'htmlAndMathml',
        throwOnError: false,
        strict: 'ignore',
      }),
    [latex, displayMode],
  );
  return <KatexSlot {...props} content={{ kind: 'rendered', html }} />;
}

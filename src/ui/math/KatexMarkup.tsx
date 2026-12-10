import katex from 'katex';
import { useMemo } from 'react';
import { katexClassName, type KatexFormulaProps } from './katexFormulaProps';

/**
 * Renders deterministic engine LaTeX to HTML + accessible MathML. Loaded on demand by
 * {@link KatexFormula} so KaTeX stays out of the entry chunk.
 */
export default function KatexMarkup({
  latex,
  displayMode = false,
  className,
  ariaLabel,
}: KatexFormulaProps) {
  const html = useMemo(() => {
    return katex.renderToString(latex, {
      displayMode,
      output: 'htmlAndMathml',
      throwOnError: false,
      strict: 'ignore',
    });
  }, [latex, displayMode]);

  return (
    <span
      className={katexClassName(displayMode, className)}
      data-latex={latex}
      aria-label={ariaLabel}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

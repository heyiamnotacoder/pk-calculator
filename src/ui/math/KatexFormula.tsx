import katex from 'katex';
import { useMemo } from 'react';

export interface KatexFormulaProps {
  readonly latex: string;
  readonly displayMode?: boolean;
  readonly className?: string;
  readonly ariaLabel?: string;
}

/**
 * Pure KaTeX math renderer producing HTML + accessible MathML from deterministic engine LaTeX.
 */
export function KatexFormula({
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

  const combinedClass = [
    displayMode ? 'pk-katex-display' : 'pk-katex-inline',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span
      className={combinedClass}
      data-latex={latex}
      aria-label={ariaLabel}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

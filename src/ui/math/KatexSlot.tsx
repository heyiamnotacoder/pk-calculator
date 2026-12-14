export interface KatexFormulaProps {
  readonly latex: string;
  readonly displayMode?: boolean;
  readonly className?: string;
  readonly ariaLabel?: string;
}

/** What fills a formula's slot: KaTeX output, nothing yet (loading), or the raw LaTeX source. */
export type KatexSlotContent =
  | { readonly kind: 'rendered'; readonly html: string }
  | { readonly kind: 'loading' }
  | { readonly kind: 'source' };

/** The element every formula renders into, whether KaTeX has loaded, is loading, or failed. */
export function KatexSlot({
  latex,
  displayMode = false,
  className,
  ariaLabel,
  content,
}: KatexFormulaProps & { readonly content: KatexSlotContent }) {
  const slotClassName = [displayMode ? 'pk-katex-display' : 'pk-katex-inline', className]
    .filter(Boolean)
    .join(' ');
  return (
    <span
      className={slotClassName}
      data-latex={latex}
      aria-label={ariaLabel}
      aria-busy={content.kind === 'loading' ? true : undefined}
      dangerouslySetInnerHTML={content.kind === 'rendered' ? { __html: content.html } : undefined}
    >
      {content.kind === 'source' ? <code>{latex}</code> : undefined}
    </span>
  );
}

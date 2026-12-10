export interface KatexFormulaProps {
  readonly latex: string;
  readonly displayMode?: boolean;
  readonly className?: string;
  readonly ariaLabel?: string;
}

export function katexClassName(displayMode: boolean, className: string | undefined): string {
  return [displayMode ? 'pk-katex-display' : 'pk-katex-inline', className]
    .filter(Boolean)
    .join(' ');
}

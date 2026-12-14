import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { KatexFormula } from './KatexFormula';

vi.mock('./KatexMarkup', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

describe('KatexFormula', () => {
  it('shows the LaTeX source when KaTeX cannot be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<KatexFormula latex="C(t) = C_0 e^{-kt}" displayMode />);

    expect(await screen.findByText('C(t) = C_0 e^{-kt}')).toBeInTheDocument();
    vi.mocked(console.error).mockRestore();
  });
});

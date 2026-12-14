import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoadErrorBoundary } from './LoadErrorBoundary';

function FailingChunk(): never {
  throw new Error('Failed to fetch dynamically imported module');
}

describe('LoadErrorBoundary', () => {
  it('shows its fallback when a child fails to load, and retries after resetKey changes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <LoadErrorBoundary resetKey="parameters-proof" fallback={<p>Could not load</p>}>
        <FailingChunk />
      </LoadErrorBoundary>,
    );
    expect(screen.getByText('Could not load')).toBeInTheDocument();

    rerender(
      <LoadErrorBoundary resetKey="input-dose" fallback={<p>Could not load</p>}>
        <p>Input &amp; Dose</p>
      </LoadErrorBoundary>,
    );
    expect(screen.getByText('Input & Dose')).toBeInTheDocument();
    expect(screen.queryByText('Could not load')).not.toBeInTheDocument();
    vi.mocked(console.error).mockRestore();
  });
});

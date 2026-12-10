import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { runModelingRequest } from '../../engine/inProcessPkEngine';
import { type ModelingOutcome, type ModelingRequest, type PkEngine } from '../../engine/pkEngine';
import { createMemoryStorageAdapter } from '../../storage/profileStorage';
import { selectPreset, waitForLazyContent } from '../../test/workbenchHelpers';
import { App } from '../App';

/** Engine whose requests stay pending until the test resolves them, like a busy Web Worker. */
function createControlledEngine() {
  let pending: { request: ModelingRequest; onResult: (outcome: ModelingOutcome) => void } | null =
    null;
  const engine: PkEngine = {
    identifyModels(request, onResult) {
      pending = { request, onResult };
      return () => {
        if (pending?.onResult === onResult) {
          pending = null;
        }
      };
    },
    dispose() {},
  };
  const resolveLatest = () => {
    const current = pending;
    if (!current) {
      throw new Error('No pending modeling request');
    }
    pending = null;
    act(() => current.onResult(runModelingRequest(current.request)));
  };
  return { engine, resolveLatest };
}

describe('Structural Model fitting off the main thread (Seam 2 — controlled PkEngine)', () => {
  it('shows a fitting state before the first result and keeps results visible while refitting', async () => {
    const user = userEvent.setup();
    const { engine, resolveLatest } = createControlledEngine();

    render(
      <App storage={createMemoryStorageAdapter()} engine={engine} initialView="workbench" />,
    );
    await selectPreset(user, /1-comp oral/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    expect(screen.getByRole('status', { name: /model fitting/i })).toHaveTextContent(
      /fitting structural models/i,
    );
    expect(screen.queryByRole('heading', { name: /locked/i })).not.toBeInTheDocument();

    resolveLatest();
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    expect(screen.queryByRole('status', { name: /model fitting/i })).not.toBeInTheDocument();

    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    await user.click(within(postPlotPanel).getByRole('button', { name: /flip-flop kinetics/i }));

    expect(screen.getByRole('status', { name: /model fitting/i })).toHaveTextContent(
      /updating model fit/i,
    );
    expect(modelTable).toBeInTheDocument();

    resolveLatest();
    expect(screen.queryByRole('status', { name: /model fitting/i })).not.toBeInTheDocument();
  });

  it('blocks parameter CSV and print exports until a pending refit finishes', async () => {
    const user = userEvent.setup();
    const { engine, resolveLatest } = createControlledEngine();

    render(
      <App storage={createMemoryStorageAdapter()} engine={engine} initialView="workbench" />,
    );
    await selectPreset(user, /1-comp oral/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    resolveLatest();
    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    await user.click(within(postPlotPanel).getByRole('button', { name: /flip-flop kinetics/i }));
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /parameters & proof/i }));
    await waitForLazyContent();

    const exportCsv = screen.getByRole('button', { name: /export parameters csv/i });
    const print = screen.getByRole('button', { name: /print \/ save as pdf/i });
    expect(exportCsv).toBeDisabled();
    expect(print).toBeDisabled();

    resolveLatest();
    expect(exportCsv).toBeEnabled();
    expect(print).toBeEnabled();
  });
});

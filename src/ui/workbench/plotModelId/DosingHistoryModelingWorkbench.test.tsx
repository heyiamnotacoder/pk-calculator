import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectPreset, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

function countPathPoints(path: Element): number {
  return (path.getAttribute('d') ?? '').match(/[ML]/g)?.length ?? 0;
}

describe('V2.8 Dosing History Linear Modeling (Seam 2 — Real PK Engine)', () => {
  it('loads the Multi-Dose Dosing History preset, draws the superposed curve with Dosing Event markers, stays reactive to outlier and Terminal Phase toggles, documents superposition, and links into Clinical Dosing', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /multi-dose history/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // Auto-identifies 1-Compartment Linear (Extravascular) over the loading + maintenance history
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    expect(within(modelTable).getByTestId('model-row-1comp-extravascular')).toHaveTextContent(
      /recommended/i,
    );
    expect(screen.getByTestId('feathering-summary-bar')).toHaveTextContent(
      /stage 1 first-interval feathering: absorption peeled/i,
    );

    // Four Dosing Event markers and one continuous superposed curve sampled at every interval
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    expect(within(linearPlot).getAllByTestId(/^dose-marker-/)).toHaveLength(4);
    const fittedCurve = within(linearPlot).getByTestId('fitted-curve-line');
    expect(countPathPoints(fittedCurve)).toBeGreaterThan(150);

    // First-interval peeling applies, so the Feathering overlay draws
    await user.click(screen.getByRole('button', { name: /feathering overlay/i }));
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(semiLogPlot).getByTestId('feathering-absorption-line')).toBeInTheDocument();

    // Outlier and Terminal Phase toggles stay reactive
    const controlTable = screen.getByRole('table', {
      name: /observation outlier and terminal phase controls/i,
    });
    await user.click(
      within(controlTable).getByRole('button', { name: /exclude observation 18 at t=48/i }),
    );
    expect(within(semiLogPlot).getByTestId('obs-point-excluded-obs-18')).toBeInTheDocument();
    const modelPanel = screen.getByTestId('model-identification-panel');
    await waitFor(() =>
      expect(modelPanel).toHaveTextContent(/across\s+17 positive observations/i),
    );
    await user.click(
      within(controlTable).getByRole('button', { name: /re-include observation 18 at t=48/i }),
    );
    await waitFor(() =>
      expect(modelPanel).toHaveTextContent(/across\s+18 positive observations/i),
    );
    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    const initialLambdaZ = within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent;
    await user.click(
      within(controlTable).getByRole('button', {
        name: /include observation 14 in terminal phase/i,
      }),
    );
    expect(within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent).not.toBe(initialLambdaZ);
    expect(within(semiLogPlot).getByTestId('obs-point-active-obs-14')).toHaveAttribute(
      'data-terminal',
      'true',
    );
    expect(
      within(screen.getByRole('table', { name: /model identification comparison/i })).getByTestId(
        'model-row-1comp-extravascular',
      ),
    ).toHaveTextContent(/active/i);

    // The Derivation Trace documents the superposition sum
    await user.click(screen.getByRole('button', { name: /continue to parameters & proof/i }));
    await waitForLazyContent();
    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(tracePanel).toHaveTextContent(/dosing history linear superposition/i);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);

    // Fitted parameters link into Clinical Dosing
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();
    const sourceCard = screen.getByTestId('clinical-dosing-linked-summary');
    expect(sourceCard).toHaveTextContent(/PRESET-DH/i);
    expect(sourceCard).toHaveTextContent(/1-comp extravascular/i);
  });
});

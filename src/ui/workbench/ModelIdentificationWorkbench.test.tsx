import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../storage/profileStorage';
import { App } from '../App';

describe('V1.4 Two-Stage Linear Compartmental Modeling, Feathering & Residuals (Seam 2 — Real PK Engine)', () => {
  it('identifies 2-Comp IV Bolus by AICc, renders fitted curve overlays, weighted residual subplots, and complete macro/micro/physiological parameters', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // Both Linear & Semi-Log plots render the fitted curve overlay and Terminal Phase window label
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(linearPlot).getByTestId('fitted-curve-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('fitted-curve-line')).toBeInTheDocument();
    expect(within(linearPlot).getByTestId('terminal-window-label')).toHaveTextContent(
      /\d+ pts, .+ h, auto/,
    );
    expect(within(semiLogPlot).getByTestId('terminal-window-label')).toHaveTextContent(
      /\d+ pts, .+ h, auto/,
    );

    // Model Identification table recommends 2-Compartment Linear (IV Bolus)
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const twoCompRow = within(modelTable).getByTestId('model-row-2comp-iv-bolus');
    expect(twoCompRow).toHaveTextContent(/recommended/i);
    expect(twoCompRow).toHaveTextContent(/active/i);

    // Residual Diagnostics displays % Prediction Error vs. Time and vs. Predicted Concentration
    const residualPanel = screen.getByTestId('residual-diagnostics-panel');
    const errorTimeFigure = within(residualPanel).getByRole('figure', {
      name: /% prediction error vs\. time/i,
    });
    const errorPredFigure = within(residualPanel).getByRole('figure', {
      name: /% prediction error vs\. predicted concentration/i,
    });
    expect(errorTimeFigure).toBeInTheDocument();
    expect(errorPredFigure).toBeInTheDocument();

    for (const [fig, mode] of [
      [errorTimeFigure, 'time'],
      [errorPredFigure, 'predicted'],
    ] as const) {
      expect(within(fig).getByText('+20%')).toBeInTheDocument();
      expect(within(fig).getByText('−20%')).toBeInTheDocument();
      const dots = within(fig).getAllByTestId(new RegExp(`^residual-point-${mode}-`));
      const labels = within(fig).getAllByTestId(new RegExp(`^residual-label-${mode}-`));
      expect(labels).toHaveLength(dots.length);
      expect(dots.length).toBeGreaterThan(0);
    }

    // Complete 2-comp parameters displayed with explicit units
    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    for (const key of [
      'A',
      'B',
      'alpha',
      'beta',
      'k10',
      'k12',
      'k21',
      'cl',
      'vc',
      'vd',
      'vss',
      'tHalfAlpha',
      'tHalfBeta',
    ]) {
      expect(within(paramsPanel).getByTestId(`comp-param-${key}`)).toBeInTheDocument();
    }
    expect(within(paramsPanel).getByTestId('comp-param-cl')).toHaveTextContent('L/h');
    expect(within(paramsPanel).getByTestId('comp-param-vc')).toHaveTextContent('L');
    expect(within(paramsPanel).getByTestId('comp-param-tHalfBeta')).toHaveTextContent('h');
  });

  it('switches Weighting Scheme (1/C^2 -> 1/C -> 1 Uniform), updates diagnostics live, and persists across reload', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    const { unmount } = render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const weightingGroup = screen.getByRole('group', { name: /weighting scheme/i });
    expect(within(weightingGroup).getByRole('button', { name: '1/C²' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const initialSse = within(modelTable).getByTestId('model-sse-1comp-iv-bolus').textContent;

    await user.click(within(weightingGroup).getByRole('button', { name: '1/C' }));
    expect(within(weightingGroup).getByRole('button', { name: '1/C' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const invCSse = within(modelTable).getByTestId('model-sse-1comp-iv-bolus').textContent;
    expect(invCSse).not.toBe(initialSse);

    await user.click(within(weightingGroup).getByRole('button', { name: /uniform/i }));
    expect(within(weightingGroup).getByRole('button', { name: /uniform/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(modelTable).getByTestId('model-sse-1comp-iv-bolus').textContent).not.toBe(
      invCSse,
    );

    // Reload and verify Weighting Scheme persisted
    unmount();
    render(<App storage={storage} initialView="workbench" />);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    expect(
      within(screen.getByRole('group', { name: /weighting scheme/i })).getByRole('button', {
        name: /uniform/i,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('toggles the Feathering overlay on the Semi-Log plot showing extrapolated terminal and peeled distribution lines', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(semiLogPlot).queryByTestId('feathering-terminal-line')).not.toBeInTheDocument();
    expect(
      within(semiLogPlot).queryByTestId('feathering-distribution-line'),
    ).not.toBeInTheDocument();

    const featherToggle = screen.getByRole('button', { name: /feathering overlay/i });
    expect(featherToggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(featherToggle);
    expect(featherToggle).toHaveAttribute('aria-pressed', 'true');
    expect(within(semiLogPlot).getByTestId('feathering-terminal-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('feathering-distribution-line')).toBeInTheDocument();

    // Linear plot should NOT render Semi-Log Feathering peeling lines
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    expect(within(linearPlot).queryByTestId('feathering-distribution-line')).not.toBeInTheDocument();

    await user.click(featherToggle);
    expect(within(semiLogPlot).queryByTestId('feathering-terminal-line')).not.toBeInTheDocument();
  });

  it('supports one-click manual Structural Model override and Reset to Auto', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const oneCompRow = within(modelTable).getByTestId('model-row-1comp-iv-bolus');
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    const initialPathD = within(semiLogPlot).getByTestId('fitted-curve-line').getAttribute('d');

    await user.click(within(oneCompRow).getByRole('button', { name: /select/i }));

    expect(oneCompRow).toHaveTextContent(/active/i);
    expect(within(semiLogPlot).getByTestId('fitted-curve-line').getAttribute('d')).not.toBe(
      initialPathD,
    );
    expect(screen.getByTestId('compartmental-parameters-panel')).toHaveTextContent(
      /1-compartment linear/i,
    );

    await user.click(screen.getByRole('button', { name: /reset model to auto/i }));
    expect(within(modelTable).getByTestId('model-row-2comp-iv-bolus')).toHaveTextContent(/active/i);
    expect(screen.getByTestId('compartmental-parameters-panel')).toHaveTextContent(
      /2-compartment linear/i,
    );
  });

  it('skips 2-Compartment model with clear explanation when fewer than 5 positive Observations exist', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await user.type(screen.getByLabelText(/^dose$/i), '500');
    await user.click(screen.getByRole('button', { name: /add observation/i }));
    const times = screen.getAllByLabelText(/observation time/i);
    const concs = screen.getAllByLabelText(/observation concentration/i);
    await user.type(times[0]!, '0.5');
    await user.type(concs[0]!, '18.555');
    await user.type(times[1]!, '2');
    await user.type(concs[1]!, '14.816');
    await user.type(times[2]!, '6');
    await user.type(concs[2]!, '8.1314');
    await user.type(times[3]!, '12');
    await user.type(concs[3]!, '3.306');

    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const twoCompRow = within(modelTable).getByTestId('model-row-2comp-iv-bolus');
    expect(twoCompRow).toHaveTextContent(/skipped/i);
    expect(twoCompRow).toHaveTextContent(/at least 5 positive observations/i);
    expect(within(twoCompRow).getByRole('button')).toBeDisabled();
  });
});

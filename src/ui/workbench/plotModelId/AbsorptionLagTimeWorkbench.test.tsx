import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectPreset, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

describe('V2.2 Absorption Lag Time (t_lag) Workbench (Seam 2 — Real PK Engine)', () => {
  it('loads the Delayed-Absorption Oral (+t_lag) preset, displays t_lag in Parameter Table & Derivation Trace, renders flat lag plateau on plot, and toggles Auto / Exclude / Include post-plot', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /delayed oral/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // Auto-inferred Extravascular route with onset delay detected and +t_lag winning
    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    expect(postPlotPanel).toHaveTextContent(/auto-inferred: extravascular/i);
    const tLagSection = within(postPlotPanel).getByTestId('post-plot-tlag-section');
    expect(within(tLagSection).getByTestId('lag-time-status-tag')).toHaveTextContent(
      /auto: onset delay detected/i,
    );

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const lagRow = within(modelTable).getByTestId('model-row-1comp-extravascular-tlag');
    expect(lagRow).toHaveTextContent(/recommended/i);
    expect(lagRow).toHaveTextContent(/active/i);

    // Parameter Table displays t_lag with SE, %CV, and 95% CI
    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    expect(within(paramsPanel).getByTestId('lag-time-model-pill')).toHaveTextContent('+t_lag');
    const tLagParamRow = within(paramsPanel).getByTestId('comp-param-tLag');
    expect(tLagParamRow).toHaveTextContent('t_lag');
    expect(tLagParamRow).toHaveTextContent(/1\.25/);
    expect(tLagParamRow).toHaveTextContent('h');
    expect(tLagParamRow).toHaveTextContent('%');
    expect(tLagParamRow).toHaveTextContent('[');

    // Schematic renders t_lag annotation on the absorption pathway
    const schematic = within(paramsPanel).getByTestId('model-schematic-diagram');
    expect(schematic).toHaveAttribute('data-model-id', '1comp-extravascular-tlag');
    expect(schematic).toHaveTextContent(/t_lag = 1\.25\s*h/i);

    // Linear Concentration-Time plot renders fitted curve including zero-concentration lag plateau
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    const autoCurvePath = within(linearPlot).getByTestId('fitted-curve-line').getAttribute('d') ?? '';
    expect(autoCurvePath.length).toBeGreaterThan(20);

    // Toggle Absorption Lag Time to Exclude -> +t_lag models removed, t_lag row hidden, plot curve & Derivation Trace update
    const tLagGroup = within(tLagSection).getByRole('group', { name: /absorption lag time/i });
    await user.click(within(tLagGroup).getByRole('button', { name: /^exclude$/i }));

    expect(within(tLagSection).getByTestId('lag-time-status-tag')).toHaveTextContent(
      /manual: excluded/i,
    );
    expect(
      within(modelTable).queryByTestId('model-row-1comp-extravascular-tlag'),
    ).not.toBeInTheDocument();
    expect(within(paramsPanel).queryByTestId('comp-param-tLag')).not.toBeInTheDocument();
    const excludedCurvePath =
      within(linearPlot).getByTestId('fitted-curve-line').getAttribute('d') ?? '';
    expect(excludedCurvePath).not.toBe(autoCurvePath);

    // Verify Derivation Trace reflects excluded state (no time-shifted Bateman equation)
    await user.click(screen.getByRole('button', { name: /continue to parameters & proof/i }));
    await waitForLazyContent();
    const excludedTracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(excludedTracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(excludedTracePanel).toHaveTextContent(/manual override \(exclude\)/i);
    expect(excludedTracePanel).not.toHaveTextContent(/time-shifted bateman equation/i);

    // Return to Plot & Model ID and toggle Include -> +t_lag models, plot curve, and Parameter Table restore
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /plot & model id/i }));
    const restoredTLagGroup = within(
      screen.getByTestId('post-plot-tlag-section'),
    ).getByRole('group', { name: /absorption lag time/i });
    await user.click(within(restoredTLagGroup).getByRole('button', { name: /^include$/i }));
    expect(screen.getByTestId('lag-time-status-tag')).toHaveTextContent(/manual: included/i);
    expect(
      within(screen.getByRole('table', { name: /model identification comparison/i })).getByTestId(
        'model-row-1comp-extravascular-tlag',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('compartmental-parameters-panel')).getByTestId('comp-param-tLag'),
    ).toBeInTheDocument();
    const includedCurvePath =
      within(screen.getByRole('figure', { name: /linear concentration–time plot/i }))
        .getByTestId('fitted-curve-line')
        .getAttribute('d') ?? '';
    expect(includedCurvePath).toBe(autoCurvePath);

    // Return to Auto and inspect KaTeX Derivation Trace on Parameters & Proof stage
    await user.click(within(restoredTLagGroup).getByRole('button', { name: /^auto$/i }));
    await user.click(screen.getByRole('button', { name: /continue to parameters & proof/i }));
    await waitForLazyContent();

    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(tracePanel.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(8);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);
    expect(tracePanel).toHaveTextContent(/absorption lag time.*onset-delay screening/i);
    expect(tracePanel).toHaveTextContent(/time-shifted bateman equation/i);
    expect(tracePanel).toHaveTextContent(/t_lag Precision \(SE \/ %CV \/ 95% CI\)/i);
    expect(tracePanel).toHaveTextContent(/1\.25\s*h/i);
  });

  it('suppresses +t_lag by default on clean immediate-release 1-Comp Oral and allows post-plot Include/Exclude override', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /1-comp oral/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    const tLagSection = within(postPlotPanel).getByTestId('post-plot-tlag-section');
    expect(within(tLagSection).getByTestId('lag-time-status-tag')).toHaveTextContent(
      /auto: suppressed/i,
    );

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    expect(
      within(modelTable).queryByTestId('model-row-1comp-extravascular-tlag'),
    ).not.toBeInTheDocument();

    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    expect(within(paramsPanel).queryByTestId('comp-param-tLag')).not.toBeInTheDocument();

    // Force Include -> +t_lag candidates appear in comparison table
    const tLagGroup = within(tLagSection).getByRole('group', { name: /absorption lag time/i });
    await user.click(within(tLagGroup).getByRole('button', { name: /^include$/i }));

    const lagRow = within(modelTable).getByTestId('model-row-1comp-extravascular-tlag');
    expect(lagRow).toBeInTheDocument();

    // Manually select +t_lag candidate -> t_lag row appears in Parameter Table
    await user.click(within(lagRow).getByRole('button', { name: /^select$/i }));
    expect(within(paramsPanel).getByTestId('comp-param-tLag')).toBeInTheDocument();

    // Toggle back to Exclude -> +t_lag row removed cleanly
    await user.click(within(tLagGroup).getByRole('button', { name: /^exclude$/i }));
    expect(
      within(modelTable).queryByTestId('model-row-1comp-extravascular-tlag'),
    ).not.toBeInTheDocument();
    expect(within(paramsPanel).queryByTestId('comp-param-tLag')).not.toBeInTheDocument();
  });
});

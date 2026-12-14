import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectPreset, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

describe('V2.7 Steady-State Interval Linear Modeling & Feathering (Seam 2 — Real PK Engine)', () => {
  it('loads Steady-State [0, τ] preset, toggles steady-state Feathering overlay, overrides F / +t_lag / Route + T_inf, inspects Derivation Trace, and links into Clinical Dosing', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /steady-state \[0, τ\]/i);
    expect(screen.getByRole('textbox', { name: /dosing interval/i })).toHaveValue('12');

    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // Auto-identifies 1-Compartment Linear (Extravascular) at steady state
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const ev1Row = within(modelTable).getByTestId('model-row-1comp-extravascular');
    expect(ev1Row).toHaveTextContent(/recommended/i);
    expect(ev1Row).toHaveTextContent(/active/i);

    // Stage 1 Steady-State Feathering summary and semi-log overlay lines
    expect(screen.getByTestId('feathering-summary-bar')).toHaveTextContent(
      /stage 1 steady-state feathering: absorption peeled/i,
    );
    await user.click(screen.getByRole('button', { name: /feathering overlay/i }));
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(semiLogPlot).getByTestId('feathering-terminal-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('feathering-absorption-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('fitted-curve-line')).toBeInTheDocument();

    // Override Bioavailability F = 0.8 -> Apparent CL/F converts to true CL
    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    expect(within(paramsPanel).getByTestId('comp-param-cl')).toHaveTextContent('CL/F');

    const postPlotControls = screen.getByTestId('post-plot-route-controls');
    const fInput = within(postPlotControls).getByLabelText(/bioavailability \(f\)/i);
    await user.type(fInput, '0.8');
    expect(within(paramsPanel).getByTestId('comp-param-cl')).not.toHaveTextContent('CL/F');
    expect(within(paramsPanel).getByTestId('comp-param-cl')).toHaveTextContent(/\bCL\b/);

    // Override Absorption Lag Time (+t_lag -> Include) reactively activates steady-state +t_lag candidates
    const lagGroup = within(postPlotControls).getByRole('group', {
      name: /absorption lag time \(t_lag\)/i,
    });
    await user.click(within(lagGroup).getByRole('button', { name: /^include$/i }));
    expect(
      within(screen.getByRole('table', { name: /model identification comparison/i })).getByTestId(
        'model-row-1comp-extravascular-tlag',
      ),
    ).toBeInTheDocument();
    await user.click(within(lagGroup).getByRole('button', { name: /^auto$/i }));

    // Override Route -> IV Infusion and set T_inf = 1.5 h reactively updates steady-state infusion fit
    const routeGroup = within(postPlotControls).getByRole('group', {
      name: /administration route/i,
    });
    await user.click(within(routeGroup).getByRole('button', { name: /iv infusion/i }));
    const tInfInput = within(postPlotControls).getByLabelText(/infusion duration/i);
    await user.type(tInfInput, '1.5');
    expect(
      within(screen.getByRole('table', { name: /model identification comparison/i })).getByTestId(
        'model-row-1comp-iv-infusion',
      ),
    ).toHaveTextContent(/active/i);

    // Return Route to Auto so steady-state Extravascular fit with F = 0.8 is active for Proof & Dosing
    await user.click(within(routeGroup).getByRole('button', { name: /^auto$/i }));
    expect(
      within(screen.getByRole('table', { name: /model identification comparison/i })).getByTestId(
        'model-row-1comp-extravascular',
      ),
    ).toHaveTextContent(/recommended/i);

    // Inspect KaTeX Derivation Trace on Parameters & Proof stage
    await user.click(screen.getByRole('button', { name: /continue to parameters & proof/i }));
    await waitForLazyContent();
    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(tracePanel.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(8);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);
    expect(tracePanel).toHaveTextContent(/steady-state intercept back-scaling/i);
    expect(tracePanel).toHaveTextContent(/1-compartment steady-state extravascular bateman equation/i);

    // Link fitted steady-state single-dose PK parameters cleanly into Clinical Dosing
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();
    const sourceCard = screen.getByTestId('clinical-dosing-linked-summary');
    expect(sourceCard).toHaveTextContent(/PRESET-SS/i);
    expect(sourceCard).toHaveTextContent(/1-comp extravascular/i);

    await user.type(screen.getByRole('textbox', { name: /target css,avg/i }), '8');
    const intervalInput = screen.getByLabelText(/dosing interval τ/i);
    await user.clear(intervalInput);
    await user.type(intervalInput, '12');
    expect(screen.getByTestId('target-css-output')).toHaveTextContent(/mg q12h/i);
  });
});

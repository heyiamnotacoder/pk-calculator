import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../storage/profileStorage';
import { selectPreset } from '../../test/workbenchHelpers';
import { App } from '../App';

describe('V1.5 Automatic Route & T_inf Inference + Post-Plot Controls (Seam 2 — Real PK Engine)', () => {
  it('auto-detects IV Infusion and T_inf, adjusts NCA Vss for T_inf/2, and updates fits and Vss live when editing T_inf', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    // Stage 1 never exposes upfront Route, T_inf, or F controls
    await selectPreset(user, /1-comp iv infusion/i);
    expect(screen.queryByLabelText(/infusion duration/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // Post-plot controls show auto-inferred IV Infusion and T_inf = 2
    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    expect(postPlotPanel).toHaveTextContent(/auto-inferred: iv infusion/i);
    expect(postPlotPanel).toHaveTextContent(/2\s*h/i);

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const oneCompInfRow = within(modelTable).getByTestId('model-row-1comp-iv-infusion');
    expect(oneCompInfRow).toHaveTextContent(/recommended/i);
    expect(oneCompInfRow).toHaveTextContent(/active/i);

    // NCA Vss & MRT are adjusted for inferred T_inf/2
    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    expect(within(ncaPanel).getByTestId('nca-metric-mrt')).toHaveTextContent(/tinf\/2 adj/i);
    const initialVssText = within(ncaPanel).getByTestId('nca-metric-vss').textContent;
    const initialSseText = within(modelTable).getByTestId('model-sse-1comp-iv-infusion').textContent;

    // Live-edit T_inf to 1.5 h -> updates infusion SSE and NCA Vss immediately
    const tInfInput = within(postPlotPanel).getByLabelText(/infusion duration/i);
    await user.clear(tInfInput);
    await user.type(tInfInput, '1.5');

    expect(within(modelTable).getByTestId('model-sse-1comp-iv-infusion').textContent).not.toBe(
      initialSseText,
    );
    expect(within(ncaPanel).getByTestId('nca-metric-vss').textContent).not.toBe(initialVssText);

    // Reset T_inf back to auto
    await user.click(within(postPlotPanel).getByRole('button', { name: /reset t_inf to auto/i }));
    expect(within(ncaPanel).getByTestId('nca-metric-vss').textContent).toBe(initialVssText);
  });

  it('auto-detects Extravascular route, renders Absorption Feathering on Semi-Log plot, and converts CL/F & Vd/F to true CL & Vd when post-plot F is entered', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /1-comp oral/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    expect(postPlotPanel).toHaveTextContent(/auto-inferred: extravascular/i);

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    expect(within(modelTable).getByTestId('model-row-1comp-extravascular')).toHaveTextContent(
      /recommended/i,
    );

    // Apparent Parameters (CL/F, Vd/F) reported by default — never silently assuming F = 1
    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    expect(within(paramsPanel).getByTestId('comp-param-cl')).toHaveTextContent('CL/F');
    expect(within(paramsPanel).getByTestId('comp-param-vd')).toHaveTextContent('Vd/F');
    expect(within(ncaPanel).getByTestId('nca-metric-cl')).toHaveTextContent('CL/F');
    const apparentClText = within(paramsPanel).getByTestId('comp-param-cl').textContent;

    // Toggle Feathering overlay -> Semi-Log plot renders absorption Feathering line
    await user.click(screen.getByRole('button', { name: /feathering overlay/i }));
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(semiLogPlot).getByTestId('feathering-terminal-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('feathering-absorption-line')).toBeInTheDocument();

    // Enter optional post-plot bioavailability F = 0.8 -> unlocks true CL and Vd reactively
    const fInput = within(postPlotPanel).getByLabelText(/bioavailability/i);
    await user.type(fInput, '0.8');

    expect(within(paramsPanel).getByTestId('comp-param-cl')).not.toHaveTextContent('CL/F');
    expect(within(paramsPanel).getByTestId('comp-param-vd')).not.toHaveTextContent('Vd/F');
    expect(within(paramsPanel).getByTestId('comp-param-cl').textContent).not.toBe(apparentClText);
    expect(within(ncaPanel).getByTestId('nca-metric-cl')).not.toHaveTextContent('CL/F');

    // Clear F -> reverts cleanly to Apparent Parameters
    await user.click(within(postPlotPanel).getByRole('button', { name: /clear f/i }));
    expect(within(paramsPanel).getByTestId('comp-param-cl')).toHaveTextContent('CL/F');
    expect(within(paramsPanel).getByTestId('comp-param-vd')).toHaveTextContent('Vd/F');
  });

  it('surfaces a clear flip-flop kinetics warning when ka < ke is active on an Extravascular profile', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /1-comp oral/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    const flipToggle = within(postPlotPanel).getByRole('button', { name: /flip-flop kinetics/i });
    expect(flipToggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(flipToggle);
    expect(flipToggle).toHaveAttribute('aria-pressed', 'true');
    expect(within(postPlotPanel).getByTestId('flip-flop-warning-banner')).toHaveTextContent(
      /flip-flop kinetics/i,
    );
    expect(screen.getByTestId('model-warnings')).toHaveTextContent(/flip-flop kinetics/i);
    expect(screen.getByTestId('feathering-summary-bar')).toHaveTextContent(/peeled elimination/i);
  });

  it('allows one-click post-plot override of Administration Route (IV Infusion, IV Bolus, Auto) with immediate recomputation', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /1-comp oral/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    const routeGroup = within(postPlotPanel).getByRole('group', { name: /administration route/i });
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });

    // Override to IV Infusion -> evaluates only IV Infusion candidates and shows T_inf control
    await user.click(within(routeGroup).getByRole('button', { name: /^iv infusion$/i }));
    expect(within(modelTable).getByTestId('model-row-1comp-iv-infusion')).toBeInTheDocument();
    expect(
      within(modelTable).queryByTestId('model-row-1comp-extravascular'),
    ).not.toBeInTheDocument();
    expect(within(postPlotPanel).getByLabelText(/infusion duration/i)).toBeInTheDocument();

    // Override to IV Bolus -> evaluates only IV Bolus candidates
    await user.click(within(routeGroup).getByRole('button', { name: /^iv bolus$/i }));
    expect(within(modelTable).getByTestId('model-row-1comp-iv-bolus')).toBeInTheDocument();
    expect(within(modelTable).queryByTestId('model-row-1comp-iv-infusion')).not.toBeInTheDocument();

    // Return to Auto -> re-runs competing detection and recommends Extravascular
    await user.click(within(routeGroup).getByRole('button', { name: /^auto$/i }));
    expect(within(modelTable).getByTestId('model-row-1comp-extravascular')).toHaveTextContent(
      /recommended/i,
    );
  });

  it('keeps the plot click mode with the stage header and the Linear / Semi-Log switch with the plots it changes', async () => {
    const user = userEvent.setup();
    render(<App storage={createMemoryStorageAdapter()} initialView="workbench" />);
    await selectPreset(user, /1-comp iv bolus/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const plots = screen.getByRole('region', { name: /concentration–time plots/i });
    const layout = within(plots).getByRole('group', { name: /plot scale layout/i });
    expect(within(plots).queryByRole('group', { name: /plot click mode/i })).not.toBeInTheDocument();

    await user.click(within(layout).getByRole('button', { name: /^semi-log$/i }));
    expect(within(plots).getAllByRole('figure')).toHaveLength(1);
    expect(within(plots).getByRole('figure', { name: /semi-log/i })).toBeInTheDocument();
  });

  it('loads 2-Comp and 3-Comp IV Infusion presets, auto-infers route and T_inf, and recommends each multicompartment infusion model', async () => {
    const user = userEvent.setup();
    render(<App storage={createMemoryStorageAdapter()} initialView="workbench" />);

    await selectPreset(user, /2-comp iv infusion/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    expect(screen.getByTestId('post-plot-route-controls')).toHaveTextContent(
      /auto-inferred: iv infusion/i,
    );
    expect(
      within(screen.getByRole('table', { name: /model identification comparison/i })).getByTestId(
        'model-row-2comp-iv-infusion',
      ),
    ).toHaveTextContent(/recommended/i);

    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /input & dose/i }));
    await selectPreset(user, /3-comp iv infusion/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    expect(screen.getByTestId('post-plot-route-controls')).toHaveTextContent(
      /auto-inferred: iv infusion/i,
    );
    expect(
      within(screen.getByRole('table', { name: /model identification comparison/i })).getByTestId(
        'model-row-3comp-iv-infusion',
      ),
    ).toHaveTextContent(/recommended/i);
  });
});

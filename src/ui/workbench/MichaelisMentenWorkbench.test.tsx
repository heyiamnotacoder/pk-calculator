import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../storage/profileStorage';
import { App } from '../App';

describe('V1.6 Non-Linear Elimination (Michaelis–Menten) Workbench (Seam 2 — Real PK Engine)', () => {
  it('identifies Non-Linear Elimination on the built-in MM preset, renders the prominent warning banner, curvature diagnostic, RK4 fitted curves, and Vmax/Km/Vd parameters', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /michaelis–menten/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // Prominent Non-Linear Elimination banner warns that linear CL & t1/2 are concentration-dependent
    const banner = screen.getByTestId('nonlinear-elimination-banner');
    expect(banner).toHaveTextContent(/non-linear elimination/i);
    expect(banner).toHaveTextContent(/concentration-dependent/i);
    expect(banner).toHaveTextContent(/vmax/i);
    expect(banner).toHaveTextContent(/mg\/h/i);
    expect(banner).toHaveTextContent(/km/i);
    expect(banner).toHaveTextContent(/mg\/L/i);

    // Semi-log curvature diagnostic explicitly classifies the profile as Convex (Non-Linear Elimination)
    const curvatureBar = screen.getByTestId('curvature-diagnostic-bar');
    expect(curvatureBar).toHaveTextContent(/convex/i);
    expect(curvatureBar).toHaveTextContent(/non-linear elimination/i);

    // Model Identification table ranks 1-Comp MM IV Bolus as Recommended & Active over linear models
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const mmRow = within(modelTable).getByTestId('model-row-1comp-mm-iv-bolus');
    expect(mmRow).toHaveTextContent(/recommended/i);
    expect(mmRow).toHaveTextContent(/active/i);
    expect(within(modelTable).getByTestId('model-row-1comp-iv-bolus')).toBeInTheDocument();
    expect(within(modelTable).getByTestId('model-row-2comp-iv-bolus')).toBeInTheDocument();

    // Linear & Semi-Log plots render the fitted RK4 curve
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(linearPlot).getByTestId('fitted-curve-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('fitted-curve-line')).toBeInTheDocument();

    // Parameters panel displays Vmax (mg/h), Km (mg/L), and Vd (L), omitting constant linear CL & t1/2
    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    expect(paramsPanel).toHaveTextContent(/capacity-limited/i);
    expect(within(paramsPanel).getByTestId('mm-params-note')).toHaveTextContent(
      /concentration-dependent/i,
    );
    expect(within(paramsPanel).getByTestId('comp-param-vmax')).toHaveTextContent(/80/);
    expect(within(paramsPanel).getByTestId('comp-param-vmax')).toHaveTextContent('mg/h');
    expect(within(paramsPanel).getByTestId('comp-param-km')).toHaveTextContent(/4/);
    expect(within(paramsPanel).getByTestId('comp-param-km')).toHaveTextContent('mg/L');
    expect(within(paramsPanel).getByTestId('comp-param-vd')).toHaveTextContent(/40/);
    expect(within(paramsPanel).getByTestId('comp-param-vd')).toHaveTextContent('L');
    expect(within(paramsPanel).queryByTestId('comp-param-cl')).not.toBeInTheDocument();
    expect(within(paramsPanel).queryByTestId('comp-param-tHalfBeta')).not.toBeInTheDocument();
  });

  it('distinguishes Concave 2-Compartment decay from Convex Non-Linear Elimination without showing the MM banner on linear presets', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const curvatureBar = screen.getByTestId('curvature-diagnostic-bar');
    expect(curvatureBar).toHaveTextContent(/concave/i);
    expect(curvatureBar).toHaveTextContent(/2-compartment/i);
    expect(screen.queryByTestId('nonlinear-elimination-banner')).not.toBeInTheDocument();

    // Manually inspecting MM on a linear profile must not fire the Non-Linear Elimination alert
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const mmRow = within(modelTable).getByTestId('model-row-1comp-mm-iv-bolus');
    await user.click(within(mmRow).getByRole('button', { name: /select/i }));
    expect(screen.queryByTestId('nonlinear-elimination-banner')).not.toBeInTheDocument();
  });

  it('shows Apparent Vmax/F & Vd/F bioavailability labels and hides linear Flip-Flop control when viewing Extravascular MM', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /1-comp oral/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    expect(within(postPlotPanel).getByRole('button', { name: /flip-flop kinetics/i })).toBeInTheDocument();

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const mmOralRow = within(modelTable).getByTestId('model-row-1comp-mm-extravascular');
    await user.click(within(mmOralRow).getByRole('button', { name: /select/i }));

    expect(postPlotPanel).toHaveTextContent(/vmax\/f, vd\/f/i);
    expect(
      within(postPlotPanel).queryByRole('button', { name: /flip-flop kinetics/i }),
    ).not.toBeInTheDocument();
  });

  it('updates Vmax (mass/time) and Km (concentration) explicit display units reactively when profile units change', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /michaelis–menten/i }));

    // Change Time unit to day -> Vmax unit becomes mg/day (value scaled by 1/24? No: timestamps are now interpreted in days!)
    // Actually: changing Time unit from h to day changes time labels; Vmax unit MUST display explicitly as mg/day,
    // and changing Concentration unit to µg/mL displays Km explicitly as µg/mL.
    await user.selectOptions(screen.getByLabelText(/^time unit/i), 'day');
    await user.selectOptions(screen.getByLabelText(/^concentration unit/i), 'µg/mL');
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    expect(within(paramsPanel).getByTestId('comp-param-vmax')).toHaveTextContent('mg/day');
    expect(within(paramsPanel).getByTestId('comp-param-km')).toHaveTextContent('µg/mL');
  });
});

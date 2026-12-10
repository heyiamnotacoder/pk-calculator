import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectPreset, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

describe('V1.7 Clinical Dosing (Linear Target-to-Dose) Workbench (Seam 2 — Real PK Engine)', () => {
  it('auto-populates linked parameters from a fitted 1-Comp IV Bolus profile and computes Target Css, Peak/Trough, Dose Adjustment, and Regimen Preview Plot', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    // Load 1-Comp IV Bolus preset (CL = 3.75 L/h, Vd = 25 L, ke = 0.15 h^-1, t1/2 = 4.62 h)
    await selectPreset(user, /1-comp iv bolus/i);

    // Navigate directly to Stage 4: Clinical Dosing
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();

    const linkedSummary = screen.getByTestId('clinical-dosing-linked-summary');
    expect(linkedSummary).toHaveTextContent(/3\.75\s*L\/h/i);
    expect(linkedSummary).toHaveTextContent(/25\s*L/i);
    expect(linkedSummary).toHaveTextContent(/0\.15\s*h⁻¹/i);

    // 1. Target Css,avg = 10 mg/L q8h -> MD = 300 mg q8h, LD = 300 / (1 - exp(-0.15 * 8)) = 429.3 mg
    await user.type(screen.getByRole('textbox', { name: /target css,avg/i }), '10');
    const intervalInput = screen.getByLabelText(/dosing interval τ/i);
    await user.clear(intervalInput);
    await user.type(intervalInput, '8');

    const cssOutput = screen.getByTestId('target-css-output');
    expect(cssOutput).toHaveTextContent(/300\s*mg q8h/i);
    expect(cssOutput).toHaveTextContent(/429\.\d+\s*mg/i);

    // Regimen Preview Plot renders with simulated curve & target line
    const previewPlot = screen.getByTestId('regimen-preview-plot');
    expect(within(previewPlot).getByTestId('regimen-preview-curve')).toBeInTheDocument();
    expect(within(previewPlot).getByTestId('regimen-target-line')).toBeInTheDocument();

    // Assumptions and educational disclaimer always visible
    expect(screen.getByTestId('clinical-dosing-assumptions')).toHaveTextContent(/linear/i);
    expect(screen.getByTestId('clinical-dosing-disclaimer')).toHaveTextContent(/educational/i);

    // 2. Switch to Peak & Trough Window (Peak 20, Trough 5 -> tau_max = ln(4)/0.15 = 9.24 h -> suggested q8h)
    await user.click(screen.getByRole('tab', { name: /peak & trough window/i }));
    await user.type(screen.getByLabelText(/target peak c_peak/i), '20');
    await user.type(screen.getByLabelText(/target trough c_trough/i), '5');

    const ptOutput = screen.getByTestId('peak-trough-output');
    expect(ptOutput).toHaveTextContent(/9\.24\d*\s*h/i);
    expect(ptOutput).toHaveTextContent(/q8h/i);
    expect(ptOutput).toHaveTextContent(/500\s*mg/i); // LD = 25 * 20 = 500 mg

    // Therapeutic window band overlays on the Regimen Preview Plot
    const windowPlot = screen.getByTestId('regimen-preview-plot');
    expect(within(windowPlot).getByTestId('regimen-window-band')).toBeInTheDocument();
    expect(within(windowPlot).getByTestId('regimen-peak-target-line')).toBeInTheDocument();
    expect(within(windowPlot).getByTestId('regimen-trough-target-line')).toBeInTheDocument();

    // 3. Switch to Dose Adjustment (300 mg q12h, C_obs = 10 -> C_target = 15 => 450 mg q12h, +150 mg q12h)
    await user.click(screen.getByRole('tab', { name: /dose adjustment/i }));
    await user.type(screen.getByLabelText(/current dose d₁/i), '300');
    await user.type(screen.getByLabelText(/observed steady-state c_obs/i), '10');
    await user.type(screen.getByLabelText(/target steady-state c_target/i), '15');

    const adjOutput = screen.getByTestId('dose-adjustment-output');
    expect(adjOutput).toHaveTextContent(/450\s*mg q12h/i);
    expect(within(adjOutput).getByTestId('dose-adjustment-signed-delta')).toHaveTextContent(
      /\+150 mg q12h/i,
    );
    expect(within(screen.getByTestId('regimen-preview-plot')).getByTestId('regimen-observed-line')).toBeInTheDocument();
  });

  it('works standalone without uploading a Concentration–Time Profile across all three linear modes and flags infeasible windows', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    // Jump straight to Clinical Dosing on a blank workbench (no Concentration–Time Profile uploaded)
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();

    const standaloneForm = screen.getByTestId('clinical-dosing-standalone-form');
    expect(standaloneForm).toBeInTheDocument();

    // Enter oral theophylline standalone: Extravascular, CL = 2.8 L/h, Vd = 35 L, F = 0.8
    await user.click(within(standaloneForm).getByRole('button', { name: /extravascular/i }));
    await user.type(within(standaloneForm).getByLabelText(/clearance cl/i), '2.8');
    await user.type(within(standaloneForm).getByLabelText(/volume of distribution vd/i), '35');
    const fInput = within(standaloneForm).getByLabelText(/bioavailability f/i);
    await user.clear(fInput);
    await user.type(fInput, '0.8');

    // Derived ke & t1/2 update live
    expect(screen.getByTestId('standalone-derived-pk')).toHaveTextContent(/0\.08\s*h⁻¹/i);

    // Target Css,avg = 12 mg/L q12h -> MD = 504 mg q12h, LD = 504 / (1 - exp(-0.96)) = 816.71 mg
    await user.type(screen.getByRole('textbox', { name: /target css,avg/i }), '12');
    const cssOutput = screen.getByTestId('target-css-output');
    expect(cssOutput).toHaveTextContent(/504\s*mg q12h/i);
    expect(cssOutput).toHaveTextContent(/816\.7\d*\s*mg/i);
    expect(screen.getByTestId('regimen-preview-plot')).toBeInTheDocument();

    // Switch parameterization to t1/2 & Vd (IV Bolus, t1/2 = 8 h, Vd = 35 L) and test infeasible Peak/Trough
    await user.click(within(standaloneForm).getByRole('button', { name: /iv bolus/i }));
    await user.click(within(standaloneForm).getByRole('button', { name: /t½ & vd/i }));
    await user.type(within(standaloneForm).getByLabelText(/half-life t½/i), '8');

    await user.click(screen.getByRole('tab', { name: /peak & trough window/i }));
    await user.type(screen.getByLabelText(/target peak c_peak/i), '20');
    await user.type(screen.getByLabelText(/target trough c_trough/i), '10');
    // Override interval to 12 h (> tau_max = 8 h) -> infeasible warning
    await user.type(screen.getByLabelText(/dosing interval τ/i), '12');

    expect(screen.getByTestId('dosing-warning-INFEASIBLE_WINDOW')).toHaveTextContent(
      /exceeds τ_max/i,
    );

    // Reset override -> auto-uses q8h -> MD = 350 mg q8h, LD = 700 mg
    await user.click(screen.getByRole('button', { name: /use suggested/i }));
    const ptOutput = screen.getByTestId('peak-trough-output');
    expect(ptOutput).toHaveTextContent(/350\s*mg q8h/i);
    expect(ptOutput).toHaveTextContent(/700\s*mg/i);

    // Verify disclaimer is present and blank profile was NOT written to storage
    expect(screen.getByTestId('clinical-dosing-disclaimer')).toBeInTheDocument();
    expect(storage.getItem('pk-calculator:v1:active-profile')).toBeNull();
  });

  it('links Apparent Parameters (CL/F, Vd/F) from an Extravascular fit and updates to true CL, Vd, F when bioavailability is entered post-plot', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /1-comp oral/i);
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();

    const linkedSummary = screen.getByTestId('clinical-dosing-linked-summary');
    expect(linkedSummary).toHaveTextContent(/apparent \(cl\/f, vd\/f\)/i);

    // Enter F = 0.8 in Plot & Model ID and return to Clinical Dosing
    await user.click(screen.getByRole('button', { name: /plot & model id/i }));
    const fField = screen.getByLabelText(/bioavailability/i);
    await user.type(fField, '0.8');

    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();
    const updatedSummary = screen.getByTestId('clinical-dosing-linked-summary');
    expect(updatedSummary).not.toHaveTextContent(/apparent \(cl\/f, vd\/f\)/i);
    expect(updatedSummary).toHaveTextContent(/0\.8/);
  });

  it('blocks linear linked dosing when the active profile exhibits Non-Linear Elimination (Michaelis–Menten) and offers one-click Standalone switch', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /michaelis–menten/i);
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();

    const guardrail = screen.getByTestId('clinical-dosing-nonlinear-guardrail');
    expect(guardrail).toHaveTextContent(/non-linear elimination/i);
    expect(guardrail).toHaveTextContent(/linear proportionality does not apply/i);

    await user.click(within(guardrail).getByRole('button', { name: /switch to standalone linear pk/i }));
    expect(screen.getByTestId('clinical-dosing-standalone-form')).toBeInTheDocument();
  });

  it('puts the dosing query first, then the PK source, whether the parameters are linked or typed in', async () => {
    const user = userEvent.setup();
    render(<App storage={createMemoryStorageAdapter()} initialView="workbench" />);
    await selectPreset(user, /1-comp iv bolus/i);
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();

    const comesFirst = (first: HTMLElement, second: HTMLElement) =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

    // Linear mode links CL and V from the fitted 1-comp model: the query is the main input
    expect(
      comesFirst(
        screen.getByRole('region', { name: /target-to-dose query inputs/i }),
        screen.getByRole('region', { name: /pharmacokinetic parameters source/i }),
      ),
    ).toBe(true);

    // A linear fit gives no Vmax/Km, so Michaelis–Menten falls back to typed-in pairs: the query still leads
    await user.click(screen.getByRole('tab', { name: /michaelis–menten/i }));
    expect(screen.getByTestId('mm-dosing-standalone-form')).toBeInTheDocument();
    expect(
      comesFirst(
        screen.getByRole('region', { name: /michaelis–menten target-to-dose query inputs/i }),
        screen.getByRole('region', { name: /michaelis–menten parameters source/i }),
      ),
    ).toBe(true);
  });

  it('centers the input panel and hides results until target values produce output, then splits sideways and returns to center on reset', async () => {
    const user = userEvent.setup();
    render(<App storage={createMemoryStorageAdapter()} initialView="workbench" />);

    await selectPreset(user, /2-comp iv bolus/i);
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();

    // Initially centered with no results panel mounted
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('data-layout', 'centered');
    expect(screen.queryByTestId('clinical-dosing-results')).not.toBeInTheDocument();

    // Entering Target Css,avg transitions to split layout and mounts the results panel
    await user.type(screen.getByRole('textbox', { name: /target css,avg/i }), '12');
    expect(panel).toHaveAttribute('data-layout', 'split');
    expect(screen.getByTestId('clinical-dosing-results')).toBeInTheDocument();
    expect(screen.getByTestId('target-css-output')).toBeInTheDocument();

    // Switching to an unpopulated mode starts centered again
    await user.click(screen.getByRole('tab', { name: /peak & trough window/i }));
    expect(screen.getByRole('tabpanel')).toHaveAttribute('data-layout', 'centered');
    expect(screen.queryByTestId('clinical-dosing-results')).not.toBeInTheDocument();

    // Return to Target Css,avg and reset dosing inputs -> unmounts results and re-centers
    await user.click(screen.getByRole('tab', { name: /target css,avg/i }));
    expect(screen.getByRole('tabpanel')).toHaveAttribute('data-layout', 'split');
    await user.click(screen.getByRole('button', { name: /reset dosing inputs/i }));
    expect(screen.getByRole('tabpanel')).toHaveAttribute('data-layout', 'centered');
    expect(screen.queryByTestId('clinical-dosing-results')).not.toBeInTheDocument();
  });
});

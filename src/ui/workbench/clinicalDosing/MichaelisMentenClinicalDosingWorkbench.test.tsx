import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectPreset, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

describe('V1.8 Clinical Dosing (Michaelis–Menten Target-to-Dose) Workbench (Seam 2 — Real PK Engine)', () => {
  it('links fitted (Vmax, Km, Vd) from a Non-Linear Elimination profile, raises saturation alerts, and renders RK4 accumulation against the target band', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    // Load 1-Comp Michaelis–Menten preset (Vmax = 80 mg/h = 1920 mg/day, Km = 4 mg/L, Vd = 40 L)
    await selectPreset(user, /michaelis–menten/i);

    // Navigate to Clinical Dosing and open Michaelis–Menten mode via the non-linear guardrail CTA
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();
    const guardrail = screen.getByTestId('clinical-dosing-nonlinear-guardrail');
    await user.click(within(guardrail).getByRole('button', { name: /open michaelis–menten dosing/i }));

    const linkedSummary = screen.getByTestId('mm-dosing-linked-summary');
    expect(linkedSummary).toHaveTextContent(/80\s*mg\/h/i);
    expect(linkedSummary).toHaveTextContent(/1920\s*mg\/day/i);
    expect(linkedSummary).toHaveTextContent(/4\s*mg\/L/i);
    expect(linkedSummary).toHaveTextContent(/40\s*L/i);

    // Centered and results hidden before entering Target Css
    expect(screen.getByRole('tabpanel')).toHaveAttribute('data-layout', 'centered');
    expect(screen.queryByTestId('mm-clinical-dosing-results')).not.toBeInTheDocument();

    // Enter Target Css = 12 mg/L (75% of Vmax -> 1440 mg/day, approaching saturation warning)
    const targetInput = screen.getByLabelText(/target steady-state css/i);
    await user.type(targetInput, '12');

    expect(screen.getByRole('tabpanel')).toHaveAttribute('data-layout', 'split');
    expect(screen.getByTestId('mm-clinical-dosing-results')).toBeInTheDocument();

    const output = screen.getByTestId('mm-target-dose-output');
    expect(output).toHaveTextContent(/1440\s*mg\/day/i);
    expect(screen.getByTestId('mm-t90-value')).toBeInTheDocument();
    expect(screen.getByTestId('mm-dosing-warning-APPROACHING_SATURATION')).toHaveTextContent(
      /approaching elimination saturation/i,
    );
    expect(screen.getByTestId('mm-sensitivity-card')).toHaveTextContent(/10% dose increase/i);

    // RK4 Regimen Preview Plot renders simulated curve, target line, and target band
    const previewPlot = screen.getByTestId('regimen-preview-plot');
    expect(previewPlot).toHaveTextContent(/rk4 michaelis–menten/i);
    expect(within(previewPlot).getByTestId('regimen-preview-curve')).toBeInTheDocument();
    expect(within(previewPlot).getByTestId('regimen-target-line')).toBeInTheDocument();
    expect(within(previewPlot).getByTestId('regimen-target-band')).toBeInTheDocument();

    // Raise target to 40 mg/L (90.9% of Vmax) -> critical saturation / toxicity alert
    await user.clear(targetInput);
    await user.type(targetInput, '40');
    expect(screen.getByTestId('mm-dosing-warning-EXTREME_SATURATION')).toHaveTextContent(
      /critical saturation|toxicity/i,
    );
  });

  it('runs standalone 2-point Phenytoin workflow with validation, sodium salt factor S = 0.92, signed delta, sensitivity ratio, t90%, and RK4 plot', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    // Jump straight to Clinical Dosing on blank workbench -> Michaelis–Menten tab
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();
    await user.click(screen.getByRole('tab', { name: /michaelis–menten/i }));

    const form = screen.getByTestId('mm-dosing-standalone-form');
    expect(within(form).getByTestId('mm-two-point-inputs')).toBeInTheDocument();

    const d1Input = within(form).getByLabelText(/regimen 1 daily dose d₁/i);
    const c1Input = within(form).getByLabelText(/steady-state css₁/i);
    const d2Input = within(form).getByLabelText(/regimen 2 daily dose d₂/i);
    const c2Input = within(form).getByLabelText(/steady-state css₂/i);

    // 1. Validate non-monotonic pairs (higher dose -> lower Css)
    await user.type(d1Input, '300');
    await user.type(c1Input, '15');
    await user.type(d2Input, '400');
    await user.type(c2Input, '12');
    expect(screen.getByTestId('mm-param-validation-errors')).toHaveTextContent(/non-monotonic/i);

    // 2. Validate sub-proportional pairs (impossible negative Km / Vmax)
    await user.clear(c1Input);
    await user.type(c1Input, '10');
    await user.clear(d2Input);
    await user.type(d2Input, '600');
    await user.clear(c2Input);
    await user.type(c2Input, '15');
    expect(screen.getByTestId('mm-param-validation-errors')).toHaveTextContent(/negative km/i);

    // 3. Enter valid Sodium Phenytoin (S = 0.92) 2-point pairs: (300 -> 8) and (400 -> 20)
    await user.clear(c1Input);
    await user.type(c1Input, '8');
    await user.clear(d2Input);
    await user.type(d2Input, '400');
    await user.clear(c2Input);
    await user.type(c2Input, '20');

    // Click S = 0.92 (Na Phenytoin) and 45 L (Adult Phenytoin) quick chips
    await user.click(within(form).getByRole('button', { name: /s = 0\.92/i }));
    await user.click(within(form).getByRole('button', { name: /45 l/i }));

    // Derived Vmax ≈ 473.14 mg/day and Km ≈ 5.7143 mg/L
    const derivedStrip = screen.getByTestId('mm-derived-params');
    expect(derivedStrip).toHaveTextContent(/473\.14\s*mg\/day/i);
    expect(derivedStrip).toHaveTextContent(/5\.7143\s*mg\/L/i);

    // Target Css = 15 mg/L -> exact daily dose ≈ 372.41 mg/day, signed delta ≈ -27.586 mg/day
    await user.type(screen.getByLabelText(/target steady-state css/i), '15');

    const output = screen.getByTestId('mm-target-dose-output');
    expect(output).toHaveTextContent(/372\.41\s*mg\/day/i);
    expect(within(output).getByTestId('mm-signed-delta')).toHaveTextContent(/-27\.586 mg\/day/i);
    expect(screen.getByTestId('mm-sensitivity-card')).toHaveTextContent(/dose increase/i);
    expect(screen.getByTestId('mm-sensitivity-card')).toHaveTextContent(/regimen change/i);
    expect(screen.getByTestId('mm-t90-value')).toBeInTheDocument();

    // RK4 plot displays simulated curve, target band, and Pair 2 observed line
    const previewPlot = screen.getByTestId('regimen-preview-plot');
    expect(within(previewPlot).getByTestId('regimen-preview-curve')).toBeInTheDocument();
    expect(within(previewPlot).getByTestId('regimen-target-band')).toBeInTheDocument();
    expect(within(previewPlot).getByTestId('regimen-observed-line')).toBeInTheDocument();

    // Disclaimer is always visible and blank profile was NOT written to storage
    expect(screen.getByTestId('clinical-dosing-disclaimer')).toBeInTheDocument();
    expect(storage.getItem('pk-calculator:v1:active-profile')).toBeNull();
  });

  it('supports standalone manual (Vmax, Km, Vd) entry with salt factor scaling and RK4 preview', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();
    await user.click(screen.getByRole('tab', { name: /michaelis–menten/i }));

    const form = screen.getByTestId('mm-dosing-standalone-form');
    await user.click(within(form).getByRole('button', { name: /manual \(vmax, km, vd\)/i }));

    await user.type(within(form).getByLabelText(/maximum rate vmax/i), '500');
    await user.type(within(form).getByLabelText(/michaelis constant km/i), '4');
    await user.type(within(form).getByLabelText(/volume of distribution vd/i), '45.5');
    await user.click(within(form).getByRole('button', { name: /s = 0\.92/i }));

    // Target Css = 15 mg/L -> active R = 394.74 mg/day, prescribed = 429.06 mg/day (78.9% of Vmax)
    await user.type(screen.getByLabelText(/target steady-state css/i), '15');

    const output = screen.getByTestId('mm-target-dose-output');
    expect(output).toHaveTextContent(/429\.06\s*mg\/day/i);
    expect(screen.getByTestId('mm-dosing-warning-APPROACHING_SATURATION')).toBeInTheDocument();
    expect(screen.getByTestId('regimen-preview-plot')).toBeInTheDocument();
  });
});

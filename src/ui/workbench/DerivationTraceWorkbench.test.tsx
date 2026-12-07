import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../storage/profileStorage';
import { App } from '../App';

describe('V1.9 KaTeX Derivation Trace ("Show Your Work") Workbench (Seam 2 — Real PK Engine & KaTeX)', () => {
  it('renders KaTeX equations inside expandable M3 sections in Parameters & Proof and updates live on Trapezoidal Rule, Weighting, F, and Observation changes', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} />);

    // Load 2-Comp IV Bolus preset
    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));

    // Navigate to Stage 3: Parameters & Proof
    await user.click(screen.getByRole('button', { name: /parameters & proof/i }));

    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    expect(tracePanel).toBeInTheDocument();

    // Expand all sections and confirm real KaTeX markup renders for NCA, Feathering, Model ID & Compartmental Proof
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    expect(tracePanel.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(10);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);

    // Capture initial AUC0->t value in the Derivation Trace under Linear-Up / Log-Down
    const trapStep = within(tracePanel).getByTestId('derivation-step-nca-trapezoidal-sum');
    const logDownResult = within(trapStep).getByTestId('derivation-step-result').textContent;

    // Switch Trapezoidal Rule to pure Linear Trapezoidal and verify live update in the Derivation Trace
    const trapRuleGroup = screen.getByRole('group', { name: /trapezoidal rule/i });
    await user.click(within(trapRuleGroup).getByRole('button', { name: /linear trapezoidal/i }));
    const linearResult = within(
      within(tracePanel).getByTestId('derivation-step-nca-trapezoidal-sum'),
    ).getByTestId('derivation-step-result').textContent;
    expect(linearResult).not.toBe(logDownResult);

    // Collapse all sections and verify expanded panels close
    await user.click(within(tracePanel).getByRole('button', { name: /collapse all/i }));
    expect(tracePanel.querySelectorAll('.katex').length).toBe(0);

    // Re-expand a single section (Model Identification) individually
    await user.click(
      within(tracePanel).getByRole('button', { name: /model identification/i }),
    );
    expect(
      within(tracePanel).getByTestId('derivation-step-model-id-information-criteria'),
    ).toBeInTheDocument();
  });

  it('reactively reflects bioavailability F on Extravascular profiles in the Parameters & Proof Derivation Trace', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} />);

    // Load 1-Comp Oral preset
    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /1-comp oral/i }));

    // Enter F = 0.75 in Plot & Model ID
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /plot & model id/i }));
    const fInput = screen.getByLabelText(/bioavailability \(f\)/i);
    await user.clear(fInput);
    await user.type(fInput, '0.75');

    // Also switch Weighting Scheme to 1 (Uniform)
    const weightingGroup = screen.getByRole('group', { name: /weighting scheme/i });
    await user.click(within(weightingGroup).getByRole('button', { name: /uniform/i }));

    // Go to Parameters & Proof and expand all
    await user.click(within(nav).getByRole('button', { name: /parameters & proof/i }));
    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));

    const ncaClStep = within(tracePanel).getByTestId('derivation-step-nca-clearance');
    expect(ncaClStep).toHaveTextContent(/0\.75/);
    const compPhysStep = within(tracePanel).getByTestId('derivation-step-comp-physiological-params');
    expect(compPhysStep).toHaveTextContent(/0\.75/);
    const icStep = within(tracePanel).getByTestId('derivation-step-model-id-information-criteria');
    expect(icStep).toHaveTextContent(/Uniform/i);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);
  });

  it('renders live KaTeX Derivation Traces in Clinical Dosing for Linear Target-to-Dose and Michaelis–Menten 2-Point modes', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} />);

    // Load 1-Comp IV Bolus preset and go to Clinical Dosing
    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /1-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));

    // Target Css,avg = 10 mg/L q8h -> MD = 300 mg
    await user.type(screen.getByRole('textbox', { name: /target css,avg/i }), '10');
    const intervalInput = screen.getByLabelText(/dosing interval τ/i);
    await user.clear(intervalInput);
    await user.type(intervalInput, '8');

    const linearTrace = screen.getByTestId('clinical-dosing-derivation-trace');
    expect(linearTrace).toBeInTheDocument();
    expect(linearTrace.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(4);
    expect(linearTrace.querySelectorAll('.katex-error').length).toBe(0);
    expect(
      within(linearTrace).getByTestId('derivation-step-dosing-css-maintenance'),
    ).toHaveTextContent(/300/);

    // Update target Css to 20 mg/L and confirm Derivation Trace updates reactively to 600 mg
    const targetInput = screen.getByRole('textbox', { name: /target css,avg/i });
    await user.clear(targetInput);
    await user.type(targetInput, '20');
    const updatedLinearTrace = screen.getByTestId('clinical-dosing-derivation-trace');
    expect(
      within(updatedLinearTrace).getByTestId('derivation-step-dosing-css-maintenance'),
    ).toHaveTextContent(/600/);

    // Switch to Michaelis–Menten (Non-Linear) tab and enter 2-Point Phenytoin pairs
    await user.click(screen.getByRole('tab', { name: /michaelis–menten/i }));
    const mmForm = screen.getByTestId('mm-dosing-standalone-form');
    await user.type(within(mmForm).getByLabelText(/regimen 1 daily dose d₁/i), '300');
    await user.type(within(mmForm).getByLabelText(/steady-state css₁/i), '10');
    await user.type(within(mmForm).getByLabelText(/regimen 2 daily dose d₂/i), '400');
    await user.type(within(mmForm).getByLabelText(/steady-state css₂/i), '20');
    await user.type(screen.getByLabelText(/target steady-state css/i), '15');

    const mmTrace = screen.getByTestId('mm-dosing-derivation-trace');
    expect(mmTrace).toBeInTheDocument();
    expect(mmTrace.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(6);
    expect(mmTrace.querySelectorAll('.katex-error').length).toBe(0);
    expect(
      within(mmTrace).getByTestId('derivation-step-mm-two-point-estimation'),
    ).toBeInTheDocument();
    expect(within(mmTrace).getByTestId('derivation-step-mm-sensitivity')).toBeInTheDocument();
  });
});

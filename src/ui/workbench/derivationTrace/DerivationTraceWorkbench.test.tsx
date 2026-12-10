import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectObservationInputMode, selectPreset, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

describe('V1.9 KaTeX Derivation Trace ("Show Your Work") Workbench (Seam 2 — Real PK Engine & KaTeX)', () => {
  it('renders KaTeX equations inside expandable M3 sections in Parameters & Proof and updates live on Trapezoidal Rule, Observation exclusion, and Terminal Phase override', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} initialView="workbench" />);

    // Load 2-Comp IV Bolus preset
    await selectPreset(user, /2-comp iv bolus/i);

    // Exclude an observation and toggle Terminal Phase membership in Plot & Model ID
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /plot & model id/i }));
    const obsControls = screen.getByRole('table', {
      name: /observation outlier and terminal phase controls/i,
    });
    await user.click(within(obsControls).getByRole('button', { name: /exclude observation 3/i }));
    await user.click(
      within(obsControls).getByRole('button', {
        name: /remove observation 12 from terminal phase/i,
      }),
    );

    // Navigate to Stage 3: Parameters & Proof
    await user.click(within(nav).getByRole('button', { name: /parameters & proof/i }));
    await waitForLazyContent();

    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    expect(tracePanel).toBeInTheDocument();

    // Opens compact: every section collapsed until asked for
    const sectionTriggers = within(tracePanel).getAllByRole('button', { expanded: false });
    expect(sectionTriggers.length).toBeGreaterThanOrEqual(5);
    expect(within(tracePanel).queryAllByRole('button', { expanded: true })).toEqual([]);

    // Expand all sections and confirm real KaTeX markup renders with zero errors
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(tracePanel.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(10);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);

    // Verify excluded Observation and manual Terminal Phase override appear in the live Derivation Trace
    expect(
      within(tracePanel).getByTestId('derivation-step-nca-active-observations'),
    ).toHaveTextContent(/1 Observation manually excluded/i);
    expect(
      within(tracePanel).getByTestId('derivation-step-nca-terminal-regression'),
    ).toHaveTextContent(/manual terminal phase override active/i);

    // Switch Trapezoidal Rule to pure Linear Trapezoidal and verify live AUC update
    const trapStep = within(tracePanel).getByTestId('derivation-step-nca-trapezoidal-sum');
    const logDownResult = within(trapStep).getByTestId('derivation-step-result').textContent;
    const trapRuleGroup = screen.getByRole('group', { name: /trapezoidal rule/i });
    await user.click(within(trapRuleGroup).getByRole('button', { name: /linear trapezoidal/i }));
    const linearResult = within(
      within(tracePanel).getByTestId('derivation-step-nca-trapezoidal-sum'),
    ).getByTestId('derivation-step-result').textContent;
    expect(linearResult).not.toBe(logDownResult);

    // Collapse all sections and verify individual section toggle works
    await user.click(within(tracePanel).getByRole('button', { name: /collapse all/i }));
    expect(tracePanel.querySelectorAll('.katex').length).toBe(0);
    await user.click(within(tracePanel).getByRole('button', { name: /model identification/i }));
    expect(
      within(tracePanel).getByTestId('derivation-step-model-id-information-criteria'),
    ).toBeInTheDocument();
  });

  it('renders Trapezoidal Integration Audit as a collapsed-by-default tile inside Derivation Trace and updates live with Trapezoidal Rule', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /2-comp iv bolus/i);
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /parameters & proof/i }));
    await waitForLazyContent();

    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    const auditTile = within(tracePanel).getByTestId('derivation-section-trapezoidal-integration-audit');
    const auditTrigger = within(auditTile).getByRole('button', {
      name: /trapezoidal integration audit/i,
    });

    // Collapsed by default and not duplicated outside Derivation Trace
    expect(auditTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('table', { name: /trapezoidal integration audit/i })).not.toBeInTheDocument();
    expect(screen.getAllByText(/trapezoidal integration audit/i)).toHaveLength(1);

    // Clicking the tile reveals the segment-by-segment audit table
    await user.click(auditTrigger);
    expect(auditTrigger).toHaveAttribute('aria-expanded', 'true');
    const auditTable = within(auditTile).getByRole('table', {
      name: /trapezoidal integration audit/i,
    });
    expect(auditTable).toHaveTextContent(/log-down/i);

    // Switching Trapezoidal Rule updates the tile badge and table live
    const trapRuleGroup = screen.getByRole('group', { name: /trapezoidal rule/i });
    await user.click(within(trapRuleGroup).getByRole('button', { name: /linear trapezoidal/i }));
    expect(auditTile).toHaveTextContent(/linear trapezoidal/i);
    expect(auditTable).toHaveTextContent(/linear/i);
    expect(auditTable).not.toHaveTextContent(/log-down/i);

    // Collapse All hides the audit table; Expand All re-opens it
    await user.click(within(tracePanel).getByRole('button', { name: /collapse all/i }));
    expect(auditTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(within(auditTile).queryByRole('table')).not.toBeInTheDocument();

    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(auditTrigger).toHaveAttribute('aria-expanded', 'true');
    expect(within(auditTile).getByRole('table')).toBeInTheDocument();
  });

  it('reactively reflects BLQ Policy, bioavailability F, Weighting Scheme, and IV Infusion T_inf in Parameters & Proof Derivation Trace', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} initialView="workbench" />);

    // Load 1-Comp Oral preset and switch BLQ Policy to Omit All
    await selectPreset(user, /1-comp oral/i);
    await selectObservationInputMode(user, /manual/i);
    const blqGroup = screen.getByRole('group', { name: /blq policy/i });
    await user.click(within(blqGroup).getByRole('button', { name: /omit all/i }));

    // Enter F = 0.75 and switch Weighting Scheme to Uniform in Plot & Model ID
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /plot & model id/i }));
    fireEvent.change(screen.getByLabelText(/bioavailability \(f\)/i), { target: { value: '0.75' } });
    const weightingGroup = screen.getByRole('group', { name: /weighting scheme/i });
    await user.click(within(weightingGroup).getByRole('button', { name: /uniform/i }));

    // Inspect Parameters & Proof Derivation Trace
    await user.click(within(nav).getByRole('button', { name: /parameters & proof/i }));
    await waitForLazyContent();
    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();

    expect(
      within(tracePanel).getByTestId('derivation-step-nca-active-observations'),
    ).toHaveTextContent(/omit-all/i);
    expect(within(tracePanel).getByTestId('derivation-step-nca-clearance')).toHaveTextContent(
      /0\.75/,
    );
    expect(
      within(tracePanel).getByTestId('derivation-step-comp-physiological-params'),
    ).toHaveTextContent(/0\.75/);
    expect(
      within(tracePanel).getByTestId('derivation-step-model-id-information-criteria'),
    ).toHaveTextContent(/Uniform/i);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);
  });

  it('reactively reflects IV Infusion T_inf edits in Parameters & Proof Derivation Trace', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} initialView="workbench" />);

    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await selectPreset(user, /1-comp iv infusion/i);
    await user.click(within(nav).getByRole('button', { name: /plot & model id/i }));
    fireEvent.change(screen.getByLabelText(/infusion duration/i), { target: { value: '3' } });

    await user.click(within(nav).getByRole('button', { name: /parameters & proof/i }));
    await waitForLazyContent();
    const infTrace = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(infTrace).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(within(infTrace).getByTestId('derivation-step-nca-mrt')).toHaveTextContent(/1\.5/);
    expect(infTrace.querySelectorAll('.katex-error').length).toBe(0);
  });

  it('renders live KaTeX Derivation Traces in Clinical Dosing for Linear Target-to-Dose and Michaelis–Menten 2-Point modes', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();
    render(<App storage={storage} initialView="workbench" />);

    // Load 1-Comp IV Bolus preset and go to Clinical Dosing
    await selectPreset(user, /1-comp iv bolus/i);
    await user.click(screen.getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();

    // Target Css,avg = 10 mg/L q8h -> MD = 300 mg
    await user.type(screen.getByRole('textbox', { name: /target css,avg/i }), '10');
    const intervalInput = screen.getByLabelText(/dosing interval τ/i);
    await user.clear(intervalInput);
    await user.type(intervalInput, '8');

    const linearTrace = screen.getByTestId('clinical-dosing-derivation-trace');
    expect(linearTrace).toBeInTheDocument();
    expect(within(linearTrace).queryAllByRole('button', { expanded: true })).toEqual([]);
    await user.click(within(linearTrace).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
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
    // Clearing the target removed the result, so the trace came back compact
    await user.click(within(updatedLinearTrace).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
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
    expect(within(mmTrace).queryAllByRole('button', { expanded: true })).toEqual([]);
    await user.click(within(mmTrace).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(mmTrace.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(6);
    expect(mmTrace.querySelectorAll('.katex-error').length).toBe(0);
    expect(
      within(mmTrace).getByTestId('derivation-step-mm-two-point-estimation'),
    ).toBeInTheDocument();
    expect(within(mmTrace).getByTestId('derivation-step-mm-sensitivity')).toBeInTheDocument();
  });
});

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectPreset, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

describe('V2.1 2-Compartment Extravascular & Extended Compartmental Parameters (Seam 2 — Real PK Engine)', () => {
  it('selects the 2-Comp Oral preset, renders double Feathering & V2/F + Q/F, converts Apparent Parameters on F entry, inspects Derivation Trace, and links into Clinical Dosing', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /2-comp oral/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // Auto-inferred Extravascular route recommending 2-Compartment Extravascular
    const postPlotPanel = screen.getByTestId('post-plot-route-controls');
    expect(postPlotPanel).toHaveTextContent(/auto-inferred: extravascular/i);

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const twoCompRow = within(modelTable).getByTestId('model-row-2comp-extravascular');
    expect(twoCompRow).toHaveTextContent(/recommended/i);
    expect(twoCompRow).toHaveTextContent(/active/i);

    // Stage 1 double Feathering summary and semi-log overlay lines (terminal + distribution + absorption)
    expect(screen.getByTestId('feathering-summary-bar')).toHaveTextContent(/double peeled/i);
    await user.click(screen.getByRole('button', { name: /feathering overlay/i }));
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(semiLogPlot).getByTestId('feathering-terminal-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('feathering-distribution-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('feathering-absorption-line')).toBeInTheDocument();

    // Compartmental Parameter Table reports Apparent Parameters including V2/F and Q/F
    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    expect(within(paramsPanel).getByTestId('comp-param-cl')).toHaveTextContent('CL/F');
    expect(within(paramsPanel).getByTestId('comp-param-q')).toHaveTextContent('Q/F');
    expect(within(paramsPanel).getByTestId('comp-param-vc')).toHaveTextContent('Vc/F');
    expect(within(paramsPanel).getByTestId('comp-param-v2')).toHaveTextContent('V₂/F');
    expect(within(paramsPanel).getByTestId('comp-param-vd')).toHaveTextContent('Vd,β/F');
    expect(within(paramsPanel).getByTestId('comp-param-vss')).toHaveTextContent('Vss/F');

    // Model Schematic renders Depot -> Central <-> Peripheral for 2-Comp Extravascular
    const schematic = within(paramsPanel).getByTestId('model-schematic-diagram');
    expect(schematic).toHaveAttribute('data-model-id', '2comp-extravascular');
    expect(within(schematic).getByText('Depot')).toBeInTheDocument();
    expect(within(schematic).getByText('Central')).toBeInTheDocument();
    expect(within(schematic).getByText('Peripheral')).toBeInTheDocument();

    const apparentQText = within(paramsPanel).getByTestId('comp-param-q').textContent;
    const apparentV2Text = within(paramsPanel).getByTestId('comp-param-v2').textContent;

    // Enter bioavailability F = 0.8 -> converts all Apparent Parameters to true parameters
    const fInput = within(postPlotPanel).getByLabelText(/bioavailability/i);
    await user.type(fInput, '0.8');

    expect(within(paramsPanel).getByTestId('comp-param-cl')).not.toHaveTextContent('CL/F');
    expect(within(paramsPanel).getByTestId('comp-param-q')).not.toHaveTextContent('Q/F');
    expect(within(paramsPanel).getByTestId('comp-param-vc')).not.toHaveTextContent('Vc/F');
    expect(within(paramsPanel).getByTestId('comp-param-v2')).not.toHaveTextContent('V₂/F');
    expect(within(paramsPanel).getByTestId('comp-param-vd')).not.toHaveTextContent('Vd,β/F');
    expect(within(paramsPanel).getByTestId('comp-param-vss')).not.toHaveTextContent('Vss/F');
    expect(within(paramsPanel).getByTestId('comp-param-q').textContent).not.toBe(apparentQText);
    expect(within(paramsPanel).getByTestId('comp-param-v2').textContent).not.toBe(apparentV2Text);

    // Inspect KaTeX Derivation Trace on Parameters & Proof stage
    await user.click(screen.getByRole('button', { name: /continue to parameters & proof/i }));
    await waitForLazyContent();
    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(tracePanel.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(10);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);
    expect(tracePanel).toHaveTextContent(/double feathering/i);
    expect(tracePanel).toHaveTextContent(/2-compartment extravascular triexponential equation/i);
    expect(tracePanel).toHaveTextContent(/micro-to-macro rate constant relations/i);

    // Link into Clinical Dosing -> accepts fitted 2-Comp Extravascular and computes Target Css with 1-comp approximation notice
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();
    const sourceCard = screen.getByTestId('clinical-dosing-linked-summary');
    expect(sourceCard).toHaveTextContent(/2-comp extravascular/i);
    expect(sourceCard).toHaveTextContent(/2\s*L\/h/i);
    expect(sourceCard).toHaveTextContent(/0\.8/i);

    await user.type(screen.getByRole('textbox', { name: /target css,avg/i }), '5');
    const intervalInput = screen.getByLabelText(/dosing interval τ/i);
    await user.clear(intervalInput);
    await user.type(intervalInput, '12');

    // MD = (5 * 2.0 * 12) / 0.8 = 150 mg q12h
    expect(screen.getByTestId('target-css-output')).toHaveTextContent(/150\s*mg q12h/i);
    expect(screen.getByTestId('clinical-dosing-results')).toHaveTextContent(
      /1-compartment linear dosing approximation/i,
    );
  });

  it('reports V2 and Q on 2-Comp IV Bolus while hiding inapplicable V2 and Q rows on 1-Comp IV Bolus', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /2-comp iv bolus/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    expect(within(paramsPanel).getByTestId('comp-param-q')).toHaveTextContent('Q');
    expect(within(paramsPanel).getByTestId('comp-param-q')).toHaveTextContent('L/h');
    expect(within(paramsPanel).getByTestId('comp-param-v2')).toHaveTextContent('V₂');
    expect(within(paramsPanel).getByTestId('comp-param-v2')).toHaveTextContent('L');

    // Switch active model to 1-Comp IV Bolus -> V2 and Q rows are hidden cleanly
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const oneCompRow = within(modelTable).getByTestId('model-row-1comp-iv-bolus');
    await user.click(within(oneCompRow).getByRole('button', { name: /^select$/i }));

    expect(within(paramsPanel).queryByTestId('comp-param-q')).not.toBeInTheDocument();
    expect(within(paramsPanel).queryByTestId('comp-param-v2')).not.toBeInTheDocument();
  });
});

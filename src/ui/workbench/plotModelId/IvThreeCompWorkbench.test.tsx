import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectPreset, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

describe('V2.3 3-Compartment Linear Structural Models (Seam 2 — Real PK Engine)', () => {
  it('loads the 3-Comp IV Bolus preset, renders double Feathering semi-log lines, tri-exponential parameters, schematic, KaTeX Derivation Trace, and links into Clinical Dosing', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /3-comp iv bolus/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // Auto-identifies 3-Compartment Linear (IV Bolus)
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const threeCompRow = within(modelTable).getByTestId('model-row-3comp-iv-bolus');
    expect(threeCompRow).toHaveTextContent(/recommended/i);
    expect(threeCompRow).toHaveTextContent(/active/i);

    // Stage 1 Double Feathering summary and three semi-log overlay lines (γ, β, α)
    expect(screen.getByTestId('feathering-summary-bar')).toHaveTextContent(/double peeled \(γ → β → α\)/i);
    await user.click(screen.getByRole('button', { name: /feathering overlay/i }));
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(semiLogPlot).getByTestId('feathering-terminal-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('feathering-intermediate-line')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('feathering-distribution-line')).toBeInTheDocument();

    // Parameter Table renders all 3-Comp macro, micro, physiological, and half-life rows
    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    expect(within(paramsPanel).getByTestId('comp-param-C')).toHaveTextContent('C');
    expect(within(paramsPanel).getByTestId('comp-param-gamma')).toHaveTextContent('γ');
    expect(within(paramsPanel).getByTestId('comp-param-k13')).toHaveTextContent('k₁₃');
    expect(within(paramsPanel).getByTestId('comp-param-k31')).toHaveTextContent('k₃₁');
    expect(within(paramsPanel).getByTestId('comp-param-q2')).toHaveTextContent('Q₂');
    expect(within(paramsPanel).getByTestId('comp-param-q3')).toHaveTextContent('Q₃');
    expect(within(paramsPanel).getByTestId('comp-param-v2')).toHaveTextContent('V₂');
    expect(within(paramsPanel).getByTestId('comp-param-v3')).toHaveTextContent('V₃');
    expect(within(paramsPanel).getByTestId('comp-param-vd')).toHaveTextContent('Vd,γ');
    expect(within(paramsPanel).getByTestId('comp-param-tHalfGamma')).toHaveTextContent('t½,γ');
    expect(within(paramsPanel).queryByTestId('comp-param-q')).not.toBeInTheDocument();

    // 3-Comp mammillary Model Schematic renders Shallow Periph., Central, and Deep Periph.
    const schematic = within(paramsPanel).getByTestId('model-schematic-diagram');
    expect(schematic).toHaveAttribute('data-model-id', '3comp-iv-bolus');
    expect(within(schematic).getByText('Central')).toBeInTheDocument();
    expect(within(schematic).getByText('Shallow Periph.')).toBeInTheDocument();
    expect(within(schematic).getByText('Deep Periph.')).toBeInTheDocument();

    // Inspect KaTeX Derivation Trace on Parameters & Proof stage
    await user.click(screen.getByRole('button', { name: /continue to parameters & proof/i }));
    await waitForLazyContent();
    const tracePanel = screen.getByTestId('parameters-derivation-trace');
    await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
    await waitForLazyContent();
    expect(tracePanel.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(10);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);
    expect(tracePanel).toHaveTextContent(/tri-exponential peeling/i);
    expect(tracePanel).toHaveTextContent(/3-compartment iv bolus tri-exponential equation/i);
    expect(tracePanel).toHaveTextContent(/mammillary macro-to-micro rate constant derivation/i);

    // Link into Clinical Dosing -> computes Target Css with 3-Compartment 1-comp approximation notice
    const nav = screen.getByRole('navigation', { name: /workbench stages/i });
    await user.click(within(nav).getByRole('button', { name: /clinical dosing/i }));
    await waitForLazyContent();
    const sourceCard = screen.getByTestId('clinical-dosing-linked-summary');
    expect(sourceCard).toHaveTextContent(/3-comp iv bolus/i);

    await user.type(screen.getByRole('textbox', { name: /target css,avg/i }), '2');
    const intervalInput = screen.getByLabelText(/dosing interval τ/i);
    await user.clear(intervalInput);
    await user.type(intervalInput, '12');

    expect(screen.getByTestId('target-css-output')).toHaveTextContent(/mg q12h/i);
    expect(screen.getByTestId('clinical-dosing-results')).toHaveTextContent(
      /3-compartment structural model.*vd,γ.*1-compartment linear dosing approximation/i,
    );
  });

  it('hides inapplicable 3-Comp parameter rows cleanly when viewing 2-Comp or 1-Comp IV Bolus models', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await selectPreset(user, /2-comp iv bolus/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
    const threeCompKeys = ['C', 'gamma', 'k13', 'k31', 'q2', 'q3', 'v3', 'tHalfGamma'] as const;
    for (const key of threeCompKeys) {
      expect(within(paramsPanel).queryByTestId(`comp-param-${key}`)).not.toBeInTheDocument();
    }
    expect(within(paramsPanel).getByTestId('comp-param-q')).toHaveTextContent('Q');

    // Switch active model to 1-Comp IV Bolus -> 3-Comp and 2-Comp peripheral rows are all hidden
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    const oneCompRow = within(modelTable).getByTestId('model-row-1comp-iv-bolus');
    await user.click(within(oneCompRow).getByRole('button', { name: /^select$/i }));

    for (const key of [...threeCompKeys, 'q', 'v2']) {
      expect(within(paramsPanel).queryByTestId(`comp-param-${key}`)).not.toBeInTheDocument();
    }
  });
});

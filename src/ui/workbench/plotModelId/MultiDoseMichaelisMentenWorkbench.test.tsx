import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../../storage/profileStorage';
import { selectPreset, waitForLazyContent } from '../../../test/workbenchHelpers';
import { App } from '../../App';

function countPathPoints(path: Element): number {
  return (path.getAttribute('d') ?? '').match(/[ML]/g)?.length ?? 0;
}

type User = ReturnType<typeof userEvent.setup>;

/** Open Parameters & Proof, expand the Derivation Trace and return its panel. */
async function openDerivationTrace(user: User): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: /continue to parameters & proof/i }));
  await waitForLazyContent();
  const tracePanel = screen.getByTestId('parameters-derivation-trace');
  await user.click(within(tracePanel).getByRole('button', { name: /expand all/i }));
  await waitForLazyContent();
  return tracePanel;
}

/** Open Clinical Dosing → Michaelis–Menten via the non-linear guardrail and return the linked summary. */
async function openLinkedMmDosing(user: User): Promise<HTMLElement> {
  const nav = screen.getByRole('navigation', { name: /workbench stages/i });
  await user.click(within(nav).getByRole('button', { name: /clinical dosing/i }));
  await waitForLazyContent();
  const guardrail = screen.getByTestId('clinical-dosing-nonlinear-guardrail');
  await user.click(within(guardrail).getByRole('button', { name: /open michaelis–menten dosing/i }));
  return screen.getByTestId('mm-dosing-linked-summary');
}

/** The first number shown with `unit` in an element is within 1% of `expected`. */
function expectQuantity(element: HTMLElement, unit: string, expected: number) {
  const escaped = unit.replace(/[/]/g, '\\/');
  const match = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${escaped}(?![a-z/])`).exec(
    element.textContent ?? '',
  );
  expect(match, `${unit} quantity in "${element.textContent}"`).not.toBeNull();
  expect(Math.abs(Number(match![1]) - expected) / expected).toBeLessThan(0.01);
}

function expectPhenytoinParameters() {
  const paramsPanel = screen.getByTestId('compartmental-parameters-panel');
  expectQuantity(within(paramsPanel).getByTestId('comp-param-vmax'), 'mg/h', 20);
  expectQuantity(within(paramsPanel).getByTestId('comp-param-km'), 'mg/L', 4);
  expectQuantity(within(paramsPanel).getByTestId('comp-param-vd'), 'L', 50);
}

describe('V2.9 Multi-Dose & Steady-State Non-Linear Elimination (Seam 2 — Real PK Engine)', () => {
  it('fits the Multi-Dose Michaelis–Menten Dosing History preset, draws the piecewise RK4 curve, documents it, and links into Michaelis–Menten Clinical Dosing', async () => {
    const user = userEvent.setup();
    render(<App storage={createMemoryStorageAdapter()} initialView="workbench" />);

    await selectPreset(user, /multi-dose mm history/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    // 1-Comp MM IV Bolus wins over the linear superposition models and raises the banner
    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    expect(within(modelTable).getByTestId('model-row-1comp-mm-iv-bolus')).toHaveTextContent(
      /recommended/i,
    );
    expect(screen.getByTestId('nonlinear-elimination-banner')).toHaveTextContent(
      /non-linear elimination/i,
    );

    // One continuous piecewise curve across all four Dosing Events
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    expect(within(linearPlot).getAllByTestId(/^dose-marker-/)).toHaveLength(4);
    expect(countPathPoints(within(linearPlot).getByTestId('fitted-curve-line'))).toBeGreaterThan(150);
    expectPhenytoinParameters();

    const tracePanel = await openDerivationTrace(user);
    expect(tracePanel).toHaveTextContent(/dosing history piecewise rk4 integration/i);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);

    const linked = await openLinkedMmDosing(user);
    expectQuantity(linked, 'mg/h', 20);
    expectQuantity(linked, 'mg/L', 4);
    expectQuantity(linked, 'L', 50);
  });

  it('fits the Steady-State Michaelis–Menten preset by periodic shooting, draws the periodic curve, documents it, and links into Michaelis–Menten Clinical Dosing', async () => {
    const user = userEvent.setup();
    render(<App storage={createMemoryStorageAdapter()} initialView="workbench" />);

    await selectPreset(user, /steady-state mm/i);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const modelTable = screen.getByRole('table', { name: /model identification comparison/i });
    expect(within(modelTable).getByTestId('model-row-1comp-mm-extravascular')).toHaveTextContent(
      /recommended/i,
    );
    expect(screen.getByTestId('nonlinear-elimination-banner')).toBeInTheDocument();
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    expect(within(linearPlot).getByTestId('fitted-curve-line')).toBeInTheDocument();
    expectPhenytoinParameters();

    const tracePanel = await openDerivationTrace(user);
    expect(tracePanel).toHaveTextContent(/steady-state interval periodic newton shooting/i);
    expect(tracePanel.querySelectorAll('.katex-error').length).toBe(0);

    const linked = await openLinkedMmDosing(user);
    expectQuantity(linked, 'mg/h', 20);
    expectQuantity(linked, 'mg/L', 4);
    expectQuantity(linked, 'L', 50);
  });
});

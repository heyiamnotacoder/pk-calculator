import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter } from '../../storage/profileStorage';
import { App } from '../App';

describe('V1.3 Regulatory NCA & Interactive Observation Controls (Seam 2 — Real PK Engine)', () => {
  it('switches Trapezoidal Rule from Linear-Up / Log-Down to Linear Trapezoidal and updates displayed NCA values live', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    expect(within(ncaPanel).getByTestId('nca-metric-aucLast')).toHaveTextContent('mg/L·h');
    expect(within(ncaPanel).getByTestId('nca-metric-cl')).toHaveTextContent('L/h');
    expect(within(ncaPanel).getByTestId('nca-metric-vz')).toHaveTextContent('L');
    expect(within(ncaPanel).getByTestId('nca-metric-vss')).toHaveTextContent('L');

    const initialAucLastText = within(ncaPanel).getByTestId('nca-metric-aucLast').textContent;

    const trapGroup = screen.getByRole('group', { name: /trapezoidal rule/i });
    expect(
      within(trapGroup).getByRole('button', { name: /linear-up \/ log-down/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(trapGroup).getByRole('button', { name: /linear trapezoidal/i }));
    expect(
      within(trapGroup).getByRole('button', { name: /linear trapezoidal/i }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(within(ncaPanel).getByTestId('nca-metric-aucLast').textContent).not.toBe(
      initialAucLastText,
    );
  });

  it('persists the selected Trapezoidal Rule across workspace reloads', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    const { unmount } = render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /1-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    await user.click(
      within(screen.getByRole('group', { name: /trapezoidal rule/i })).getByRole('button', {
        name: /linear trapezoidal/i,
      }),
    );

    unmount();
    render(<App storage={storage} initialView="workbench" />);
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    expect(
      within(screen.getByRole('group', { name: /trapezoidal rule/i })).getByRole('button', {
        name: /linear trapezoidal/i,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('excludes and re-includes outliers by clicking plot points while keeping excluded markers visible and updating NCA live', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    const linearPlot = screen.getByRole('figure', { name: /linear concentration–time plot/i });
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    const initialAucLastText = within(ncaPanel).getByTestId('nca-metric-aucLast').textContent;

    await user.click(within(linearPlot).getByTestId('obs-point-active-obs-12'));

    expect(within(linearPlot).getByTestId('obs-point-excluded-obs-12')).toBeInTheDocument();
    expect(within(semiLogPlot).getByTestId('obs-point-excluded-obs-12')).toBeInTheDocument();
    expect(within(ncaPanel).getByTestId('nca-metric-aucLast').textContent).not.toBe(
      initialAucLastText,
    );

    await user.click(within(linearPlot).getByTestId('obs-point-excluded-obs-12'));
    expect(within(linearPlot).getByTestId('obs-point-active-obs-12')).toBeInTheDocument();
    expect(within(ncaPanel).getByTestId('nca-metric-aucLast').textContent).toBe(initialAucLastText);
  });

  it('overrides Terminal Phase membership by clicking plot points, updates lambdaZ live, and resets to Auto', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    expect(within(semiLogPlot).getByTestId('terminal-regression-line')).toBeInTheDocument();
    const initialLambdaZText = within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent;

    const clickModeGroup = screen.getByRole('group', { name: /plot click mode/i });
    await user.click(
      within(clickModeGroup).getByRole('button', { name: /toggle terminal phase/i }),
    );
    await user.click(within(semiLogPlot).getByTestId('obs-point-active-obs-3'));

    expect(within(semiLogPlot).getByTestId('obs-point-active-obs-3')).toHaveAttribute(
      'data-terminal',
      'true',
    );
    expect(within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent).not.toBe(
      initialLambdaZText,
    );

    await user.click(screen.getByRole('button', { name: /reset terminal phase to auto/i }));
    expect(within(semiLogPlot).getByTestId('obs-point-active-obs-3')).toHaveAttribute(
      'data-terminal',
      'false',
    );
    expect(within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent).toBe(initialLambdaZText);
  });

  it('toggles outlier exclusion and Terminal Phase membership directly from the Stage 2 controls table with live plot and NCA updates', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
    await user.click(within(presetGroup).getByRole('button', { name: /2-comp iv bolus/i }));
    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    const semiLogPlot = screen.getByRole('figure', { name: /semi-log concentration–time plot/i });
    const controlTable = screen.getByRole('table', {
      name: /observation outlier and terminal phase controls/i,
    });

    const initialAucLast = within(ncaPanel).getByTestId('nca-metric-aucLast').textContent;
    const initialLambdaZ = within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent;

    // Exclude observation 12 (t=24) via table button -> plot shows excluded marker and AUC updates
    await user.click(
      within(controlTable).getByRole('button', { name: /exclude observation 12 at t=24/i }),
    );
    expect(within(semiLogPlot).getByTestId('obs-point-excluded-obs-12')).toBeInTheDocument();
    expect(within(ncaPanel).getByTestId('nca-metric-aucLast').textContent).not.toBe(initialAucLast);

    // Re-include observation 12 via table button
    await user.click(
      within(controlTable).getByRole('button', { name: /re-include observation 12 at t=24/i }),
    );
    expect(within(semiLogPlot).getByTestId('obs-point-active-obs-12')).toBeInTheDocument();

    // Include observation 3 in Terminal Phase via table button -> plot highlights it and lambdaZ changes
    await user.click(
      within(controlTable).getByRole('button', { name: /include observation 3 in terminal phase/i }),
    );
    expect(within(semiLogPlot).getByTestId('obs-point-active-obs-3')).toHaveAttribute(
      'data-terminal',
      'true',
    );
    expect(within(ncaPanel).getByTestId('nca-metric-lambdaZ').textContent).not.toBe(initialLambdaZ);
  });

  it('displays an NCA warning when fewer than 3 post-Cmax positive Observations exist', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await user.type(screen.getByLabelText(/^dose$/i), '500');
    const times = screen.getAllByLabelText(/observation time/i);
    const concs = screen.getAllByLabelText(/observation concentration/i);
    await user.type(times[0]!, '0.5');
    await user.type(concs[0]!, '18.555');
    await user.type(times[1]!, '2');
    await user.type(concs[1]!, '14.816');
    await user.type(times[2]!, '6');
    await user.type(concs[2]!, '8.1314');

    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    expect(screen.getByTestId('nca-warnings')).toHaveTextContent(/fewer than 3 post-cmax/i);
  });

  it('displays a regulatory warning when %AUC_extrap exceeds 20%', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorageAdapter();

    render(<App storage={storage} initialView="workbench" />);

    await user.type(screen.getByLabelText(/^dose$/i), '500');
    await user.click(screen.getByRole('button', { name: /add observation/i }));
    const times = screen.getAllByLabelText(/observation time/i);
    const concs = screen.getAllByLabelText(/observation concentration/i);
    await user.type(times[0]!, '0.5');
    await user.type(concs[0]!, '18.555');
    await user.type(times[1]!, '2');
    await user.type(concs[1]!, '14.816');
    await user.type(times[2]!, '4');
    await user.type(concs[2]!, '10.976');
    await user.type(times[3]!, '6');
    await user.type(concs[3]!, '8.1314');

    await user.click(screen.getByRole('button', { name: /open plot & model id/i }));
    expect(screen.getByTestId('nca-warnings')).toHaveTextContent(
      /exceeds the 20% regulatory threshold/i,
    );
  });
});

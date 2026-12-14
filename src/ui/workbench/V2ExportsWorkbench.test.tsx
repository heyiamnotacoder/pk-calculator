import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createMemoryExportAdapter, SNAPSHOT_SCHEMA_VERSION } from '../../export';
import { parseDelimitedTable } from '../../pk';
import { createMemoryStorageAdapter } from '../../storage/profileStorage';
import {
  selectObservationInputMode,
  selectPreset,
  waitForLazyContent,
} from '../../test/workbenchHelpers';
import { App } from '../App';

function renderWorkbench() {
  const exportAdapter = createMemoryExportAdapter();
  render(
    <App
      storage={createMemoryStorageAdapter()}
      exportAdapter={exportAdapter}
      initialView="workbench"
    />,
  );
  return { user: userEvent.setup(), exportAdapter };
}

function stageNav() {
  return screen.getByRole('navigation', { name: /workbench stages/i });
}

describe('V2 Exports, Snapshot Migration, Print Report & Preset Grouping (Seam 2 — Real PK Engine)', () => {
  it('groups the Preset Selector into V1 Single-Dose, V2 Higher-Order & Lag Time, and V2 Multi-Dose & Steady State presets', async () => {
    const { user } = renderWorkbench();

    await selectObservationInputMode(user, /presets/i);
    const presets = screen.getByRole('group', { name: /textbook verification presets/i });
    const v1 = within(presets).getByRole('group', { name: /v1 single-dose/i });
    const higherOrder = within(presets).getByRole('group', { name: /v2 higher-order & lag time/i });
    const multiDose = within(presets).getByRole('group', { name: /v2 multi-dose & steady state/i });

    expect(within(v1).getAllByRole('button')).toHaveLength(5);
    expect(within(v1).getByRole('button', { name: /1-comp iv bolus/i })).toBeInTheDocument();
    expect(within(higherOrder).getAllByRole('button')).toHaveLength(5);
    expect(within(higherOrder).getByRole('button', { name: /3-comp iv bolus/i })).toBeInTheDocument();
    expect(within(higherOrder).getByRole('button', { name: /delayed oral/i })).toBeInTheDocument();
    expect(within(multiDose).getAllByRole('button')).toHaveLength(4);
    expect(within(multiDose).getByRole('button', { name: /multi-dose history/i })).toBeInTheDocument();
  });

  it('round-trips a Dosing History workspace with a user-selected NCA interval through Export / Import JSON and exports its regimen in CSV', async () => {
    const { user, exportAdapter } = renderWorkbench();

    await selectPreset(user, /multi-dose history/i);
    await user.click(within(stageNav()).getByRole('button', { name: /parameters & proof/i }));
    await waitForLazyContent();

    const ncaPanel = screen.getByTestId('nca-metrics-panel');
    const intervalGroup = within(ncaPanel).getByRole('group', { name: /nca dosing interval/i });
    await user.click(within(intervalGroup).getByRole('button', { name: 'D1' }));
    expect(within(ncaPanel).getByTestId('nca-active-interval-pill')).toHaveTextContent(/D1 \[0–12 h\]/);
    const aucTauText = within(ncaPanel).getByTestId('nca-metric-aucTau').textContent;

    await user.click(screen.getByRole('button', { name: /export parameters csv/i }));
    const csv = parseDelimitedTable(exportAdapter.downloads[0]!.content as string);
    expect(csv.rows.filter((row) => row[0] === 'Dosing History').map((row) => row[3])).toEqual([
      'D1',
      'D2',
      'D3',
      'D4',
    ]);
    expect(
      csv.rows.find((row) => row[0] === 'Profile' && row[2] === 'Active NCA Interval')?.[4],
    ).toBe('D1');

    await user.click(screen.getByRole('button', { name: /^export json$/i }));
    const snapshotJson = exportAdapter.downloads[1]!.content as string;
    expect((JSON.parse(snapshotJson) as { schemaVersion: number }).schemaVersion).toBe(
      SNAPSHOT_SCHEMA_VERSION,
    );

    await user.click(screen.getByRole('button', { name: /reset \/ new profile/i }));
    await user.upload(
      screen.getByLabelText(/import json snapshot/i),
      new File([snapshotJson], 'multi-dose.json', { type: 'application/json' }),
    );
    await waitForLazyContent();

    // Restoring re-runs Model Identification, which can take a few seconds under a loaded test run
    await waitFor(
      () => {
        expect(screen.getByTestId('nca-active-interval-pill')).toHaveTextContent(/D1 \[0–12 h\]/);
      },
      { timeout: 10_000 },
    );
    expect(screen.getByTestId('nca-metric-aucTau').textContent).toBe(aucTauText);
  });

  it('renders the Dosing History table, Multi-Dose NCA summary, and KaTeX Derivation Trace in the Printable Report', async () => {
    const { user } = renderWorkbench();

    await selectPreset(user, /multi-dose history/i);
    await user.click(screen.getByRole('button', { name: /print \/ pdf report/i }));
    await waitForLazyContent();

    const report = screen.getByTestId('printable-report');
    const regimen = within(report).getByRole('table', { name: /dosing history/i });
    const rows = within(regimen).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['D1', '0 h', '600 mg', 'Extravascular'],
      ['D2', '12 h', '300 mg', 'Extravascular'],
      ['D3', '24 h', '300 mg', 'Extravascular'],
      ['D4', '36 h', '300 mg', 'Extravascular'],
    ]);
    expect(within(report).getByTestId('print-dosing-mode')).toHaveTextContent(/multiple doses/i);
    expect(within(report).getByTestId('nca-metric-aucTau')).toBeInTheDocument();
    expect(within(report).getByTestId('nca-active-interval-pill')).toHaveTextContent(/D4/);
    const trace = within(report).getByTestId('print-derivation-trace');
    expect(trace.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(8);
    expect(trace.querySelectorAll('.katex-error')).toHaveLength(0);
  });

  it('renders the Steady-State Interval tau, t_lag, and 3-Compartment parameters in the Printable Report', async () => {
    const { user } = renderWorkbench();

    await selectPreset(user, /steady-state \[0, τ\]/i);
    await user.click(screen.getByRole('button', { name: /print \/ pdf report/i }));
    await waitForLazyContent();
    const ssReport = screen.getByTestId('printable-report');
    expect(within(ssReport).getByRole('region', { name: /profile dosing/i })).toBeInTheDocument();
    expect(within(ssReport).getByTestId('print-dosing-mode')).toHaveTextContent(
      /steady-state interval/i,
    );
    expect(within(ssReport).getByTestId('print-steady-state-interval')).toHaveTextContent('12 h');
    expect(within(ssReport).queryByRole('table', { name: /dosing history/i })).not.toBeInTheDocument();
    await user.click(within(ssReport).getByRole('button', { name: /back to workbench/i }));

    await user.click(within(stageNav()).getByRole('button', { name: /input & dose/i }));
    await selectPreset(user, /delayed oral/i);
    await user.click(screen.getByRole('button', { name: /print \/ pdf report/i }));
    await waitForLazyContent();
    const lagReport = screen.getByTestId('printable-report');
    // A single-dose profile has no regimen to show beyond the Administered Dose
    expect(within(lagReport).queryByRole('region', { name: /profile dosing/i })).not.toBeInTheDocument();
    expect(within(lagReport).getByTestId('comp-param-tLag')).toHaveTextContent('h');
    await user.click(within(lagReport).getByRole('button', { name: /back to workbench/i }));

    await user.click(within(stageNav()).getByRole('button', { name: /input & dose/i }));
    await selectPreset(user, /3-comp iv bolus/i);
    await user.click(screen.getByRole('button', { name: /print \/ pdf report/i }));
    await waitForLazyContent();
    const threeCompReport = screen.getByTestId('printable-report');
    for (const key of ['gamma', 'v3', 'q3', 'k13', 'k31', 'tHalfGamma']) {
      expect(within(threeCompReport).getByTestId(`comp-param-${key}`)).toBeInTheDocument();
    }
  });
});

import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { computeNca, createBlankProfile, createObservation, loadPresetProfile } from '../../pk';
import { ConcentrationTimePlot } from './ConcentrationTimePlot';

describe('ConcentrationTimePlot (D3/SVG Linear & Semi-Log)', () => {
  const referenceProfile = createBlankProfile({
    subjectId: 'PT-01',
    units: { time: 'h', concentration: 'µg/mL', dose: 'mg' },
    dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
    observations: [
      createObservation({ id: 'o-1', time: 0, concentration: 100 }),
      createObservation({ id: 'o-2', time: 2, concentration: 10 }),
      createObservation({ id: 'o-3', time: 4, concentration: 1 }),
      createObservation({ id: 'o-blq', time: 8, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
      createObservation({ id: 'o-excl', time: 1, concentration: 45, excluded: true }),
      createObservation({ id: 'o-incomplete', time: 5, concentration: null, blq: false }),
    ],
  });

  it('renders a Linear (C vs. t) plot with explicit units, active points, distinct BLQ/excluded markers, and ignores incomplete observations', () => {
    render(<ConcentrationTimePlot profile={referenceProfile} scale="linear" />);

    expect(screen.getByRole('figure', { name: /linear concentration–time plot/i })).toBeInTheDocument();
    expect(screen.getByText('Time (h)')).toBeInTheDocument();
    expect(screen.getByText('Concentration (µg/mL)')).toBeInTheDocument();

    const activePoints = screen.getAllByTestId(/^obs-point-active-/);
    expect(activePoints).toHaveLength(3);
    expect(screen.getByTestId('obs-point-blq-o-blq')).toBeInTheDocument();
    expect(screen.getByTestId('obs-point-excluded-o-excl')).toBeInTheDocument();
    expect(screen.queryByTestId('obs-point-blq-o-incomplete')).not.toBeInTheDocument();
  });

  it('renders a true logarithmic Semi-Log (log10 C vs. t) scale without NaN on BLQ observations', () => {
    render(<ConcentrationTimePlot profile={referenceProfile} scale="semi-log" />);

    expect(screen.getByRole('figure', { name: /semi-log concentration–time plot/i })).toBeInTheDocument();
    expect(screen.getByText(/Concentration \(µg\/mL, log₁₀\)/)).toBeInTheDocument();

    const y100 = Number(screen.getByTestId('obs-point-active-o-1').getAttribute('cy'));
    const y10 = Number(screen.getByTestId('obs-point-active-o-2').getAttribute('cy'));
    const y1 = Number(screen.getByTestId('obs-point-active-o-3').getAttribute('cy'));

    expect(Number.isFinite(y100)).toBe(true);
    expect(Number.isFinite(y10)).toBe(true);
    expect(Number.isFinite(y1)).toBe(true);

    // On a true base-10 log scale, 10 sits strictly halfway vertically between 100 and 1
    expect(y10).toBeCloseTo((y100 + y1) / 2, 4);

    // BLQ point still renders with finite coordinates on the BLQ rail
    const blqEl = screen.getByTestId('obs-point-blq-o-blq');
    expect(blqEl.getAttribute('transform')).not.toContain('NaN');
  });

  it('shows a responsive hover tooltip with exact Observation values and log10(C) on Semi-Log', () => {
    render(<ConcentrationTimePlot profile={referenceProfile} scale="semi-log" />);

    const point = screen.getByTestId('obs-point-active-o-2');
    fireEvent.mouseEnter(point);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('2 h');
    expect(tooltip).toHaveTextContent('10 µg/mL');
    expect(tooltip).toHaveTextContent('log₁₀(C): 1.000');

    fireEvent.mouseLeave(point);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('renders vertical dashed Dosing Event markers (D1, D2, ...) with dose tooltip for Dosing History profiles', () => {
    const historyProfile = createBlankProfile({
      subjectId: 'MD-PLOT',
      dosingMode: 'dosing-history',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: 1000, infusionDuration: 1 },
        { id: 'dose-2', time: 12, amount: 500, infusionDuration: 1 },
        { id: 'dose-3', time: 24, amount: 500, infusionDuration: 1 },
      ],
      observations: [
        createObservation({ id: 'o-1', time: 1, concentration: 24 }),
        createObservation({ id: 'o-2', time: 12, concentration: 4.5 }),
        createObservation({ id: 'o-3', time: 13, concentration: 18 }),
        createObservation({ id: 'o-4', time: 25, concentration: 19 }),
      ],
    });

    render(<ConcentrationTimePlot profile={historyProfile} scale="linear" />);

    const marker1 = screen.getByTestId('dose-marker-dose-1');
    const marker2 = screen.getByTestId('dose-marker-dose-2');
    const marker3 = screen.getByTestId('dose-marker-dose-3');

    expect(marker1).toHaveAttribute('data-dose-label', 'D1');
    expect(marker2).toHaveAttribute('data-dose-label', 'D2');
    expect(marker3).toHaveAttribute('data-dose-label', 'D3');
    expect(screen.getByText(/dosing event \(d1, d2/i)).toBeInTheDocument();

    fireEvent.mouseEnter(marker1);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Dosing Event D1');
    expect(tooltip).toHaveTextContent('1000 mg');
    expect(tooltip).toHaveTextContent('0 h');
    expect(tooltip).toHaveTextContent('1 h');

    fireEvent.mouseLeave(marker1);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('anchors the X-axis cleanly to [0, tau] for Steady-State Interval profiles without Dosing Event markers', () => {
    const ssProfile = createBlankProfile({
      subjectId: 'SS-PLOT',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: 12,
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-1', time: 0, concentration: 4.5 }),
        createObservation({ id: 'o-2', time: 2, concentration: 15 }),
        createObservation({ id: 'o-3', time: 8, concentration: 7.2 }),
        createObservation({ id: 'o-4', time: 12, concentration: 4.5 }),
      ],
    });

    render(<ConcentrationTimePlot profile={ssProfile} scale="linear" />);

    expect(screen.getByText(/SS \[0, 12 h\]/)).toBeInTheDocument();
    expect(screen.queryByTestId(/^dose-marker-/)).not.toBeInTheDocument();
  });

  it('distinguishes pre-Tmax (0 for AUC) vs omitted BLQ markers reactively when BLQ Policy changes', () => {
    const profileWithPreAndPostBlq = createBlankProfile({
      subjectId: 'PT-BLQ',
      blqPolicy: 'regulatory',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 320 }],
      observations: [
        createObservation({ id: 'o-lead', time: 0, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
        createObservation({ id: 'o-1', time: 1, concentration: 8 }),
        createObservation({ id: 'o-peak', time: 2, concentration: 14 }),
        createObservation({ id: 'o-3', time: 6, concentration: 5 }),
        createObservation({ id: 'o-trail', time: 12, concentration: 0, blq: true, rawConcentration: '<0.1' }),
      ],
    });

    const { rerender } = render(
      <ConcentrationTimePlot profile={profileWithPreAndPostBlq} scale="linear" />,
    );

    const leadMarker = screen.getByTestId('obs-point-blq-o-lead');
    const trailMarker = screen.getByTestId('obs-point-blq-o-trail');
    expect(leadMarker).toHaveAttribute('data-blq-disposition', 'blq-zero-for-auc');
    expect(trailMarker).toHaveAttribute('data-blq-disposition', 'blq-omitted');

    // Hover leading BLQ marker -> tooltip explains regulatory pre-Tmax 0 for AUC rule
    fireEvent.mouseEnter(leadMarker);
    expect(screen.getByRole('tooltip')).toHaveTextContent(/0 for trapezoidal auc/i);
    fireEvent.mouseLeave(leadMarker);

    // Switch to omit-all -> both markers remain auditable and both switch to blq-omitted
    const omitAllProfile = { ...profileWithPreAndPostBlq, blqPolicy: 'omit-all' as const };
    rerender(<ConcentrationTimePlot profile={omitAllProfile} scale="semi-log" />);

    const leadSemiLog = screen.getByTestId('obs-point-blq-o-lead');
    const trailSemiLog = screen.getByTestId('obs-point-blq-o-trail');
    expect(leadSemiLog).toHaveAttribute('data-blq-disposition', 'blq-omitted');
    expect(trailSemiLog).toHaveAttribute('data-blq-disposition', 'blq-omitted');
    expect(leadSemiLog.getAttribute('transform')).not.toContain('NaN');
    expect(trailSemiLog.getAttribute('transform')).not.toContain('NaN');
  });

  it('highlights Terminal Phase observations alongside the terminal regression line', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const nca = computeNca(profile);

    render(
      <ConcentrationTimePlot
        profile={profile}
        scale="semi-log"
        terminalPhase={nca.terminalPhase}
      />,
    );

    const regLine = screen.getByTestId('terminal-regression-line');
    expect(regLine).toBeInTheDocument();
    expect(regLine.getAttribute('d')).toBeTruthy();
    expect(regLine.getAttribute('d')).not.toContain('NaN');

    const terminalId = nca.terminalPhase.selectedIds[0]!;
    expect(screen.getByTestId(`obs-point-active-${terminalId}`)).toHaveAttribute(
      'data-terminal',
      'true',
    );
    expect(screen.getByTestId('obs-point-active-obs-1')).toHaveAttribute('data-terminal', 'false');
  });

  it('invokes onClickObservation when an Observation marker is clicked', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const nca = computeNca(profile);
    const onClickObservation = vi.fn();

    render(
      <ConcentrationTimePlot
        profile={profile}
        scale="semi-log"
        terminalPhase={nca.terminalPhase}
        interactionMode="outlier"
        onClickObservation={onClickObservation}
      />,
    );

    fireEvent.click(screen.getByTestId('obs-point-active-obs-1'));
    expect(onClickObservation).toHaveBeenCalledWith('obs-1');
  });

  it('invokes onClickObservation when Enter is pressed on a focused Observation marker', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const nca = computeNca(profile);
    const onClickObservation = vi.fn();

    render(
      <ConcentrationTimePlot
        profile={profile}
        scale="semi-log"
        terminalPhase={nca.terminalPhase}
        interactionMode="outlier"
        onClickObservation={onClickObservation}
      />,
    );

    const terminalId = nca.terminalPhase.selectedIds[0]!;
    fireEvent.keyDown(screen.getByTestId(`obs-point-active-${terminalId}`), { key: 'Enter' });
    expect(onClickObservation).toHaveBeenCalledWith(terminalId);
  });

  it('shows the auto Terminal Phase window label on the Linear plot', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const nca = computeNca(profile);
    const [tStart, tEnd] = nca.terminalPhase.timeRangeDisplay!;

    render(
      <ConcentrationTimePlot
        profile={profile}
        scale="linear"
        terminalPhase={nca.terminalPhase}
      />,
    );

    expect(screen.getByTestId('terminal-window-label')).toHaveTextContent(
      `${nca.terminalPhase.pointCount} pts, ${tStart}–${tEnd} h, auto`,
    );
  });

  it('shows the manual Terminal Phase window label on the Semi-Log plot', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const nca = computeNca(profile);
    const [tStart, tEnd] = nca.terminalPhase.timeRangeDisplay!;

    render(
      <ConcentrationTimePlot
        profile={profile}
        scale="semi-log"
        terminalPhase={{ ...nca.terminalPhase, mode: 'manual' }}
      />,
    );

    expect(screen.getByTestId('terminal-window-label')).toHaveTextContent(
      `${nca.terminalPhase.pointCount} pts, ${tStart}–${tEnd} h, manual`,
    );
  });

  it('omits the Terminal Phase window label when no Terminal Phase is provided', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    render(<ConcentrationTimePlot profile={profile} scale="semi-log" terminalPhase={null} />);
    expect(screen.queryByTestId('terminal-window-label')).not.toBeInTheDocument();
  });
});

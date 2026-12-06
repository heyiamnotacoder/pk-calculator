import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createBlankProfile, createObservation } from '../../pk';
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
});

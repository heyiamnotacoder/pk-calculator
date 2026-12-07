import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  identifyModels,
  loadPresetProfile,
  type ModelCandidateResult,
  type ResidualPoint,
} from '../../pk';
import { ResidualDiagnosticsPlot } from './ResidualDiagnosticsPlot';

function makeResidual(
  id: string,
  time: number,
  observed: number,
  predicted: number,
): ResidualPoint {
  const residual = observed - predicted;
  const weight = observed > 0 ? 1 / (observed * observed) : 1;
  const weighted = Math.sqrt(weight) * residual;
  return {
    observationId: id,
    timeBase: time,
    timeDisplay: time,
    observedBase: observed,
    observedDisplay: observed,
    predictedBase: predicted,
    predictedDisplay: predicted,
    residualBase: residual,
    residualDisplay: residual,
    weight,
    weightedResidual: weighted,
    weightedResidualDisplay: weighted,
  };
}

function makeFittedCandidate(residuals: readonly ResidualPoint[]): ModelCandidateResult {
  const profile = loadPresetProfile('1comp-iv-bolus');
  const modeling = identifyModels(profile);
  const base = modeling.candidates.find((c) => c.status === 'fitted')!;
  return {
    ...base,
    residuals,
  };
}

describe('ResidualDiagnosticsPlot (% Prediction Error)', () => {
  const units = { time: 'h', concentration: 'mg/L', dose: 'mg' } as const;

  it('renders both % Prediction Error figures with fixed ±20 ticks, signed dot labels positioned above/below, and the runs badge', () => {
    const candidate = makeFittedCandidate([
      makeResidual('o-1', 1, 11.23, 10), // +12.3 %
      makeResidual('o-2', 4, 9.6, 10), // −4.0 %
      makeResidual('o-3', 8, 5, 5), // 0.0 %
    ]);

    render(
      <ResidualDiagnosticsPlot candidate={candidate} weightingScheme="1/c2" units={units} />,
    );

    const timeFigure = screen.getByRole('figure', { name: /% prediction error vs\. time/i });
    const predFigure = screen.getByRole('figure', {
      name: /% prediction error vs\. predicted concentration/i,
    });

    for (const fig of [timeFigure, predFigure]) {
      expect(within(fig).getByText('+20%')).toBeInTheDocument();
      expect(within(fig).getByText('−20%')).toBeInTheDocument();
      expect(within(fig).getByText('+12.3 %')).toBeInTheDocument();
      expect(within(fig).getByText('−4.0 %')).toBeInTheDocument();
      expect(within(fig).getByText('0.0 %')).toBeInTheDocument();
    }

    // Positive label sits above its dot (smaller SVG y); negative label sits below its dot (larger SVG y)
    const posDot = within(timeFigure).getByTestId('residual-point-time-o-1').querySelector('circle')!;
    const posLabel = within(timeFigure).getByTestId('residual-label-time-o-1');
    expect(Number(posLabel.getAttribute('y'))).toBeLessThan(Number(posDot.getAttribute('cy')));

    const negDot = within(timeFigure).getByTestId('residual-point-time-o-2').querySelector('circle')!;
    const negLabel = within(timeFigure).getByTestId('residual-label-time-o-2');
    expect(Number(negLabel.getAttribute('y'))).toBeGreaterThan(Number(negDot.getAttribute('cy')));

    // Hovering shows % prediction error in tooltip
    fireEvent.mouseEnter(within(timeFigure).getByTestId('residual-point-time-o-1'));
    expect(within(timeFigure).getByRole('tooltip')).toHaveTextContent('+12.3 %');
  });

  it('widens the y-axis to the next 10 % when a point exceeds ±20 % and omits points with predicted ≤ 0', () => {
    const candidate = makeFittedCandidate([
      makeResidual('o-1', 1, 12.3, 10), // +23.0 % -> widens axis to ±30
      makeResidual('o-2', 4, 8, 10), // −20.0 %
      makeResidual('o-zero', 8, 1, 0), // predicted <= 0 -> omitted
    ]);

    render(
      <ResidualDiagnosticsPlot candidate={candidate} weightingScheme="1/c2" units={units} />,
    );

    const timeFigure = screen.getByRole('figure', { name: /% prediction error vs\. time/i });
    expect(within(timeFigure).getByText('+30%')).toBeInTheDocument();
    expect(within(timeFigure).getByText('−30%')).toBeInTheDocument();
    expect(within(timeFigure).getAllByTestId(/^residual-point-time-/)).toHaveLength(2);
    expect(within(timeFigure).getAllByTestId(/^residual-label-time-/)).toHaveLength(2);
    expect(within(timeFigure).queryByTestId('residual-point-time-o-zero')).not.toBeInTheDocument();
  });
});

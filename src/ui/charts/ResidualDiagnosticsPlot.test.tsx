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

  it('renders both % Prediction Error figures with fixed ±20% ticks and preserves the runs-test badge', () => {
    const candidate = makeFittedCandidate([
      makeResidual('o-1', 1, 11.23, 10),
      makeResidual('o-2', 4, 9.6, 10),
      makeResidual('o-3', 8, 5, 5),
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
    }

    expect(screen.getByTestId('residual-diagnostics-panel')).toHaveTextContent(/runs:/i);
  });

  it('places signed value labels above positive dots and below negative dots', () => {
    const candidate = makeFittedCandidate([
      makeResidual('o-1', 1, 11.23, 10), // +12.3 %
      makeResidual('o-2', 4, 9.6, 10), // −4.0 %
      makeResidual('o-3', 8, 5, 5), // 0.0 %
    ]);

    render(
      <ResidualDiagnosticsPlot candidate={candidate} weightingScheme="1/c2" units={units} />,
    );

    const timeFigure = screen.getByRole('figure', { name: /% prediction error vs\. time/i });
    const posDot = within(timeFigure).getByTestId('residual-point-time-o-1').querySelector('circle')!;
    const posLabel = within(timeFigure).getByTestId('residual-label-time-o-1');
    expect(posLabel).toHaveTextContent('+12.3 %');
    expect(Number(posLabel.getAttribute('y'))).toBeLessThan(Number(posDot.getAttribute('cy')));

    const negDot = within(timeFigure).getByTestId('residual-point-time-o-2').querySelector('circle')!;
    const negLabel = within(timeFigure).getByTestId('residual-label-time-o-2');
    expect(negLabel).toHaveTextContent('−4.0 %');
    expect(Number(negLabel.getAttribute('y'))).toBeGreaterThan(Number(negDot.getAttribute('cy')));

    expect(within(timeFigure).getByTestId('residual-label-time-o-3')).toHaveTextContent('0.0 %');
  });

  it('keeps a negative label at the lower axis boundary inside the plot area above the x-axis ticks', () => {
    const candidate = makeFittedCandidate([
      makeResidual('o-1', 1, 10, 10),
      makeResidual('o-edge', 4, 8, 10), // −20.0 % sits on lower bound of ±20% axis
    ]);

    render(
      <ResidualDiagnosticsPlot candidate={candidate} weightingScheme="1/c2" units={units} />,
    );

    const timeFigure = screen.getByRole('figure', { name: /% prediction error vs\. time/i });
    const edgeDot = within(timeFigure)
      .getByTestId('residual-point-time-o-edge')
      .querySelector('circle')!;
    const edgeLabel = within(timeFigure).getByTestId('residual-label-time-o-edge');
    expect(edgeLabel).toHaveTextContent('−20.0 %');
    expect(Number(edgeLabel.getAttribute('y'))).toBeLessThan(Number(edgeDot.getAttribute('cy')));
  });

  it('shows the formatted % prediction error in the hover tooltip', () => {
    const candidate = makeFittedCandidate([
      makeResidual('o-1', 1, 11.23, 10),
      makeResidual('o-2', 4, 9.6, 10),
    ]);

    render(
      <ResidualDiagnosticsPlot candidate={candidate} weightingScheme="1/c2" units={units} />,
    );

    const timeFigure = screen.getByRole('figure', { name: /% prediction error vs\. time/i });
    fireEvent.mouseEnter(within(timeFigure).getByTestId('residual-point-time-o-1'));
    expect(within(timeFigure).getByRole('tooltip')).toHaveTextContent('+12.3 %');
  });

  it('widens the y-axis to the next 10 % when a point exceeds ±20 %', () => {
    const candidate = makeFittedCandidate([
      makeResidual('o-1', 1, 12.3, 10), // +23.0 % -> ±30%
      makeResidual('o-2', 4, 9.5, 10),
    ]);

    render(
      <ResidualDiagnosticsPlot candidate={candidate} weightingScheme="1/c2" units={units} />,
    );

    const timeFigure = screen.getByRole('figure', { name: /% prediction error vs\. time/i });
    expect(within(timeFigure).getByText('+30%')).toBeInTheDocument();
    expect(within(timeFigure).getByText('−30%')).toBeInTheDocument();
  });

  it('omits points whose predicted concentration is zero or negative', () => {
    const candidate = makeFittedCandidate([
      makeResidual('o-1', 1, 10.5, 10),
      makeResidual('o-2', 4, 9.5, 10),
      makeResidual('o-zero', 8, 1, 0),
    ]);

    render(
      <ResidualDiagnosticsPlot candidate={candidate} weightingScheme="1/c2" units={units} />,
    );

    const timeFigure = screen.getByRole('figure', { name: /% prediction error vs\. time/i });
    expect(within(timeFigure).getAllByTestId(/^residual-point-time-/)).toHaveLength(2);
    expect(within(timeFigure).getAllByTestId(/^residual-label-time-/)).toHaveLength(2);
    expect(within(timeFigure).queryByTestId('residual-point-time-o-zero')).not.toBeInTheDocument();
  });
});

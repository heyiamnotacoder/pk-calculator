import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { identifyLinearIvModels, loadPresetProfile, type ModelCandidateResult } from '../../pk';
import { CompartmentalParametersPanel } from '../workbench/parametersProof/CompartmentalParametersPanel';
import { CompartmentalModelSchematic } from './CompartmentalModelSchematic';

function getFittedCandidate(
  presetId: Parameters<typeof loadPresetProfile>[0],
  modelId: ModelCandidateResult['modelId'],
): ModelCandidateResult {
  const profile = loadPresetProfile(presetId);
  const result = identifyLinearIvModels(profile);
  const candidate = result.candidates.find((c) => c.modelId === modelId);
  if (!candidate || candidate.status !== 'fitted') {
    throw new Error(`Expected fitted candidate ${modelId}`);
  }
  return candidate;
}

describe('CompartmentalModelSchematic & CompartmentalParametersPanel layout (Seam 2)', () => {
  it('renders a 2-Compartment IV Bolus schematic with Central, Peripheral, k12/k21 arrows, and elimination above the numerical table', () => {
    const candidate = getFittedCandidate('2comp-iv-bolus', '2comp-iv-bolus');
    render(
      <CompartmentalParametersPanel
        candidate={candidate}
        weightingScheme="1/c2"
        isManualOverride={false}
        timeUnit="h"
      />,
    );

    const schematic = screen.getByTestId('model-schematic-diagram');
    const table = screen.getByRole('table', { name: /compartmental parameters/i });

    // Schematic must appear visually & in DOM order ABOVE the numerical values table
    expect(
      schematic.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(schematic).toHaveAttribute('data-model-id', '2comp-iv-bolus');
    expect(within(schematic).getByText('Central')).toBeInTheDocument();
    expect(within(schematic).getByText('Peripheral')).toBeInTheDocument();
    expect(within(schematic).getByText(/Vc = 10\s*L/)).toBeInTheDocument();
    expect(within(schematic).getByText(/k₁₂ =/)).toBeInTheDocument();
    expect(within(schematic).getByText(/k₂₁ =/)).toBeInTheDocument();
    expect(within(schematic).getByText(/k₁₀ =/)).toBeInTheDocument();
    expect(within(schematic).getByText(/Vss =/)).toBeInTheDocument();

    // SVG / PNG export actions available for the schematic figure
    expect(
      within(schematic).getByRole('button', { name: /export .* schematic as svg/i }),
    ).toBeInTheDocument();
    expect(
      within(schematic).getByRole('button', { name: /export .* schematic as png/i }),
    ).toBeInTheDocument();
  });

  it('renders a Depot -> Central absorption schematic for 1-Comp Extravascular models with apparent units', () => {
    const candidate = getFittedCandidate('1comp-oral', '1comp-extravascular');
    render(<CompartmentalModelSchematic candidate={candidate} timeUnit="h" />);

    const schematic = screen.getByTestId('model-schematic-diagram');
    expect(schematic).toHaveAttribute('data-model-id', '1comp-extravascular');
    expect(within(schematic).getByText('Depot')).toBeInTheDocument();
    expect(within(schematic).getByText('Central')).toBeInTheDocument();
    expect(within(schematic).getByText(/ka =/)).toBeInTheDocument();
    expect(within(schematic).getByText(/Vd\/F =/)).toBeInTheDocument();
    expect(within(schematic).getByText(/CL\/F =/)).toBeInTheDocument();
  });

  it('renders saturable Michaelis-Menten elimination pathway with Vmax and Km for non-linear models', () => {
    const candidate = getFittedCandidate('1comp-michaelis-menten', '1comp-mm-iv-bolus');
    render(<CompartmentalModelSchematic candidate={candidate} timeUnit="h" />);

    const schematic = screen.getByTestId('model-schematic-diagram');
    expect(schematic).toHaveAttribute('data-model-id', '1comp-mm-iv-bolus');
    expect(within(schematic).getByText(/Vmax·C \/ \(Km \+ C\)/)).toBeInTheDocument();
    expect(within(schematic).getByText(/Vmax =/)).toBeInTheDocument();
    expect(within(schematic).getByText(/Km =/)).toBeInTheDocument();
  });

  it('renders IV Infusion duration Tinf on the zero-order input arrow', () => {
    const candidate = getFittedCandidate('iv-infusion', '1comp-iv-infusion');
    render(<CompartmentalModelSchematic candidate={candidate} timeUnit="h" />);

    const schematic = screen.getByTestId('model-schematic-diagram');
    expect(schematic).toHaveAttribute('data-model-id', '1comp-iv-infusion');
    expect(within(schematic).getByText('IV Infusion')).toBeInTheDocument();
    expect(within(schematic).getByText('Tinf = 2 h')).toBeInTheDocument();
  });
});

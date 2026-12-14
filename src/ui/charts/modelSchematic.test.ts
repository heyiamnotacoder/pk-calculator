import { describe, expect, it } from 'vitest';
import {
  buildSkippedCandidate,
  identifyLinearIvModels,
  loadPresetProfile,
  type ModelCandidateResult,
} from '../../pk';
import { buildModelSchematic } from './modelSchematic';

function getFittedCandidate(
  presetId: Parameters<typeof loadPresetProfile>[0],
  modelId: ModelCandidateResult['modelId'],
  dosingOverride?: Partial<ReturnType<typeof loadPresetProfile>['dosingEvents'][number]>,
): ModelCandidateResult {
  const base = loadPresetProfile(presetId);
  const profile = dosingOverride
    ? {
        ...base,
        dosingEvents: [{ ...base.dosingEvents[0]!, ...dosingOverride }],
      }
    : base;
  const result = identifyLinearIvModels(profile);
  const candidate = result.candidates.find((c) => c.modelId === modelId);
  if (!candidate || candidate.status !== 'fitted') {
    throw new Error(`Expected fitted candidate ${modelId} for preset ${presetId}`);
  }
  return candidate;
}

describe('buildModelSchematic (Seam 1)', () => {
  it('returns null when candidate is null', () => {
    expect(buildModelSchematic(null)).toBeNull();
  });

  it('returns null when candidate is skipped (unfitted)', () => {
    const skipped = buildSkippedCandidate({
      modelId: '2comp-iv-bolus',
      route: 'iv-bolus',
      label: '2-Compartment Linear (IV Bolus)',
      shortLabel: '2-Comp IV Bolus',
      parameterCount: 4,
      skipReason: 'Requires at least 5 positive Observations.',
    });
    expect(buildModelSchematic(skipped)).toBeNull();
  });

  it('maps 1-Comp IV Bolus linear candidate to one-comp-iv bolus topology with Vd, k10, CL, and t1/2', () => {
    const candidate = getFittedCandidate('1comp-iv-bolus', '1comp-iv-bolus');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('one-comp-iv');
    expect(spec!.input.kind).toBe('iv-bolus');
    expect(spec!.central.volume.key).toBe('vd');
    expect(spec!.central.volume.text).toMatch(/Vd = 25\s*L/);
    expect(spec!.peripheral).toBeNull();
    expect(spec!.absorption).toBeNull();
    expect(spec!.elimination.kind).toBe('linear');
    if (spec!.elimination.kind === 'linear') {
      expect(spec!.elimination.rate.text).toMatch(/k₁₀ = 0\.15\s*h⁻¹/);
      expect(spec!.elimination.clearance.text).toMatch(/CL = 3\.75\s*L\/h/);
      expect(spec!.elimination.halfLife?.text).toMatch(/t½ = 4\.621\s*h/);
    }
  });

  it('maps 2-Comp IV Bolus candidate to two-comp-iv topology with Vc, k12, k21, k10, CL, and system summary', () => {
    const candidate = getFittedCandidate('2comp-iv-bolus', '2comp-iv-bolus');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('two-comp-iv');
    expect(spec!.input.kind).toBe('iv-bolus');
    expect(spec!.central.volume.key).toBe('vc');
    expect(spec!.central.volume.text).toMatch(/Vc = 10\s*L/);
    expect(spec!.peripheral).not.toBeNull();
    expect(spec!.peripheral!.volume.key).toBe('v2');
    expect(spec!.peripheral!.volume.text).toContain('V₂ =');
    expect(spec!.peripheral!.clearance.key).toBe('q');
    expect(spec!.peripheral!.clearance.text).toContain('Q =');
    expect(spec!.peripheral!.k12.key).toBe('k12');
    expect(spec!.peripheral!.k12.text).toContain('k₁₂ =');
    expect(spec!.peripheral!.k21.key).toBe('k21');
    expect(spec!.peripheral!.k21.text).toContain('k₂₁ =');
    expect(spec!.elimination.kind).toBe('linear');
    expect(spec!.systemSummary.map((item) => item.key)).toEqual([
      'vss',
      'vd',
      'tHalfAlpha',
      'tHalfBeta',
    ]);
  });

  it('maps 3-Comp IV Bolus candidate to three-comp-iv mammillary topology with Vc, V2, V3, Q2, Q3, k13, k31, and tHalfGamma', () => {
    const candidate = getFittedCandidate('3comp-iv-bolus', '3comp-iv-bolus');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('three-comp-iv');
    expect(spec!.input.kind).toBe('iv-bolus');
    expect(spec!.central.volume.key).toBe('vc');
    expect(spec!.peripheral).not.toBeNull();
    expect(spec!.peripheral!.volume.key).toBe('v2');
    expect(spec!.peripheral!.clearance.key).toBe('q2');
    expect(spec!.deepPeripheral).not.toBeNull();
    expect(spec!.deepPeripheral!.volume.key).toBe('v3');
    expect(spec!.deepPeripheral!.clearance.key).toBe('q3');
    expect(spec!.deepPeripheral!.k13.key).toBe('k13');
    expect(spec!.deepPeripheral!.k31.key).toBe('k31');
    expect(spec!.elimination.kind).toBe('linear');
    if (spec!.elimination.kind === 'linear') {
      expect(spec!.elimination.halfLife?.key).toBe('tHalfGamma');
    }
    expect(spec!.systemSummary.map((item) => item.key)).toEqual([
      'vss',
      'vd',
      'tHalfAlpha',
      'tHalfBeta',
      'tHalfGamma',
    ]);
  });

  it('includes infusion duration Tinf on IV Infusion models', () => {
    const candidate = getFittedCandidate('iv-infusion', '1comp-iv-infusion');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('one-comp-iv');
    expect(spec!.input.kind).toBe('iv-infusion');
    expect(spec!.input.detail).toBe('Tinf = 2 h');
  });

  it('maps 2-Comp IV Infusion candidate to two-comp-iv topology with infusion input', () => {
    const candidate = getFittedCandidate('iv-infusion', '2comp-iv-infusion');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('two-comp-iv');
    expect(spec!.input.kind).toBe('iv-infusion');
    expect(spec!.input.detail).toBe('Tinf = 2 h');
    expect(spec!.peripheral).not.toBeNull();
  });

  it('maps 1-Comp Extravascular candidate to Depot -> Central topology with apparent CL/F and Vd/F when F is unknown', () => {
    const candidate = getFittedCandidate('1comp-oral', '1comp-extravascular');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('one-comp-extravascular');
    expect(spec!.input.kind).toBe('extravascular');
    expect(spec!.input.badge).toBe('D');
    expect(spec!.input.detail).toBe('F unknown');
    expect(spec!.absorption).not.toBeNull();
    expect(spec!.absorption!.rate.text).toContain('ka =');
    expect(spec!.absorption!.halfLife?.text).toContain('t½,a =');
    expect(spec!.central.volume.text).toContain('Vd/F =');
    expect(spec!.elimination.kind).toBe('linear');
    if (spec!.elimination.kind === 'linear') {
      expect(spec!.elimination.rate.text).toContain('ke =');
      expect(spec!.elimination.clearance.text).toContain('CL/F =');
    }
  });

  it('labels Depot input as F · D when bioavailability F is explicitly provided', () => {
    const candidate = getFittedCandidate('1comp-oral', '1comp-extravascular', {
      route: 'extravascular',
      bioavailability: 0.8,
    });
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.input.badge).toBe('F · D');
    expect(spec!.central.volume.symbol).toBe('Vd');
  });

  it('maps 2-Comp Extravascular candidate to Depot -> Central <-> Peripheral topology with apparent Vc/F, V2/F, Q/F, and CL/F', () => {
    const candidate = getFittedCandidate('2comp-oral', '2comp-extravascular');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('two-comp-extravascular');
    expect(spec!.input.kind).toBe('extravascular');
    expect(spec!.absorption).not.toBeNull();
    expect(spec!.absorption!.rate.text).toContain('ka =');
    expect(spec!.central.volume.text).toContain('Vc/F =');
    expect(spec!.peripheral).not.toBeNull();
    expect(spec!.peripheral!.volume.text).toContain('V₂/F =');
    expect(spec!.peripheral!.clearance.text).toContain('Q/F =');
    expect(spec!.elimination.kind).toBe('linear');
    if (spec!.elimination.kind === 'linear') {
      expect(spec!.elimination.clearance.text).toContain('CL/F =');
    }
  });

  it('maps 1-Comp Michaelis-Menten IV Bolus candidate to saturable elimination pathway with Vmax and Km', () => {
    const candidate = getFittedCandidate('1comp-michaelis-menten', '1comp-mm-iv-bolus');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('one-comp-iv');
    expect(spec!.elimination.kind).toBe('michaelis-menten');
    if (spec!.elimination.kind === 'michaelis-menten') {
      expect(spec!.elimination.vmax.text).toContain('Vmax =');
      expect(spec!.elimination.km.text).toContain('Km =');
    }
  });

  it('maps 1-Comp Michaelis-Menten IV Infusion candidate to infusion input with saturable elimination', () => {
    const candidate = getFittedCandidate('iv-infusion', '1comp-mm-iv-infusion');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('one-comp-iv');
    expect(spec!.input.kind).toBe('iv-infusion');
    expect(spec!.elimination.kind).toBe('michaelis-menten');
  });

  it('maps 1-Comp Michaelis-Menten Extravascular candidate to Depot -> Central with saturable elimination', () => {
    const candidate = getFittedCandidate('1comp-oral', '1comp-mm-extravascular');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('one-comp-extravascular');
    expect(spec!.absorption).not.toBeNull();
    expect(spec!.elimination.kind).toBe('michaelis-menten');
  });

  it('maps 1-Comp Extravascular (+t_lag) candidate to Depot -> Central with t_lag annotation', () => {
    const candidate = getFittedCandidate('1comp-oral-tlag', '1comp-extravascular-tlag');
    const spec = buildModelSchematic(candidate, { timeUnit: 'h' });

    expect(spec).not.toBeNull();
    expect(spec!.topology).toBe('one-comp-extravascular');
    expect(spec!.absorption?.lagTime?.key).toBe('tLag');
    expect(spec!.absorption?.lagTime?.text).toMatch(/t_lag = 1\.25\s*h/);
  });

  it('flags highUncertainty on schematic parameter annotations when %CV exceeds 100%', () => {
    const candidate = getFittedCandidate('1comp-iv-bolus', '1comp-iv-bolus');
    const highCvCandidate: ModelCandidateResult = {
      ...candidate,
      parameters: {
        ...candidate.parameters!,
        k10: {
          ...candidate.parameters!.k10,
          cvPercent: 145,
        },
      },
    };
    const spec = buildModelSchematic(highCvCandidate);

    expect(spec!.elimination.kind).toBe('linear');
    if (spec!.elimination.kind === 'linear') {
      expect(spec!.elimination.rate.highUncertainty).toBe(true);
      expect(spec!.elimination.clearance.highUncertainty).toBe(false);
    }
  });
});

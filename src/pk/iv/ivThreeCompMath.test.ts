import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  DEFAULT_BLQ_POLICY,
  deriveThreeCompMacroFromMicro,
  deriveThreeCompMicroFromMacro,
  detectThreeCompIvCollapsedPhase,
  evaluateInfusionBasis,
  identifyModels,
  loadPresetProfile,
  solveMammillaryEigenvalues,
  type ModelCandidateResult,
} from '../index';

function findCandidate(
  candidates: readonly ModelCandidateResult[],
  modelId: ModelCandidateResult['modelId'],
): ModelCandidateResult {
  const match = candidates.find((c) => c.modelId === modelId);
  if (!match) {
    throw new Error(`Expected candidate ${modelId}`);
  }
  return match;
}

const TRUE_3C = {
  doseMg: 400,
  A: 60,
  alpha: 4.0,
  B: 16,
  beta: 0.5,
  C: 4,
  gamma: 0.05,
};

describe('V2.3 3-Compartment Mammillary Algebra, Guardrails & Thresholds (Seam 1)', () => {
  it('round-trips macro-to-micro and micro-to-macro algebra with exact real positive mammillary eigenvalues', () => {
    const micro = deriveThreeCompMicroFromMacro(60, 4.0, 16, 0.5, 4, 0.05);
    expect(micro).not.toBeNull();
    expect(micro!.k21).toBeGreaterThan(micro!.k31);
    expect(micro!.k10).toBeGreaterThan(0);
    expect(micro!.k12).toBeGreaterThan(0);
    expect(micro!.k13).toBeGreaterThan(0);

    const eigenvalues = solveMammillaryEigenvalues(micro!);
    expect(eigenvalues).not.toBeNull();
    expect(eigenvalues![0]).toBeCloseTo(4.0, 10);
    expect(eigenvalues![1]).toBeCloseTo(0.5, 10);
    expect(eigenvalues![2]).toBeCloseTo(0.05, 10);

    const macro = deriveThreeCompMacroFromMicro({
      doseOverVc: 80,
      k10: micro!.k10,
      k12: micro!.k12,
      k21: micro!.k21,
      k13: micro!.k13,
      k31: micro!.k31,
    });
    expect(macro).not.toBeNull();
    expect(macro!.A).toBeCloseTo(60, 10);
    expect(macro!.alpha).toBeCloseTo(4.0, 10);
    expect(macro!.B).toBeCloseTo(16, 10);
    expect(macro!.beta).toBeCloseTo(0.5, 10);
    expect(macro!.C).toBeCloseTo(4, 10);
    expect(macro!.gamma).toBeCloseTo(0.05, 10);
  });

  it('skips 3-Comp IV Bolus with INSUFFICIENT_OBSERVATIONS when fewer than 7 active Observations exist', () => {
    const profile = createBlankProfile({
      id: 'iv3-sparse-bolus',
      subjectId: 'IV3-SPARSE-B',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      blqPolicy: DEFAULT_BLQ_POLICY,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 400 }],
      observations: [0.25, 1, 2, 6, 12, 24].map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration:
            TRUE_3C.A * Math.exp(-TRUE_3C.alpha * t) +
            TRUE_3C.B * Math.exp(-TRUE_3C.beta * t) +
            TRUE_3C.C * Math.exp(-TRUE_3C.gamma * t),
        }),
      ),
    });

    const candidate = findCandidate(identifyModels(profile).candidates, '3comp-iv-bolus');
    expect(candidate.status).toBe('skipped');
    expect(candidate.warnings.some((w) => w.code === 'INSUFFICIENT_OBSERVATIONS')).toBe(true);
  });

  it('skips 3-Comp IV Infusion with INSUFFICIENT_OBSERVATIONS when fewer than 7 active Observations exist', () => {
    const profile = createBlankProfile({
      id: 'iv3-sparse-inf',
      subjectId: 'IV3-SPARSE-I',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      blqPolicy: DEFAULT_BLQ_POLICY,
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: 400, route: 'iv-infusion', infusionDuration: 2 },
      ],
      observations: [0.5, 2, 3, 6, 12, 24].map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration:
            TRUE_3C.A * evaluateInfusionBasis(TRUE_3C.alpha, t, 2) +
            TRUE_3C.B * evaluateInfusionBasis(TRUE_3C.beta, t, 2) +
            TRUE_3C.C * evaluateInfusionBasis(TRUE_3C.gamma, t, 2),
        }),
      ),
    });

    const candidate = findCandidate(identifyModels(profile).candidates, '3comp-iv-infusion');
    expect(candidate.status).toBe('skipped');
    expect(candidate.warnings.some((w) => w.code === 'INSUFFICIENT_OBSERVATIONS')).toBe(true);
  });

  it('flags collapsed α/β rate separation under ADR-0007 guardrails', () => {
    const reason = detectThreeCompIvCollapsedPhase({
      A: 60,
      alpha: 0.6,
      B: 16,
      beta: 0.5,
      C: 4,
      gamma: 0.05,
      effectiveDoseMg: 400,
    });
    expect(reason).toMatch(/α\/β/i);
  });

  it('flags collapsed β/γ rate separation under ADR-0007 guardrails', () => {
    const reason = detectThreeCompIvCollapsedPhase({
      A: 60,
      alpha: 4.0,
      B: 16,
      beta: 0.06,
      C: 4,
      gamma: 0.05,
      effectiveDoseMg: 400,
    });
    expect(reason).toMatch(/β\/γ/i);
  });

  it('flags degenerate minor phase amplitude (< 1% of C0) under ADR-0007 guardrails', () => {
    const reason = detectThreeCompIvCollapsedPhase({
      A: 60,
      alpha: 4.0,
      B: 16,
      beta: 0.5,
      C: 0.2,
      gamma: 0.05,
      effectiveDoseMg: 400,
    });
    expect(reason).toMatch(/degenerate minor exponential amplitude/i);
  });

  it('accepts well-separated positive tri-exponential parameters under ADR-0007 guardrails', () => {
    const reason = detectThreeCompIvCollapsedPhase({
      A: 60,
      alpha: 4.0,
      B: 16,
      beta: 0.5,
      C: 4,
      gamma: 0.05,
      effectiveDoseMg: 400,
    });
    expect(reason).toBeNull();
  });

  it('is bit-identical deterministic across repeated runs on the 3-Comp IV Bolus preset', () => {
    const preset = loadPresetProfile('3comp-iv-bolus');
    const run1 = identifyModels(preset);
    const run2 = identifyModels(preset);
    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
    expect(run1.recommendedModelId).toBe('3comp-iv-bolus');
    expect(run1.feathering.status).toBe('valid-3comp');
  });

  it('hides inapplicable 3-Comp parameter keys on 1-Comp and 2-Comp IV Bolus candidates', () => {
    const result = identifyModels(loadPresetProfile('3comp-iv-bolus'));
    const oneComp = findCandidate(result.candidates, '1comp-iv-bolus');
    const twoComp = findCandidate(result.candidates, '2comp-iv-bolus');
    const threeCompKeys = ['C', 'gamma', 'k13', 'k31', 'q2', 'q3', 'v3', 'tHalfGamma'] as const;

    for (const key of threeCompKeys) {
      expect(oneComp.parameters![key].display).toBeNull();
      expect(twoComp.parameters![key].display).toBeNull();
    }
  });
});

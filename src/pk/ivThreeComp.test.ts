import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid, findStep } from './derivationTraceTestUtils';
import {
  createBlankProfile,
  createObservation,
  DEFAULT_BLQ_POLICY,
  deriveThreeCompMacroFromMicro,
  deriveThreeCompMicroFromMacro,
  detectThreeCompIvCollapsedPhase,
  evaluateInfusionBasis,
  extractLinkedLinearParameters,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
  solveMammillaryEigenvalues,
  solveTargetCssAvg,
  type ConcentrationTimeProfile,
  type ModelCandidateResult,
} from './index';

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

/** Deterministic Mulberry32 PRNG + Box-Muller for reproducible 5% CV synthetic profiles. */
function buildDeterministicNoiseMultipliers(count: number, cvFraction: number, seed: number): number[] {
  let state = seed >>> 0;
  const nextUniform = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const u1 = Math.max(nextUniform(), 1e-7);
    const u2 = nextUniform();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    // Clamp to +/- 1.8 sigma so synthetic 5% CV noise reflects realistic analytical assay error
    const clampedZ = Math.max(-1.8, Math.min(1.8, z));
    out.push(1 + cvFraction * clampedZ);
  }
  return out;
}

function buildBolusProfile(args: {
  readonly id: string;
  readonly doseMg: number;
  readonly times: readonly number[];
  readonly evalConc: (t: number) => number;
  readonly noiseMultipliers?: readonly number[];
}): ConcentrationTimeProfile {
  return createBlankProfile({
    id: args.id,
    subjectId: args.id.toUpperCase(),
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    blqPolicy: DEFAULT_BLQ_POLICY,
    dosingEvents: [{ id: 'dose-1', time: 0, amount: args.doseMg }],
    observations: args.times.map((t, i) => {
      const c = args.evalConc(t) * (args.noiseMultipliers?.[i] ?? 1);
      return createObservation({ id: `obs-${i + 1}`, time: t, concentration: c });
    }),
  });
}

function buildInfusionProfile(args: {
  readonly id: string;
  readonly doseMg: number;
  readonly tInfHours: number;
  readonly provideRouteAndTinf: boolean;
  readonly times: readonly number[];
  readonly evalConc: (t: number) => number;
  readonly noiseMultipliers?: readonly number[];
}): ConcentrationTimeProfile {
  return createBlankProfile({
    id: args.id,
    subjectId: args.id.toUpperCase(),
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    blqPolicy: DEFAULT_BLQ_POLICY,
    dosingEvents: [
      args.provideRouteAndTinf
        ? {
            id: 'dose-1',
            time: 0,
            amount: args.doseMg,
            route: 'iv-infusion',
            infusionDuration: args.tInfHours,
          }
        : { id: 'dose-1', time: 0, amount: args.doseMg },
    ],
    observations: args.times.map((t, i) => {
      const c = args.evalConc(t) * (args.noiseMultipliers?.[i] ?? 1);
      return createObservation({ id: `obs-${i + 1}`, time: t, concentration: c });
    }),
  });
}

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

// Reference tri-exponential IV parameters (fentanyl/propofol-like deep peripheral compartment)
const TRUE_3C = {
  doseMg: 400,
  A: 60,
  alpha: 4.0,
  B: 16,
  beta: 0.5,
  C: 4,
  gamma: 0.05,
};
const TRUE_3C_MICRO = deriveThreeCompMicroFromMacro(
  TRUE_3C.A,
  TRUE_3C.alpha,
  TRUE_3C.B,
  TRUE_3C.beta,
  TRUE_3C.C,
  TRUE_3C.gamma,
)!;
const TRUE_3C_VC = TRUE_3C.doseMg / (TRUE_3C.A + TRUE_3C.B + TRUE_3C.C);
const TRUE_3C_CL =
  TRUE_3C.doseMg / (TRUE_3C.A / TRUE_3C.alpha + TRUE_3C.B / TRUE_3C.beta + TRUE_3C.C / TRUE_3C.gamma);
const TRUE_3C_Q2 = TRUE_3C_VC * TRUE_3C_MICRO.k12;
const TRUE_3C_V2 = TRUE_3C_VC * (TRUE_3C_MICRO.k12 / TRUE_3C_MICRO.k21);
const TRUE_3C_Q3 = TRUE_3C_VC * TRUE_3C_MICRO.k13;
const TRUE_3C_V3 = TRUE_3C_VC * (TRUE_3C_MICRO.k13 / TRUE_3C_MICRO.k31);
const TRUE_3C_VD_GAMMA = TRUE_3C_CL / TRUE_3C.gamma;
const TRUE_3C_VSS = TRUE_3C_VC + TRUE_3C_V2 + TRUE_3C_V3;

const BOLUS_TIMES = [
  0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 18, 24, 36, 48,
] as const;

const INFUSION_TIMES = [
  0.25, 0.5, 1, 1.5, 2, 2.1, 2.25, 2.5, 3, 4, 5, 6, 8, 12, 18, 24, 36, 48,
] as const;

describe('V2.3 3-Compartment Linear Structural Models — IV Bolus & IV Infusion (Seam 1)', () => {
  it('round-trips mammillary micro-to-macro and macro-to-micro algebra with positive real eigenvalues', () => {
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

  it('skips 3-Comp IV Bolus and 3-Comp IV Infusion cleanly with INSUFFICIENT_OBSERVATIONS when n < 7', () => {
    const bolus6 = buildBolusProfile({
      id: 'iv3-sparse-bolus',
      doseMg: 400,
      times: [0.25, 1, 2, 6, 12, 24],
      evalConc: (t) =>
        TRUE_3C.A * Math.exp(-TRUE_3C.alpha * t) +
        TRUE_3C.B * Math.exp(-TRUE_3C.beta * t) +
        TRUE_3C.C * Math.exp(-TRUE_3C.gamma * t),
    });
    const bolusRes = identifyModels(bolus6);
    const bolus3c = findCandidate(bolusRes.candidates, '3comp-iv-bolus');
    expect(bolus3c.status).toBe('skipped');
    expect(bolus3c.warnings.some((w) => w.code === 'INSUFFICIENT_OBSERVATIONS')).toBe(true);

    const inf6 = buildInfusionProfile({
      id: 'iv3-sparse-inf',
      doseMg: 400,
      tInfHours: 2,
      provideRouteAndTinf: true,
      times: [0.5, 2, 3, 6, 12, 24],
      evalConc: (t) =>
        TRUE_3C.A * evaluateInfusionBasis(TRUE_3C.alpha, t, 2) +
        TRUE_3C.B * evaluateInfusionBasis(TRUE_3C.beta, t, 2) +
        TRUE_3C.C * evaluateInfusionBasis(TRUE_3C.gamma, t, 2),
    });
    const infRes = identifyModels(inf6);
    const inf3c = findCandidate(infRes.candidates, '3comp-iv-infusion');
    expect(inf3c.status).toBe('skipped');
    expect(inf3c.warnings.some((w) => w.code === 'INSUFFICIENT_OBSERVATIONS')).toBe(true);
  });

  it('recovers all 3-Comp IV Bolus parameters within < 1% error on noiseless synthetic data, peels γ → β → α, and wins AICc over 2-Comp IV', () => {
    const profile = buildBolusProfile({
      id: 'iv3-bolus-clean',
      doseMg: TRUE_3C.doseMg,
      times: BOLUS_TIMES,
      evalConc: (t) =>
        TRUE_3C.A * Math.exp(-TRUE_3C.alpha * t) +
        TRUE_3C.B * Math.exp(-TRUE_3C.beta * t) +
        TRUE_3C.C * Math.exp(-TRUE_3C.gamma * t),
    });

    const result = identifyModels(profile);
    expect(result.feathering.status).toBe('valid-3comp');
    expect(result.feathering.terminalLineBase).not.toBeNull();
    expect(result.feathering.intermediateLineBase).not.toBeNull();
    expect(result.feathering.distributionLineBase).not.toBeNull();
    expect(result.recommendedModelId).toBe('3comp-iv-bolus');

    const c3 = findCandidate(result.candidates, '3comp-iv-bolus');
    const c2 = findCandidate(result.candidates, '2comp-iv-bolus');
    expect(c3.status).toBe('fitted');
    expect(c3.identifiable).toBe(true);
    expect(c3.metrics!.aicc!).toBeLessThan(c2.metrics!.aicc! - 50);

    const p = c3.parameters!;
    expect(relativeErrorPct(p.A.display, TRUE_3C.A)).toBeLessThan(1);
    expect(relativeErrorPct(p.alpha.display, TRUE_3C.alpha)).toBeLessThan(1);
    expect(relativeErrorPct(p.B.display, TRUE_3C.B)).toBeLessThan(1);
    expect(relativeErrorPct(p.beta.display, TRUE_3C.beta)).toBeLessThan(1);
    expect(relativeErrorPct(p.C.display, TRUE_3C.C)).toBeLessThan(1);
    expect(relativeErrorPct(p.gamma.display, TRUE_3C.gamma)).toBeLessThan(1);
    expect(relativeErrorPct(p.k10.display, TRUE_3C_MICRO.k10)).toBeLessThan(1);
    expect(relativeErrorPct(p.k12.display, TRUE_3C_MICRO.k12)).toBeLessThan(1);
    expect(relativeErrorPct(p.k21.display, TRUE_3C_MICRO.k21)).toBeLessThan(1);
    expect(relativeErrorPct(p.k13.display, TRUE_3C_MICRO.k13)).toBeLessThan(1);
    expect(relativeErrorPct(p.k31.display, TRUE_3C_MICRO.k31)).toBeLessThan(1);
    expect(relativeErrorPct(p.cl.display, TRUE_3C_CL)).toBeLessThan(1);
    expect(relativeErrorPct(p.vc.display, TRUE_3C_VC)).toBeLessThan(1);
    expect(relativeErrorPct(p.v2.display, TRUE_3C_V2)).toBeLessThan(1);
    expect(relativeErrorPct(p.v3.display, TRUE_3C_V3)).toBeLessThan(1);
    expect(relativeErrorPct(p.q2.display, TRUE_3C_Q2)).toBeLessThan(1);
    expect(relativeErrorPct(p.q3.display, TRUE_3C_Q3)).toBeLessThan(1);
    expect(relativeErrorPct(p.vd.display, TRUE_3C_VD_GAMMA)).toBeLessThan(1);
    expect(relativeErrorPct(p.vss.display, TRUE_3C_VSS)).toBeLessThan(1);
    expect(relativeErrorPct(p.tHalfAlpha.display, Math.LN2 / TRUE_3C.alpha)).toBeLessThan(1);
    expect(relativeErrorPct(p.tHalfBeta.display, Math.LN2 / TRUE_3C.beta)).toBeLessThan(1);
    expect(relativeErrorPct(p.tHalfGamma.display, Math.LN2 / TRUE_3C.gamma)).toBeLessThan(1);

    // Delta-method SE, %CV, 95% CI populated and finite; inapplicable 2-comp q hidden
    expect(p.C.seDisplay).not.toBeNull();
    expect(p.gamma.cvPercent).not.toBeNull();
    expect(p.k13.ci95Display).not.toBeNull();
    expect(p.v3.ci95Display).not.toBeNull();
    expect(p.q3.ci95Display).not.toBeNull();
    expect(p.tHalfGamma.ci95Display).not.toBeNull();
    expect(p.q.display).toBeNull();
  });

  it('recovers all 3-Comp IV Infusion parameters within < 1% error on noiseless synthetic data (both known and auto-estimated T_inf) and wins AICc over 2-Comp IV', () => {
    const tInf = 2.0;
    const evalInf = (t: number) =>
      TRUE_3C.A * evaluateInfusionBasis(TRUE_3C.alpha, t, tInf) +
      TRUE_3C.B * evaluateInfusionBasis(TRUE_3C.beta, t, tInf) +
      TRUE_3C.C * evaluateInfusionBasis(TRUE_3C.gamma, t, tInf);

    const knownProfile = buildInfusionProfile({
      id: 'iv3-inf-known',
      doseMg: TRUE_3C.doseMg,
      tInfHours: tInf,
      provideRouteAndTinf: true,
      times: INFUSION_TIMES,
      evalConc: evalInf,
    });
    const knownRes = identifyModels(knownProfile);
    expect(knownRes.feathering.status).toBe('valid-3comp');
    expect(knownRes.recommendedModelId).toBe('3comp-iv-infusion');

    const c3Known = findCandidate(knownRes.candidates, '3comp-iv-infusion');
    const c2Known = findCandidate(knownRes.candidates, '2comp-iv-infusion');
    expect(c3Known.identifiable).toBe(true);
    expect(c3Known.metrics!.aicc!).toBeLessThan(c2Known.metrics!.aicc! - 50);
    expect(relativeErrorPct(c3Known.parameters!.A.display, TRUE_3C.A)).toBeLessThan(1);
    expect(relativeErrorPct(c3Known.parameters!.alpha.display, TRUE_3C.alpha)).toBeLessThan(1);
    expect(relativeErrorPct(c3Known.parameters!.B.display, TRUE_3C.B)).toBeLessThan(1);
    expect(relativeErrorPct(c3Known.parameters!.beta.display, TRUE_3C.beta)).toBeLessThan(1);
    expect(relativeErrorPct(c3Known.parameters!.C.display, TRUE_3C.C)).toBeLessThan(1);
    expect(relativeErrorPct(c3Known.parameters!.gamma.display, TRUE_3C.gamma)).toBeLessThan(1);
    expect(relativeErrorPct(c3Known.parameters!.cl.display, TRUE_3C_CL)).toBeLessThan(1);
    expect(relativeErrorPct(c3Known.parameters!.v3.display, TRUE_3C_V3)).toBeLessThan(1);
    expect(relativeErrorPct(c3Known.parameters!.q3.display, TRUE_3C_Q3)).toBeLessThan(1);
    expect(relativeErrorPct(c3Known.parameters!.vss.display, TRUE_3C_VSS)).toBeLessThan(1);

    // Unbiased auto-route + auto-T_inf identification
    const autoProfile = buildInfusionProfile({
      id: 'iv3-inf-auto',
      doseMg: TRUE_3C.doseMg,
      tInfHours: tInf,
      provideRouteAndTinf: false,
      times: INFUSION_TIMES,
      evalConc: evalInf,
    });
    const autoRes = identifyModels(autoProfile);
    expect(autoRes.routeInference.effectiveInfusionDurationBase).toBeCloseTo(tInf, 3);
    expect(autoRes.recommendedModelId).toBe('3comp-iv-infusion');
  });

  it('recovers stable, identifiable parameters on 5% CV noisy synthetic 3-Comp IV Bolus and IV Infusion profiles', () => {
    const bolusNoise = buildDeterministicNoiseMultipliers(BOLUS_TIMES.length, 0.05, 40401);
    const noisyBolus = buildBolusProfile({
      id: 'iv3-bolus-noisy',
      doseMg: TRUE_3C.doseMg,
      times: BOLUS_TIMES,
      evalConc: (t) =>
        TRUE_3C.A * Math.exp(-TRUE_3C.alpha * t) +
        TRUE_3C.B * Math.exp(-TRUE_3C.beta * t) +
        TRUE_3C.C * Math.exp(-TRUE_3C.gamma * t),
      noiseMultipliers: bolusNoise,
    });
    const bolusRes = identifyModels(noisyBolus);
    expect(bolusRes.recommendedModelId).toBe('3comp-iv-bolus');
    const c3b = findCandidate(bolusRes.candidates, '3comp-iv-bolus');
    expect(c3b.identifiable).toBe(true);
    expect(relativeErrorPct(c3b.parameters!.cl.display, TRUE_3C_CL)).toBeLessThan(10);
    expect(relativeErrorPct(c3b.parameters!.gamma.display, TRUE_3C.gamma)).toBeLessThan(15);
    expect(relativeErrorPct(c3b.parameters!.vss.display, TRUE_3C_VSS)).toBeLessThan(15);

    const infNoise = buildDeterministicNoiseMultipliers(INFUSION_TIMES.length, 0.05, 40402);
    const noisyInf = buildInfusionProfile({
      id: 'iv3-inf-noisy',
      doseMg: TRUE_3C.doseMg,
      tInfHours: 2.0,
      provideRouteAndTinf: true,
      times: INFUSION_TIMES,
      evalConc: (t) =>
        TRUE_3C.A * evaluateInfusionBasis(TRUE_3C.alpha, t, 2.0) +
        TRUE_3C.B * evaluateInfusionBasis(TRUE_3C.beta, t, 2.0) +
        TRUE_3C.C * evaluateInfusionBasis(TRUE_3C.gamma, t, 2.0),
      noiseMultipliers: infNoise,
    });
    const infRes = identifyModels(noisyInf);
    expect(infRes.recommendedModelId).toBe('3comp-iv-infusion');
    const c3i = findCandidate(infRes.candidates, '3comp-iv-infusion');
    expect(c3i.identifiable).toBe(true);
    expect(relativeErrorPct(c3i.parameters!.cl.display, TRUE_3C_CL)).toBeLessThan(10);
    expect(relativeErrorPct(c3i.parameters!.gamma.display, TRUE_3C.gamma)).toBeLessThan(15);
  });

  it('produces zero false wins on true 2-Comp IV Bolus and IV Infusion profiles (noiseless and 5% CV noisy)', () => {
    // Built-in 2-Comp IV Bolus preset must keep 2-Comp as winner and valid-2comp Feathering
    const preset2c = identifyModels(loadPresetProfile('2comp-iv-bolus'));
    expect(preset2c.recommendedModelId).toBe('2comp-iv-bolus');
    expect(preset2c.feathering.status).toBe('valid-2comp');

    // Noisy 2-Comp IV Bolus (5% CV)
    const twoCompTimes = [0.1, 0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
    const noiseB = buildDeterministicNoiseMultipliers(twoCompTimes.length, 0.05, 20201);
    const noisy2cBolus = buildBolusProfile({
      id: 'iv2-bolus-noisy',
      doseMg: 500,
      times: twoCompTimes,
      evalConc: (t) => 40 * Math.exp(-1.5 * t) + 10 * Math.exp(-0.12 * t),
      noiseMultipliers: noiseB,
    });
    expect(identifyModels(noisy2cBolus).recommendedModelId).toBe('2comp-iv-bolus');

    // Noiseless & 5% CV noisy 2-Comp IV Infusion
    const twoCompInfTimes = [0.25, 0.5, 1, 1.5, 2, 2.25, 2.5, 3, 4, 6, 8, 12, 16, 24];
    const clean2cInf = buildInfusionProfile({
      id: 'iv2-inf-clean',
      doseMg: 500,
      tInfHours: 2.0,
      provideRouteAndTinf: true,
      times: twoCompInfTimes,
      evalConc: (t) =>
        40 * evaluateInfusionBasis(1.5, t, 2.0) + 10 * evaluateInfusionBasis(0.12, t, 2.0),
    });
    const clean2cInfRes = identifyModels(clean2cInf);
    expect(clean2cInfRes.recommendedModelId).toBe('2comp-iv-infusion');
    expect(clean2cInfRes.feathering.status).toBe('valid-2comp');

    const noiseI = buildDeterministicNoiseMultipliers(twoCompInfTimes.length, 0.05, 20202);
    const noisy2cInf = buildInfusionProfile({
      id: 'iv2-inf-noisy',
      doseMg: 500,
      tInfHours: 2.0,
      provideRouteAndTinf: true,
      times: twoCompInfTimes,
      evalConc: (t) =>
        40 * evaluateInfusionBasis(1.5, t, 2.0) + 10 * evaluateInfusionBasis(0.12, t, 2.0),
      noiseMultipliers: noiseI,
    });
    expect(identifyModels(noisy2cInf).recommendedModelId).toBe('2comp-iv-infusion');
  });

  it('enforces ADR-0007 identifiability guardrails for collapsed rate ratios and degenerate amplitudes', () => {
    expect(
      detectThreeCompIvCollapsedPhase({
        A: 60,
        alpha: 0.6,
        B: 16,
        beta: 0.5,
        C: 4,
        gamma: 0.05,
        effectiveDoseMg: 400,
      }),
    ).toMatch(/α\/β/i);

    expect(
      detectThreeCompIvCollapsedPhase({
        A: 60,
        alpha: 4.0,
        B: 16,
        beta: 0.06,
        C: 4,
        gamma: 0.05,
        effectiveDoseMg: 400,
      }),
    ).toMatch(/β\/γ/i);

    expect(
      detectThreeCompIvCollapsedPhase({
        A: 60,
        alpha: 4.0,
        B: 16,
        beta: 0.5,
        C: 0.2,
        gamma: 0.05,
        effectiveDoseMg: 400,
      }),
    ).toMatch(/degenerate minor exponential amplitude/i);

    expect(
      detectThreeCompIvCollapsedPhase({
        A: 60,
        alpha: 4.0,
        B: 16,
        beta: 0.5,
        C: 4,
        gamma: 0.05,
        effectiveDoseMg: 400,
      }),
    ).toBeNull();
  });

  it('is bit-identical deterministic across repeated runs and hides inapplicable 3-Comp rows on 1- and 2-Comp models', () => {
    const preset = loadPresetProfile('3comp-iv-bolus');
    const run1 = identifyModels(preset);
    const run2 = identifyModels(preset);
    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
    expect(run1.recommendedModelId).toBe('3comp-iv-bolus');
    expect(run1.feathering.status).toBe('valid-3comp');

    const oneComp = findCandidate(run1.candidates, '1comp-iv-bolus');
    const twoComp = findCandidate(run1.candidates, '2comp-iv-bolus');
    const threeCompKeys = ['C', 'gamma', 'k13', 'k31', 'q2', 'q3', 'v3', 'tHalfGamma'] as const;
    for (const key of threeCompKeys) {
      expect(oneComp.parameters![key].display).toBeNull();
      expect(twoComp.parameters![key].display).toBeNull();
    }
  });

  it('links fitted 3-Comp IV models into Clinical Dosing using CL, Vd,γ, and t½,γ with an explicit approximation notice', () => {
    const profile = loadPresetProfile('3comp-iv-bolus');
    const modeling = identifyModels(profile);
    const active = selectActiveModelCandidate(modeling, null);

    const extracted = extractLinkedLinearParameters(profile, active);
    expect(extracted.status).toBe('ready');
    expect(extracted.params!.approximatedFromMultiComp).toBe(true);
    expect(extracted.params!.notes.some((n) => n.code === 'THREE_COMP_APPROXIMATION')).toBe(true);
    expect(relativeErrorPct(extracted.params!.clBase, TRUE_3C_CL)).toBeLessThan(1);
    expect(relativeErrorPct(extracted.params!.vdBase, TRUE_3C_VD_GAMMA)).toBeLessThan(1);
    expect(relativeErrorPct(extracted.params!.tHalfBase, Math.LN2 / TRUE_3C.gamma)).toBeLessThan(1);

    const dosing = solveTargetCssAvg(extracted.params!, {
      targetCssDisplay: 2,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: true,
    });
    expect(dosing.status).toBe('ok');
    expect(dosing.warnings.some((w) => w.code === 'THREE_COMP_APPROXIMATION')).toBe(true);
    expect(relativeErrorPct(dosing.maintenanceDose?.display, 2 * TRUE_3C_CL * 12)).toBeLessThan(1);
  });

  it('emits strictly valid KaTeX Derivation Traces for 3-Comp IV Bolus, 3-Comp IV Infusion, and Double Feathering', () => {
    const bolusRes = identifyModels(loadPresetProfile('3comp-iv-bolus'));
    assertAllLatexStrictlyValid(bolusRes.feathering.derivationTrace);
    expect(findStep(bolusRes.feathering.derivationTrace, 'feathering-intermediate-regression')).toBeDefined();
    expect(findStep(bolusRes.feathering.derivationTrace, 'feathering-second-peel')).toBeDefined();

    const bolus3c = findCandidate(bolusRes.candidates, '3comp-iv-bolus');
    assertAllLatexStrictlyValid(bolus3c.derivationTrace);
    expect(findStep(bolus3c.derivationTrace, 'comp-model-equation').symbolicLatex).toContain('\\gamma');
    expect(findStep(bolus3c.derivationTrace, 'comp-micro-rates').symbolicLatex).toContain('k_{13}');
    expect(findStep(bolus3c.derivationTrace, 'comp-physiological-params').symbolicLatex).toContain('V_{d,\\gamma}');

    const infProfile = buildInfusionProfile({
      id: 'iv3-inf-trace',
      doseMg: TRUE_3C.doseMg,
      tInfHours: 2.0,
      provideRouteAndTinf: true,
      times: INFUSION_TIMES,
      evalConc: (t) =>
        TRUE_3C.A * evaluateInfusionBasis(TRUE_3C.alpha, t, 2.0) +
        TRUE_3C.B * evaluateInfusionBasis(TRUE_3C.beta, t, 2.0) +
        TRUE_3C.C * evaluateInfusionBasis(TRUE_3C.gamma, t, 2.0),
    });
    const infRes = identifyModels(infProfile);
    assertAllLatexStrictlyValid(infRes.feathering.derivationTrace);
    const inf3c = findCandidate(infRes.candidates, '3comp-iv-infusion');
    assertAllLatexStrictlyValid(inf3c.derivationTrace);
    expect(findStep(inf3c.derivationTrace, 'comp-model-equation').symbolicLatex).toContain('T_{\\text{inf}}');
  });
});

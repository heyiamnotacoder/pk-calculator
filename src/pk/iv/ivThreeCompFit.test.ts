import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid, findStep } from '../derivationTraceTestUtils';
import {
  createBlankProfile,
  createObservation,
  DEFAULT_BLQ_POLICY,
  deriveThreeCompMicroFromMacro,
  evaluateInfusionBasis,
  extractLinkedLinearParameters,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
  solveTargetCssAvg,
  type ConcentrationTimeProfile,
  type ModelCandidateResult,
  getTerminalApproximationPk,
} from '../index';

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
    out.push(1 + cvFraction * Math.max(-1.8, Math.min(1.8, z)));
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
    observations: args.times.map((t, i) =>
      createObservation({
        id: `obs-${i + 1}`,
        time: t,
        concentration: args.evalConc(t) * (args.noiseMultipliers?.[i] ?? 1),
      }),
    ),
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
    observations: args.times.map((t, i) =>
      createObservation({
        id: `obs-${i + 1}`,
        time: t,
        concentration: args.evalConc(t) * (args.noiseMultipliers?.[i] ?? 1),
      }),
    ),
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
const eval3cBolus = (t: number) =>
  TRUE_3C.A * Math.exp(-TRUE_3C.alpha * t) +
  TRUE_3C.B * Math.exp(-TRUE_3C.beta * t) +
  TRUE_3C.C * Math.exp(-TRUE_3C.gamma * t);
const eval3cInfusion = (t: number) =>
  TRUE_3C.A * evaluateInfusionBasis(TRUE_3C.alpha, t, 2.0) +
  TRUE_3C.B * evaluateInfusionBasis(TRUE_3C.beta, t, 2.0) +
  TRUE_3C.C * evaluateInfusionBasis(TRUE_3C.gamma, t, 2.0);

describe('V2.3 3-Compartment IV Fitting, Identification, Dosing & Derivation Traces (Seam 1)', () => {
  it('recovers all 3-Comp IV Bolus macro, micro, physiological, and half-life parameters within < 1% error on noiseless data', () => {
    const profile = buildBolusProfile({
      id: 'iv3-bolus-clean',
      doseMg: TRUE_3C.doseMg,
      times: BOLUS_TIMES,
      evalConc: eval3cBolus,
    });
    const result = identifyModels(profile);
    expect(result.feathering.status).toBe('valid-3comp');
    expect(result.recommendedModelId).toBe('3comp-iv-bolus');

    const c3 = findCandidate(result.candidates, '3comp-iv-bolus');
    const c2 = findCandidate(result.candidates, '2comp-iv-bolus');
    expect(c3.identifiable).toBe(true);
    expect(c3.metrics!.aicc!).toBeLessThan(c2.metrics!.aicc! - 50);

    const p = c3.parameters!;
    const expectedEntries: readonly [number | null, number][] = [
      [p.A.display, TRUE_3C.A],
      [p.alpha.display, TRUE_3C.alpha],
      [p.B.display, TRUE_3C.B],
      [p.beta.display, TRUE_3C.beta],
      [p.C.display, TRUE_3C.C],
      [p.gamma.display, TRUE_3C.gamma],
      [p.k10.display, TRUE_3C_MICRO.k10],
      [p.k12.display, TRUE_3C_MICRO.k12],
      [p.k21.display, TRUE_3C_MICRO.k21],
      [p.k13.display, TRUE_3C_MICRO.k13],
      [p.k31.display, TRUE_3C_MICRO.k31],
      [p.cl.display, TRUE_3C_CL],
      [p.vc.display, TRUE_3C_VC],
      [p.v2.display, TRUE_3C_V2],
      [p.v3.display, TRUE_3C_V3],
      [p.q2.display, TRUE_3C_Q2],
      [p.q3.display, TRUE_3C_Q3],
      [p.vd.display, TRUE_3C_VD_GAMMA],
      [p.vss.display, TRUE_3C_VSS],
      [p.tHalfAlpha.display, Math.LN2 / TRUE_3C.alpha],
      [p.tHalfBeta.display, Math.LN2 / TRUE_3C.beta],
      [p.tHalfGamma.display, Math.LN2 / TRUE_3C.gamma],
    ];
    for (const [actual, expected] of expectedEntries) {
      expect(relativeErrorPct(actual, expected)).toBeLessThan(1);
    }
    expect(p.C.seDisplay).not.toBeNull();
    expect(p.v3.ci95Display).not.toBeNull();
    expect(p.q3.ci95Display).not.toBeNull();
    expect(p.tHalfGamma.ci95Display).not.toBeNull();
    expect(p.q.display).toBeNull();
  });

  it('recovers all 3-Comp IV Infusion parameters within < 1% error with known T_inf and wins AICc over 2-Comp IV', () => {
    const profile = buildInfusionProfile({
      id: 'iv3-inf-known',
      doseMg: TRUE_3C.doseMg,
      tInfHours: 2.0,
      provideRouteAndTinf: true,
      times: INFUSION_TIMES,
      evalConc: eval3cInfusion,
    });
    const result = identifyModels(profile);
    expect(result.feathering.status).toBe('valid-3comp');
    expect(result.recommendedModelId).toBe('3comp-iv-infusion');

    const c3 = findCandidate(result.candidates, '3comp-iv-infusion');
    const c2 = findCandidate(result.candidates, '2comp-iv-infusion');
    expect(c3.identifiable).toBe(true);
    expect(c3.metrics!.aicc!).toBeLessThan(c2.metrics!.aicc! - 50);
    expect(relativeErrorPct(c3.parameters!.A.display, TRUE_3C.A)).toBeLessThan(1);
    expect(relativeErrorPct(c3.parameters!.B.display, TRUE_3C.B)).toBeLessThan(1);
    expect(relativeErrorPct(c3.parameters!.C.display, TRUE_3C.C)).toBeLessThan(1);
    expect(relativeErrorPct(c3.parameters!.gamma.display, TRUE_3C.gamma)).toBeLessThan(1);
    expect(relativeErrorPct(c3.parameters!.cl.display, TRUE_3C_CL)).toBeLessThan(1);
    expect(relativeErrorPct(c3.parameters!.v3.display, TRUE_3C_V3)).toBeLessThan(1);
    expect(relativeErrorPct(c3.parameters!.q3.display, TRUE_3C_Q3)).toBeLessThan(1);
    expect(relativeErrorPct(c3.parameters!.vss.display, TRUE_3C_VSS)).toBeLessThan(1);
  });

  it('auto-estimates T_inf and identifies 3-Comp IV Infusion on unbiased infusion data', () => {
    const profile = buildInfusionProfile({
      id: 'iv3-inf-auto',
      doseMg: TRUE_3C.doseMg,
      tInfHours: 2.0,
      provideRouteAndTinf: false,
      times: INFUSION_TIMES,
      evalConc: eval3cInfusion,
    });
    const result = identifyModels(profile);
    expect(result.routeInference.effectiveInfusionDurationBase).toBeCloseTo(2.0, 3);
    expect(result.recommendedModelId).toBe('3comp-iv-infusion');
  });

  it('achieves stable, identifiable recovery on a 5% CV noisy 3-Comp IV Bolus profile', () => {
    const profile = buildBolusProfile({
      id: 'iv3-bolus-noisy',
      doseMg: TRUE_3C.doseMg,
      times: BOLUS_TIMES,
      evalConc: eval3cBolus,
      noiseMultipliers: buildDeterministicNoiseMultipliers(BOLUS_TIMES.length, 0.05, 40401),
    });
    const result = identifyModels(profile);
    expect(result.recommendedModelId).toBe('3comp-iv-bolus');
    const c3 = findCandidate(result.candidates, '3comp-iv-bolus');
    expect(c3.identifiable).toBe(true);
    expect(relativeErrorPct(c3.parameters!.cl.display, TRUE_3C_CL)).toBeLessThan(10);
    expect(relativeErrorPct(c3.parameters!.gamma.display, TRUE_3C.gamma)).toBeLessThan(15);
    expect(relativeErrorPct(c3.parameters!.vss.display, TRUE_3C_VSS)).toBeLessThan(15);
  });

  it('achieves stable, identifiable recovery on a 5% CV noisy 3-Comp IV Infusion profile', () => {
    const profile = buildInfusionProfile({
      id: 'iv3-inf-noisy',
      doseMg: TRUE_3C.doseMg,
      tInfHours: 2.0,
      provideRouteAndTinf: true,
      times: INFUSION_TIMES,
      evalConc: eval3cInfusion,
      noiseMultipliers: buildDeterministicNoiseMultipliers(INFUSION_TIMES.length, 0.05, 40402),
    });
    const result = identifyModels(profile);
    expect(result.recommendedModelId).toBe('3comp-iv-infusion');
    const c3 = findCandidate(result.candidates, '3comp-iv-infusion');
    expect(c3.identifiable).toBe(true);
    expect(relativeErrorPct(c3.parameters!.cl.display, TRUE_3C_CL)).toBeLessThan(10);
    expect(relativeErrorPct(c3.parameters!.gamma.display, TRUE_3C.gamma)).toBeLessThan(15);
  });

  it('produces zero false wins on the noiseless 2-Comp IV Bolus preset and keeps biexponential Feathering', () => {
    const result = identifyModels(loadPresetProfile('2comp-iv-bolus'));
    expect(result.recommendedModelId).toBe('2comp-iv-bolus');
    expect(result.feathering.status).toBe('valid-2comp');
  });

  it('produces zero false wins on a 5% CV noisy 2-Comp IV Bolus profile', () => {
    const times = [0.1, 0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
    const profile = buildBolusProfile({
      id: 'iv2-bolus-noisy',
      doseMg: 500,
      times,
      evalConc: (t) => 40 * Math.exp(-1.5 * t) + 10 * Math.exp(-0.12 * t),
      noiseMultipliers: buildDeterministicNoiseMultipliers(times.length, 0.05, 20201),
    });
    expect(identifyModels(profile).recommendedModelId).toBe('2comp-iv-bolus');
  });

  it('produces zero false wins on a noiseless 2-Comp IV Infusion profile', () => {
    const times = [0.25, 0.5, 1, 1.5, 2, 2.25, 2.5, 3, 4, 6, 8, 12, 16, 24];
    const profile = buildInfusionProfile({
      id: 'iv2-inf-clean',
      doseMg: 500,
      tInfHours: 2.0,
      provideRouteAndTinf: true,
      times,
      evalConc: (t) =>
        40 * evaluateInfusionBasis(1.5, t, 2.0) + 10 * evaluateInfusionBasis(0.12, t, 2.0),
    });
    const result = identifyModels(profile);
    expect(result.recommendedModelId).toBe('2comp-iv-infusion');
    expect(result.feathering.status).toBe('valid-2comp');
  });

  it('produces zero false wins on a 5% CV noisy 2-Comp IV Infusion profile', () => {
    const times = [0.25, 0.5, 1, 1.5, 2, 2.25, 2.5, 3, 4, 6, 8, 12, 16, 24];
    const profile = buildInfusionProfile({
      id: 'iv2-inf-noisy',
      doseMg: 500,
      tInfHours: 2.0,
      provideRouteAndTinf: true,
      times,
      evalConc: (t) =>
        40 * evaluateInfusionBasis(1.5, t, 2.0) + 10 * evaluateInfusionBasis(0.12, t, 2.0),
      noiseMultipliers: buildDeterministicNoiseMultipliers(times.length, 0.05, 20202),
    });
    expect(identifyModels(profile).recommendedModelId).toBe('2comp-iv-infusion');
  });

  it('links fitted 3-Comp IV models into Clinical Dosing using CL, Vd,γ, and t½,γ with an approximation notice', () => {
    const profile = loadPresetProfile('3comp-iv-bolus');
    const active = selectActiveModelCandidate(identifyModels(profile), null);
    const extracted = extractLinkedLinearParameters(profile, active);

    expect(extracted.status).toBe('ready');
    expect(extracted.params!.notes.some((n) => n.code === 'THREE_COMP_APPROXIMATION')).toBe(true);
    expect(relativeErrorPct(getTerminalApproximationPk(extracted.params!).clBase, TRUE_3C_CL)).toBeLessThan(1);
    expect(relativeErrorPct(getTerminalApproximationPk(extracted.params!).vdBase, TRUE_3C_VD_GAMMA)).toBeLessThan(1);
    expect(relativeErrorPct(getTerminalApproximationPk(extracted.params!).tHalfBase, Math.LN2 / TRUE_3C.gamma)).toBeLessThan(1);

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

  it('emits strictly valid KaTeX Derivation Traces for 3-Comp IV Bolus and Double Feathering', () => {
    const res = identifyModels(loadPresetProfile('3comp-iv-bolus'));
    assertAllLatexStrictlyValid(res.feathering.derivationTrace);
    expect(findStep(res.feathering.derivationTrace, 'feathering-intermediate-regression')).toBeDefined();
    expect(findStep(res.feathering.derivationTrace, 'feathering-second-peel')).toBeDefined();

    const c3 = findCandidate(res.candidates, '3comp-iv-bolus');
    assertAllLatexStrictlyValid(c3.derivationTrace);
    expect(findStep(c3.derivationTrace, 'comp-model-equation').symbolicLatex).toContain('\\gamma');
    expect(findStep(c3.derivationTrace, 'comp-micro-rates').symbolicLatex).toContain('k_{13}');
    expect(findStep(c3.derivationTrace, 'comp-physiological-params').symbolicLatex).toContain('V_{d,\\gamma}');
  });

  it('emits strictly valid KaTeX Derivation Traces for 3-Comp IV Infusion and collapsed degenerate 3-Comp fits', () => {
    const infRes = identifyModels(
      buildInfusionProfile({
        id: 'iv3-inf-trace',
        doseMg: TRUE_3C.doseMg,
        tInfHours: 2.0,
        provideRouteAndTinf: true,
        times: INFUSION_TIMES,
        evalConc: eval3cInfusion,
      }),
    );
    assertAllLatexStrictlyValid(infRes.feathering.derivationTrace);
    const inf3c = findCandidate(infRes.candidates, '3comp-iv-infusion');
    assertAllLatexStrictlyValid(inf3c.derivationTrace);
    expect(findStep(inf3c.derivationTrace, 'comp-model-equation').symbolicLatex).toContain('T_{\\text{inf}}');

    // Degenerate 3-Comp fit on a true 1-Comp profile must still emit strictly valid KaTeX
    const oneCompRes = identifyModels(loadPresetProfile('1comp-iv-bolus'));
    const degenerate3c = findCandidate(oneCompRes.candidates, '3comp-iv-bolus');
    assertAllLatexStrictlyValid(degenerate3c.derivationTrace);
  });
});

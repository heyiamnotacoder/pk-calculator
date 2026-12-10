import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  evaluateBatemanFactor,
  evaluateCurveParameters,
  extractLinkedLinearParameters,
  identifyModels,
  loadPresetProfile,
  solveTargetCssAvg,
  type ConcentrationTimeProfile,
} from '../index';

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

/** Exact analytical 2-Compartment Extravascular concentration from physiological micro-parameters. */
function exactTwoCompOralConc(args: {
  readonly dose: number;
  readonly vc: number;
  readonly cl: number;
  readonly q: number;
  readonly v2: number;
  readonly ka: number;
  readonly t: number;
  readonly f?: number;
}): number {
  const { dose, vc, cl, q, v2, ka, t, f = 1 } = args;
  const k10 = cl / vc;
  const k12 = q / vc;
  const k21 = q / v2;
  const sum = k10 + k12 + k21;
  const disc = Math.sqrt((k10 + k12 - k21) ** 2 + 4 * k12 * k21);
  const alpha = 0.5 * (sum + disc);
  const beta = (k10 * k21) / alpha;
  const s0 = (f * dose) / vc;
  const A = (s0 * ka * (alpha - k21)) / ((ka - alpha) * (alpha - beta));
  const B = (s0 * ka * (k21 - beta)) / ((ka - beta) * (alpha - beta));
  return A * Math.exp(-alpha * t) + B * Math.exp(-beta * t) - (A + B) * Math.exp(-ka * t);
}

function buildSyntheticTwoCompOralProfile(args?: {
  readonly id?: string;
  readonly dose?: number;
  readonly vc?: number;
  readonly cl?: number;
  readonly q?: number;
  readonly v2?: number;
  readonly ka?: number;
  readonly bioavailability?: number;
  readonly times?: readonly number[];
  readonly noiseMultipliers?: readonly number[];
}): ConcentrationTimeProfile {
  const dose = args?.dose ?? 500;
  const vc = args?.vc ?? 10;
  const cl = args?.cl ?? 2.5;
  const q = args?.q ?? 6.0;
  const v2 = args?.v2 ?? 20;
  const ka = args?.ka ?? 3.0;
  const f = args?.bioavailability ?? 1;
  const times = args?.times ?? [0.15, 0.3, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 36];

  return createBlankProfile({
    id: args?.id ?? 'synth-2comp-oral',
    subjectId: 'SYNTH-ORAL2',
    dosingEvents: [
      {
        id: 'dose-1',
        time: 0,
        amount: dose,
        bioavailability: args?.bioavailability,
      },
    ],
    observations: [
      createObservation({ id: 'obs-0', time: 0, concentration: null, blq: true, rawConcentration: 'BLQ' }),
      ...times.map((t, idx) => {
        const trueC = exactTwoCompOralConc({ dose, vc, cl, q, v2, ka, t, f });
        const mult = args?.noiseMultipliers?.[idx] ?? 1;
        return createObservation({
          id: `obs-${idx + 1}`,
          time: t,
          concentration: trueC * mult,
        });
      }),
    ],
  });
}

describe('2-Compartment Extravascular Structural Model & Double Feathering (Seam 1)', () => {
  it('auto-identifies 2-Compartment Extravascular on a noiseless synthetic profile and recovers all parameters within < 1%', () => {
    const profile = buildSyntheticTwoCompOralProfile();
    const result = identifyModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('2comp-extravascular');
    expect(twoComp.status).toBe('fitted');
    expect(twoComp.identifiable).toBe(true);
    expect(twoComp.apparentParameters).toBe(true);
    expect(twoComp.metrics!.aicc!).toBeLessThan(oneComp.metrics!.aicc!);

    const p = twoComp.parameters!;
    const expectedAlpha = 0.5 * (1.15 + Math.sqrt((0.85 - 0.3) ** 2 + 4 * 0.6 * 0.3));
    const expectedBeta = (0.25 * 0.3) / expectedAlpha;
    const expectedVdBeta = 2.5 / expectedBeta;

    expect(p.cl.symbol).toBe('CL/F');
    expect(p.q.symbol).toBe('Q/F');
    expect(p.vc.symbol).toBe('Vc/F');
    expect(p.v2.symbol).toBe('V₂/F');
    expect(p.vd.symbol).toBe('Vd,β/F');
    expect(p.vss.symbol).toBe('Vss/F');

    expect(relativeErrorPct(p.cl.display, 2.5)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.q.display, 6.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vc.display, 10.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.v2.display, 20.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vss.display, 30.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vd.display, expectedVdBeta)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.ka.display, 3.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.k10.display, 0.25)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.k12.display, 0.6)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.k21.display, 0.3)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.alpha.display, expectedAlpha)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.beta.display, expectedBeta)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.tHalfKa.display, Math.LN2 / 3.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.tHalfAlpha.display, Math.LN2 / expectedAlpha)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.tHalfBeta.display, Math.LN2 / expectedBeta)).toBeLessThan(1.0);

    // Predicted curve matches exact analytical concentration across sampling times
    expect(relativeErrorPct(evaluateCurveParameters(twoComp.curveBase!, 2), exactTwoCompOralConc({
      dose: 500, vc: 10, cl: 2.5, q: 6.0, v2: 20, ka: 3.0, t: 2,
    }))).toBeLessThan(0.1);
  });

  it('runs deterministic Stage 1 double Feathering peeling terminal β, distribution α, and absorption ka', () => {
    const profile = buildSyntheticTwoCompOralProfile();
    const result = identifyModels(profile);

    expect(result.feathering.status).toBe('valid-2comp-absorption');
    expect(result.feathering.terminalLineDisplay).not.toBeNull();
    expect(result.feathering.distributionLineDisplay).not.toBeNull();
    expect(result.feathering.absorptionLineDisplay).not.toBeNull();
    expect(result.feathering.peeledPoints.some((pt) => pt.phase === 'distribution')).toBe(true);
    expect(result.feathering.peeledPoints.some((pt) => pt.phase === 'absorption')).toBe(true);

    const expectedAlpha = 0.5 * (1.15 + Math.sqrt((0.85 - 0.3) ** 2 + 4 * 0.6 * 0.3));
    const expectedBeta = (0.25 * 0.3) / expectedAlpha;
    expect(relativeErrorPct(result.feathering.terminalLineDisplay!.rateDisplay, expectedBeta)).toBeLessThan(5.0);
    expect(relativeErrorPct(result.feathering.distributionLineDisplay!.rateDisplay, expectedAlpha)).toBeLessThan(15.0);
    expect(relativeErrorPct(result.feathering.absorptionLineDisplay!.rateDisplay, 3.0)).toBeLessThan(20.0);
  });

  it('skips 2-Compartment Extravascular with INSUFFICIENT_OBSERVATIONS when fewer than 6 active Observations exist', () => {
    const profile = buildSyntheticTwoCompOralProfile({
      id: 'sparse-2comp-oral',
      times: [0.3, 1, 3, 8, 24],
    });
    const result = identifyModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;

    expect(twoComp.status).toBe('skipped');
    expect(twoComp.warnings.some((w) => w.code === 'INSUFFICIENT_OBSERVATIONS')).toBe(true);
    expect(twoComp.skipReason).toMatch(/at least 6 positive observations/i);
  });

  it('converts Apparent Parameters (CL/F, Vc/F, V2/F, Q/F, Vd,β/F, Vss/F) to true parameters when bioavailability F is provided', () => {
    const f = 0.75;
    const profile = buildSyntheticTwoCompOralProfile({
      id: 'true-f-2comp-oral',
      bioavailability: f,
    });
    const result = identifyModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;
    const p = twoComp.parameters!;

    expect(twoComp.apparentParameters).toBe(false);
    expect(p.cl.symbol).toBe('CL');
    expect(p.q.symbol).toBe('Q');
    expect(p.vc.symbol).toBe('Vc');
    expect(p.v2.symbol).toBe('V₂');
    expect(p.vd.symbol).toBe('Vd,β');
    expect(p.vss.symbol).toBe('Vss');

    expect(relativeErrorPct(p.cl.display, 2.5)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.q.display, 6.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vc.display, 10.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.v2.display, 20.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vss.display, 30.0)).toBeLessThan(1.0);
  });

  it('links fitted 2-Comp Extravascular models into Clinical Dosing using systemic CL, Vd,β, and t1/2,β with TWO_COMP_APPROXIMATION notice', () => {
    const f = 0.75;
    const profile = buildSyntheticTwoCompOralProfile({
      id: 'linked-dosing-2comp-oral',
      bioavailability: f,
    });
    const result = identifyModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;

    const linked = extractLinkedLinearParameters(profile, twoComp);
    expect(linked.status).toBe('ready');
    expect(linked.params!.apparentParameters).toBe(false);
    expect(linked.params!.approximatedFromTwoComp).toBe(true);
    expect(linked.params!.bioavailability).toBeCloseTo(f, 6);
    expect(linked.params!.notes.some((n) => n.code === 'TWO_COMP_APPROXIMATION')).toBe(true);
    expect(linked.params!.notes.some((n) => n.code === 'APPARENT_PARAMETERS')).toBe(false);

    const dosing = solveTargetCssAvg(linked.params!, {
      targetCssDisplay: 5,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: true,
    });
    expect(dosing.status).toBe('ok');
    expect(relativeErrorPct(dosing.maintenanceDose!.display, (5 * 2.5 * 12) / f)).toBeLessThan(1.5);
  });

  it('recovers stable, identifiable 2-Comp Extravascular parameters under 5% CV proportional noise and wins AICc over 1-Comp Oral', () => {
    // Deterministic Box-Muller-like 5% CV proportional perturbations (mean ≈ 0, SD ≈ 0.05)
    const noise5Pct = [
      0.96, 1.05, 0.98, 1.04, 0.95, 1.06, 0.97, 1.03, 0.96, 1.05, 0.98, 1.04, 0.95, 1.03, 0.97,
    ];
    const profile = buildSyntheticTwoCompOralProfile({
      id: 'noisy-5pct-2comp-oral',
      noiseMultipliers: noise5Pct,
    });

    const result = identifyModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('2comp-extravascular');
    expect(twoComp.status).toBe('fitted');
    expect(twoComp.identifiable).toBe(true);
    expect(twoComp.metrics!.aicc!).toBeLessThan(oneComp.metrics!.aicc! - 10);

    const p = twoComp.parameters!;
    expect(relativeErrorPct(p.cl.display, 2.5)).toBeLessThan(10);
    expect(relativeErrorPct(p.vc.display, 10.0)).toBeLessThan(20);
    expect(relativeErrorPct(p.q.display, 6.0)).toBeLessThan(25);
    expect(relativeErrorPct(p.v2.display, 20.0)).toBeLessThan(25);
    expect(relativeErrorPct(p.vss.display, 30.0)).toBeLessThan(15);
    expect(relativeErrorPct(p.ka.display, 3.0)).toBeLessThan(20);

    // Finite delta-method uncertainty for all physiological parameters
    for (const key of ['cl', 'q', 'vc', 'v2', 'vd', 'vss', 'ka'] as const) {
      expect(p[key].seDisplay).not.toBeNull();
      expect(p[key].cvPercent).not.toBeNull();
      expect(p[key].cvPercent!).toBeLessThanOrEqual(100);
      expect(p[key].ci95Display).not.toBeNull();
    }
  });

  it('produces zero false wins for 2-Comp Extravascular on true noiseless and 5% CV noisy 1-Comp Oral profiles', () => {
    const noiselessOral = identifyModels(loadPresetProfile('1comp-oral'));
    expect(noiselessOral.recommendedModelId).toBe('1comp-extravascular');

    const times = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
    const dose = 320;
    const vd = 32;
    const ka = 1.5;
    const ke = 0.085;

    // 5 distinct deterministic 5% CV noise realizations (zero randomness)
    const deterministicNoiseSets: readonly (readonly number[])[] = [
      [1.04, 0.96, 1.03, 0.97, 1.05, 0.95, 1.02, 0.98, 1.04, 0.96, 1.03, 0.97],
      [0.95, 1.04, 0.98, 1.05, 0.96, 1.03, 0.97, 1.04, 0.95, 1.02, 0.98, 1.04],
      [1.03, 1.02, 0.95, 0.97, 1.04, 1.03, 0.96, 0.98, 1.05, 0.96, 0.98, 1.03],
      [0.97, 0.96, 1.04, 1.03, 0.96, 0.98, 1.05, 1.02, 0.95, 1.04, 0.97, 0.98],
      [1.05, 0.97, 0.98, 1.04, 0.95, 1.02, 1.04, 0.96, 0.97, 1.03, 1.02, 0.96],
    ];

    for (let s = 0; s < deterministicNoiseSets.length; s += 1) {
      const mults = deterministicNoiseSets[s]!;
      const noisyOneComp = createBlankProfile({
        id: `noisy-1comp-oral-${s}`,
        subjectId: `ORAL1-${s}`,
        dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
        observations: times.map((t, i) => {
          const trueC = (dose / vd) * (ka / (ka - ke)) * (Math.exp(-ke * t) - Math.exp(-ka * t));
          return createObservation({ id: `obs-${i + 1}`, time: t, concentration: trueC * mults[i]! });
        }),
      });

      const result = identifyModels(noisyOneComp, { routeOverride: 'extravascular' });
      expect(result.recommendedModelId).not.toBe('2comp-extravascular');
    }
  });

  it('recovers 2-Comp Extravascular parameters via deterministic micro-parameter fallback seeds when absorption and distribution phases overlap', () => {
    // ka = 1.65 h^-1 is close to alpha ≈ 1.08 h^-1 (overlapping early phases)
    const profile = buildSyntheticTwoCompOralProfile({
      id: 'overlap-2comp-oral',
      ka: 1.65,
      times: [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 18, 24, 36],
    });

    const result = identifyModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;

    expect(result.recommendedModelId).toBe('2comp-extravascular');
    expect(twoComp.status).toBe('fitted');
    expect(twoComp.identifiable).toBe(true);
    expect(relativeErrorPct(twoComp.parameters!.cl.display, 2.5)).toBeLessThan(1.0);
    expect(relativeErrorPct(twoComp.parameters!.vc.display, 10.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(twoComp.parameters!.q.display, 6.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(twoComp.parameters!.v2.display, 20.0)).toBeLessThan(1.0);
    expect(relativeErrorPct(twoComp.parameters!.ka.display, 1.65)).toBeLessThan(1.0);
  });

  it('produces bit-identical deterministic output across repeated runs on 2-Comp Extravascular profiles', () => {
    const profile = buildSyntheticTwoCompOralProfile();
    const run1 = identifyModels(profile);
    const run2 = identifyModels(profile);

    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
  });

  it('records all five Stage 1 double Feathering steps in Derivation Trace', () => {
    const profile = buildSyntheticTwoCompOralProfile();
    const result = identifyModels(profile);

    const featherSteps = result.feathering.derivationTrace.sections[0]!.steps;
    expect(featherSteps.map((s) => s.id)).toEqual([
      'feathering-terminal-line',
      'feathering-peeling',
      'feathering-peeled-regression',
      'feathering-second-peel',
      'feathering-absorption-regression',
    ]);
    expect(featherSteps[3]!.symbolicLatex).toContain('R_2(t)');
    expect(featherSteps[4]!.symbolicLatex).toContain('k_a');
  });

  it('records 2-Comp Extravascular equations, micro/macro relations, S0, and V2/Q arithmetic in Derivation Trace', () => {
    const profile = buildSyntheticTwoCompOralProfile();
    const result = identifyModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;

    const compSteps = twoComp.derivationTrace.sections[0]!.steps;
    expect(compSteps.map((s) => s.id)).toEqual([
      'comp-model-equation',
      'comp-micro-rates',
      'comp-physiological-params',
      'comp-precision',
    ]);
    expect(compSteps[0]!.symbolicLatex).toContain('A\\,e^{-\\alpha t} + B\\,e^{-\\beta t} - (A + B)\\,e^{-k_a t}');
    expect(compSteps[0]!.symbolicLatex).toContain('S_0');
    expect(compSteps[1]!.symbolicLatex).toContain('k_{10}');
    expect(compSteps[2]!.symbolicLatex).toContain('V_2/F');
    expect(compSteps[2]!.symbolicLatex).toContain('Q/F');
    expect(compSteps[2]!.substitutedLatex).toContain('\\times');
  });

  it('evaluates Bateman factors without NaN overflow when (ke - ka) * t exceeds IEEE-754 exp threshold', () => {
    const val = evaluateBatemanFactor(0.05, 50, 20); // (ke - ka) * t = 999 > 709
    expect(Number.isFinite(val)).toBe(true);
    expect(val).toBeGreaterThan(0);
    expect(val).toBeCloseTo((0.05 / (50 - 0.05)) * Math.exp(-0.05 * 20), 10);
  });

  it('automatically identifies 2-Compartment Extravascular on the built-in 2-Comp Oral verification preset', () => {
    const profile = loadPresetProfile('2comp-oral');
    const result = identifyModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('2comp-extravascular');
    expect(result.feathering.status).toBe('valid-2comp-absorption');
    expect(twoComp.status).toBe('fitted');
    expect(twoComp.identifiable).toBe(true);
    expect(relativeErrorPct(twoComp.parameters!.cl.display, 2.5)).toBeLessThan(0.5);
    expect(relativeErrorPct(twoComp.parameters!.q.display, 6.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(twoComp.parameters!.vc.display, 10.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(twoComp.parameters!.v2.display, 20.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(twoComp.parameters!.ka.display, 3.0)).toBeLessThan(0.5);
  });
});

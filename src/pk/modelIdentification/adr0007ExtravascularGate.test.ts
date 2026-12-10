import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid } from '../derivationTraceTestUtils';
import {
  createBlankProfile,
  createObservation,
  DEFAULT_BLQ_POLICY,
  evaluateBatemanFactor,
  identifyModels,
  loadPresetProfile,
  STRUCTURAL_MODEL_IDS,
  type ConcentrationTimeProfile,
} from '../index';

const RICH_ORAL_TIMES = [
  0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 18, 24, 36, 48, 72,
] as const;

const DELAYED_RICH_ORAL_TIMES = RICH_ORAL_TIMES.map((t) => Number((t + 1.0).toFixed(2)));

function buildDeterministicNoiseMultipliers(
  count: number,
  cvFraction: number,
  seed: number,
): number[] {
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
    out.push(Math.max(0.1, 1 + cvFraction * z));
  }
  return out;
}

function evalTriExponentialOral(args: {
  readonly d1: number;
  readonly alpha: number;
  readonly d2: number;
  readonly beta: number;
  readonly d3: number;
  readonly gamma: number;
  readonly ka: number;
  readonly postLagTime: number;
}): number {
  if (args.postLagTime <= 0) {
    return 0;
  }
  return (
    args.d1 * evaluateBatemanFactor(args.ka, args.alpha, args.postLagTime) +
    args.d2 * evaluateBatemanFactor(args.ka, args.beta, args.postLagTime) +
    args.d3 * evaluateBatemanFactor(args.ka, args.gamma, args.postLagTime)
  );
}

function buildTriExponentialOralProfile(args: {
  readonly id: string;
  readonly times: readonly number[];
  readonly tLag?: number;
  readonly blqTimes?: readonly number[];
  readonly noiseMultipliers?: readonly number[];
}): ConcentrationTimeProfile {
  const tLag = args.tLag ?? 0;
  return createBlankProfile({
    id: args.id,
    subjectId: args.id.toUpperCase(),
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    blqPolicy: DEFAULT_BLQ_POLICY,
    dosingEvents: [{ id: 'dose-1', time: 0, amount: 400 }],
    observations: [
      ...(args.blqTimes ?? [0]).map((t, idx) =>
        createObservation({
          id: `blq-${idx}`,
          time: t,
          concentration: null,
          blq: true,
          rawConcentration: 'BLQ',
        }),
      ),
      ...args.times.map((t, idx) =>
        createObservation({
          id: `obs-${idx + 1}`,
          time: t,
          concentration:
            evalTriExponentialOral({
              d1: 44,
              alpha: 1.5,
              d2: 24,
              beta: 0.25,
              d3: 12,
              gamma: 0.03,
              ka: 4.5,
              postLagTime: t - tLag,
            }) * (args.noiseMultipliers?.[idx] ?? 1),
        }),
      ),
    ],
  });
}

describe('ADR-0007 Verification Gate — Clean Omission of 3-Compartment Extravascular (Seam 1)', () => {
  it('omits 3-Compartment Extravascular variants from the runtime Structural Model catalog while retaining 3-Comp IV and 2-Comp Extravascular', () => {
    const modelIds: readonly string[] = STRUCTURAL_MODEL_IDS;
    expect(modelIds).not.toContain('3comp-extravascular');
    expect(modelIds).not.toContain('3comp-extravascular-tlag');
    expect(modelIds).toContain('3comp-iv-bolus');
    expect(modelIds).toContain('3comp-iv-infusion');
    expect(modelIds).toContain('2comp-extravascular');
    expect(modelIds).toContain('2comp-extravascular-tlag');
  });

  it('keeps Extravascular candidate evaluation clean and recommends 2-Comp Extravascular on a rich 18-Observation tri-exponential oral profile', () => {
    const profile = buildTriExponentialOralProfile({
      id: 'triexp-oral-18',
      times: RICH_ORAL_TIMES,
    });
    const result = identifyModels(profile, { routeOverride: 'extravascular' });

    expect(result.candidates.map((c) => c.modelId)).toEqual(
      expect.arrayContaining([
        '1comp-extravascular',
        '2comp-extravascular',
        '1comp-mm-extravascular',
      ]),
    );
    expect(result.candidates).toHaveLength(3);
    expect(result.recommendedModelId).toBe('2comp-extravascular');
    expect(result.candidates.find((c) => c.modelId === '2comp-extravascular')!.identifiable).toBe(
      true,
    );
  });

  it('keeps delayed-onset Extravascular evaluation clean and recommends 2-Comp Extravascular (+t_lag) on a delayed tri-exponential oral profile', () => {
    const profile = buildTriExponentialOralProfile({
      id: 'triexp-oral-lag-18',
      tLag: 1.0,
      blqTimes: [0, 0.5, 0.75],
      times: DELAYED_RICH_ORAL_TIMES,
    });
    const result = identifyModels(profile, { routeOverride: 'extravascular' });

    expect(result.lagTime.candidatesActivated).toBe(true);
    expect(result.candidates).toHaveLength(6);
    expect(result.recommendedModelId).toBe('2comp-extravascular-tlag');

    const twoCompLag = result.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!;
    expect(twoCompLag.identifiable).toBe(true);
    expect(twoCompLag.parameters!.tLag.base).toBeGreaterThan(0.8);
    expect(twoCompLag.parameters!.tLag.base).toBeLessThan(1.1);
  });

  it('emits strictly valid KaTeX Derivation Traces for 2-Comp Extravascular fallback fits on baseline and delayed tri-exponential oral profiles', () => {
    const baseline = identifyModels(
      buildTriExponentialOralProfile({ id: 'triexp-trace-base', times: RICH_ORAL_TIMES }),
      { routeOverride: 'extravascular' },
    );
    const delayed = identifyModels(
      buildTriExponentialOralProfile({
        id: 'triexp-trace-lag',
        tLag: 1.0,
        blqTimes: [0, 0.5, 0.75],
        times: DELAYED_RICH_ORAL_TIMES,
      }),
      { routeOverride: 'extravascular' },
    );

    assertAllLatexStrictlyValid(
      baseline.candidates.find((c) => c.modelId === '2comp-extravascular')!.derivationTrace,
    );
    assertAllLatexStrictlyValid(
      delayed.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!.derivationTrace,
    );
  });

  it('produces an identifiable, non-singular 2-Comp Extravascular fit on a 5% CV noisy tri-exponential oral profile', () => {
    const profile = buildTriExponentialOralProfile({
      id: 'triexp-oral-noisy-18',
      times: RICH_ORAL_TIMES,
      noiseMultipliers: buildDeterministicNoiseMultipliers(RICH_ORAL_TIMES.length, 0.05, 90173),
    });

    const result = identifyModels(profile, { routeOverride: 'extravascular' });
    expect(result.recommendedModelId).toBe('2comp-extravascular');
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;
    expect(twoComp.identifiable).toBe(true);
    expect(twoComp.warnings.some((w) => w.code === 'SINGULAR_JACOBIAN')).toBe(false);
  });

  it('produces bit-identical deterministic output across repeated runs on a 5% CV noisy tri-exponential oral profile', () => {
    const profile = buildTriExponentialOralProfile({
      id: 'triexp-oral-deterministic-18',
      times: RICH_ORAL_TIMES,
      noiseMultipliers: buildDeterministicNoiseMultipliers(RICH_ORAL_TIMES.length, 0.05, 90173),
    });

    const run1 = identifyModels(profile, { routeOverride: 'extravascular' });
    const run2 = identifyModels(profile, { routeOverride: 'extravascular' });

    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
  });

  it('keeps the built-in 2-Comp Oral verification preset unpolluted with 2-Comp Extravascular winning cleanly', () => {
    const result = identifyModels(loadPresetProfile('2comp-oral'));
    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('2comp-extravascular');
    expect(result.candidates.every((c) => !c.modelId.startsWith('3comp-extravascular'))).toBe(true);
  });
});

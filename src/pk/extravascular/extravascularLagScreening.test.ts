import katex from 'katex';
import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  getCandidateLagTimeBase,
  identifyModels,
  isLagTimeModelId,
  loadPresetProfile,
  type ConcentrationTimeProfile,
} from '../index';
import {
  buildSyntheticMmLagProfile,
  buildSyntheticOneCompLagProfile,
  buildSyntheticTwoCompLagProfile,
} from './extravascularLagRecovery.test';

function relError(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.abs(expected);
}

describe('V2.2 Absorption Lag Time (t_lag) — Auto-Activation, Guardrails & Derivation Traces (Seam 1)', () => {
  it('auto-activates +t_lag via delayed rising onset on a small-sample (n = 8) 1-Comp delayed profile without leading BLQ', () => {
    const profile = buildSyntheticOneCompLagProfile({
      doseMg: 400,
      vd: 20,
      ka: 1.8,
      ke: 0.1,
      tLag: 0.8,
      blqTimes: [0],
      quantTimes: [1.0, 1.3, 1.8, 2.5, 4.0, 8.0, 14.0, 22.0],
    });

    const result = identifyModels(profile);
    expect(result.lagTime.candidatesActivated).toBe(true);
    expect(result.lagTime.triggerReason).toBe('delayed-rising-onset');
    expect(result.recommendedModelId).toBe('1comp-extravascular-tlag');
    const winner = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    expect(relError(winner.parameters!.tLag.base!, 0.8)).toBeLessThan(0.01);
  });

  it('auto-activates +t_lag via delayed rising onset on 2-Comp Extravascular without leading post-dose BLQ', () => {
    const profile = buildSyntheticTwoCompLagProfile({
      doseMg: 500,
      vc: 10,
      k10: 0.25,
      k12: 0.6,
      k21: 0.3,
      ka: 3.0,
      tLag: 1.0,
      blqTimes: [0],
      quantTimes: [1.15, 1.3, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0, 7.0, 9.0, 13.0, 17.0, 25.0, 37.0],
    });

    const result = identifyModels(profile);
    expect(result.lagTime.triggerReason).toBe('delayed-rising-onset');
    expect(result.recommendedModelId).toBe('2comp-extravascular-tlag');
    const winner = result.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!;
    expect(relError(winner.parameters!.tLag.base!, 1.0)).toBeLessThan(0.01);
  });

  it('auto-activates +t_lag via delayed rising onset on 1-Comp MM Extravascular without leading post-dose BLQ', () => {
    const profile = buildSyntheticMmLagProfile({
      doseMg: 1000,
      vd: 40,
      vmax: 80,
      km: 4.0,
      ka: 1.5,
      tLag: 1.0,
      blqTimes: [0],
      quantTimes: [1.25, 1.5, 2.0, 2.5, 3.5, 5.0, 7.0, 9.0, 11.0, 13.0, 15.0, 17.0, 19.0, 22.0],
    });

    const result = identifyModels(profile);
    expect(result.lagTime.triggerReason).toBe('delayed-rising-onset');
    expect(result.recommendedModelId).toBe('1comp-mm-extravascular-tlag');
    const winner = result.candidates.find((c) => c.modelId === '1comp-mm-extravascular-tlag')!;
    expect(relError(winner.parameters!.tLag.base!, 1.0)).toBeLessThan(0.01);
  });

  it('suppresses +t_lag candidates in auto mode on clean immediate-release 1-Comp and 2-Comp Oral profiles', () => {
    for (const presetId of ['1comp-oral', '2comp-oral'] as const) {
      const result = identifyModels(loadPresetProfile(presetId));
      expect(result.lagTime.mode).toBe('auto');
      expect(result.lagTime.candidatesActivated).toBe(false);
      expect(result.lagTime.triggerReason).toBe('no-onset-delay-evidence');
      expect(result.candidates.some((c) => isLagTimeModelId(c.modelId))).toBe(false);
      const recommended = result.candidates.find((c) => c.modelId === result.recommendedModelId)!;
      expect(recommended.parameters!.tLag.display).toBeNull();
    }
  });

  it('suppresses +t_lag candidates in auto mode on mildly noisy immediate-release profiles', () => {
    const base = loadPresetProfile('1comp-oral');
    const noiseFactors = [1, 1.03, 0.97, 1.02, 0.98, 1.03, 0.97, 1.02, 0.98, 1.01, 0.99, 1.02];
    const noisyProfile: ConcentrationTimeProfile = {
      ...base,
      observations: base.observations.map((obs, idx) =>
        obs.concentration !== null && obs.concentration > 0
          ? { ...obs, concentration: obs.concentration * noiseFactors[idx % noiseFactors.length]! }
          : obs,
      ),
    };

    const result = identifyModels(noisyProfile);
    expect(result.lagTime.candidatesActivated).toBe(false);
    expect(result.candidates.some((c) => isLagTimeModelId(c.modelId))).toBe(false);
  });

  it('forces all +t_lag Extravascular candidates active under manual lagTimeMode = include', () => {
    const result = identifyModels(loadPresetProfile('1comp-oral'), { lagTimeMode: 'include' });
    expect(result.lagTime.mode).toBe('include');
    expect(result.lagTime.candidatesActivated).toBe(true);
    expect(result.candidates.some((c) => c.modelId === '1comp-extravascular-tlag')).toBe(true);
    expect(result.candidates.some((c) => c.modelId === '2comp-extravascular-tlag')).toBe(true);
    expect(result.candidates.some((c) => c.modelId === '1comp-mm-extravascular-tlag')).toBe(true);
    expect(result.recommendedModelId).toBe('1comp-extravascular');
  });

  it('suppresses all +t_lag Extravascular candidates under manual lagTimeMode = exclude', () => {
    const result = identifyModels(loadPresetProfile('1comp-oral-tlag'), { lagTimeMode: 'exclude' });
    expect(result.lagTime.mode).toBe('exclude');
    expect(result.lagTime.candidatesActivated).toBe(false);
    expect(result.candidates.some((c) => isLagTimeModelId(c.modelId))).toBe(false);
  });

  it('enforces [0, t_first,quant) bounds and flags boundary collapse on forced +t_lag immediate-release fits', () => {
    const result = identifyModels(loadPresetProfile('1comp-oral'), { lagTimeMode: 'include' });
    const lag1c = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    const fittedLag = getCandidateLagTimeBase(lag1c)!;

    expect(fittedLag).toBeGreaterThanOrEqual(0);
    expect(fittedLag).toBeLessThan(result.routeInference.tFirstBase);
    expect(lag1c.warnings.some((w) => w.code === 'LAG_TIME_BOUNDARY')).toBe(true);
    expect(lag1c.identifiable).toBe(false);
  });

  it('skips +t_lag candidates cleanly when the first quantifiable Observation occurs at t = 0', () => {
    const t0QuantProfile = createBlankProfile({
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500, route: 'extravascular' }],
      lagTimeMode: 'include',
      observations: [
        createObservation({ id: 'o1', time: 0, concentration: 1.0 }),
        createObservation({ id: 'o2', time: 1, concentration: 8.0 }),
        createObservation({ id: 'o3', time: 2, concentration: 10.0 }),
        createObservation({ id: 'o4', time: 4, concentration: 7.5 }),
        createObservation({ id: 'o5', time: 8, concentration: 4.0 }),
        createObservation({ id: 'o6', time: 12, concentration: 2.0 }),
        createObservation({ id: 'o7', time: 16, concentration: 1.0 }),
      ],
    });
    const result = identifyModels(t0QuantProfile);

    for (const id of [
      '1comp-extravascular-tlag',
      '2comp-extravascular-tlag',
      '1comp-mm-extravascular-tlag',
    ] as const) {
      const cand = result.candidates.find((c) => c.modelId === id)!;
      expect(cand.status).toBe('skipped');
      expect(cand.skipReason).toMatch(/t > 0/i);
    }
  });

  it('enforces ADR-0007 minimum Observation thresholds (5 for 1-Comp, 6 for MM, 7 for 2-Comp +t_lag)', () => {
    const fourObs = buildSyntheticOneCompLagProfile({
      ka: 1.4,
      ke: 0.12,
      tLag: 1.0,
      blqTimes: [0.5],
      quantTimes: [1.5, 3.0, 6.0, 12.0],
    });
    const res4 = identifyModels(fourObs, { routeOverride: 'extravascular', lagTimeMode: 'include' });
    expect(res4.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!.status).toBe('skipped');

    const fiveObs = buildSyntheticOneCompLagProfile({
      ka: 1.4,
      ke: 0.12,
      tLag: 1.0,
      blqTimes: [0.5],
      quantTimes: [1.5, 2.5, 4.0, 8.0, 16.0],
    });
    const res5 = identifyModels(fiveObs, { routeOverride: 'extravascular', lagTimeMode: 'include' });
    expect(res5.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!.status).toBe('fitted');
    expect(res5.candidates.find((c) => c.modelId === '1comp-mm-extravascular-tlag')!.status).toBe('skipped');

    const sixObs = buildSyntheticOneCompLagProfile({
      ka: 1.4,
      ke: 0.12,
      tLag: 1.0,
      blqTimes: [0.5],
      quantTimes: [1.5, 2.0, 3.0, 5.0, 8.0, 16.0],
    });
    const res6 = identifyModels(sixObs, { routeOverride: 'extravascular', lagTimeMode: 'include' });
    expect(res6.candidates.find((c) => c.modelId === '1comp-mm-extravascular-tlag')!.status).toBe('fitted');
    expect(res6.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!.status).toBe('skipped');
  });

  it('auto-activates and wins deterministically with 1-Comp Extravascular (+t_lag) on the Delayed-Absorption Oral preset', () => {
    const profile = loadPresetProfile('1comp-oral-tlag');
    const result = identifyModels(profile);

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.lagTime.triggerReason).toBe('leading-post-dose-blq');
    expect(result.recommendedModelId).toBe('1comp-extravascular-tlag');
    const winner = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    expect(relError(winner.parameters!.tLag.display!, 1.25)).toBeLessThan(0.01);
    expect(identifyModels(profile)).toEqual(result);
  });

  it('converts fitted t_lag into profile display time units (minutes)', () => {
    const profileMin = buildSyntheticOneCompLagProfile({
      ka: 1.4,
      ke: 0.12,
      tLag: 1.25,
      blqTimes: [0, 0.5, 1.0],
      quantTimes: [1.5, 1.75, 2, 2.5, 3, 4, 6, 8, 12, 16, 24],
      timeUnit: 'min',
    });

    const result = identifyModels(profileMin);
    const winner = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    expect(winner.parameters!.tLag.unit).toBe('min');
    expect(relError(winner.parameters!.tLag.display!, 75)).toBeLessThan(0.01);
  });

  it('emits valid KaTeX Derivation Traces with (t - t_lag) equations, onset-delay rationale, and t_lag SE/%CV/95% CI across all +t_lag models', () => {
    const res1c = identifyModels(loadPresetProfile('1comp-oral-tlag'));
    const win1c = res1c.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;

    const res2c = identifyModels(
      buildSyntheticTwoCompLagProfile({
        doseMg: 500,
        vc: 10,
        k10: 0.25,
        k12: 0.6,
        k21: 0.3,
        ka: 3.0,
        tLag: 1.0,
        blqTimes: [0, 0.5],
        quantTimes: [1.15, 1.3, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0, 7.0, 9.0, 13.0, 17.0, 25.0, 37.0],
      }),
    );
    const win2c = res2c.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!;

    const resMm = identifyModels(
      buildSyntheticMmLagProfile({
        doseMg: 1000,
        vd: 40,
        vmax: 80,
        km: 4.0,
        ka: 1.5,
        tLag: 1.0,
        blqTimes: [0, 0.5],
        quantTimes: [1.25, 1.5, 2.0, 2.5, 3.5, 5.0, 7.0, 9.0, 11.0, 13.0, 15.0, 17.0, 19.0, 22.0],
      }),
    );
    const winMm = resMm.candidates.find((c) => c.modelId === '1comp-mm-extravascular-tlag')!;

    for (const candidate of [win1c, win2c, winMm]) {
      const eqStep = candidate.derivationTrace.sections[0]!.steps.find(
        (s) => s.id === 'comp-model-equation',
      )!;
      expect(eqStep.symbolicLatex).toContain('t - t_{\\text{lag}}');
      expect(eqStep.intermediates.some((i) => i.symbolLatex === 't_{\\text{lag}}')).toBe(true);

      const precStep = candidate.derivationTrace.sections[0]!.steps.find(
        (s) => s.id === 'comp-precision',
      )!;
      expect(precStep.intermediates.some((i) => i.label.includes('t_lag Precision'))).toBe(true);
      expect(precStep.substitutedLatex).toContain('t_{\\text{lag}}');
    }

    for (const trace of [
      res1c.derivationTrace,
      win1c.derivationTrace,
      res2c.derivationTrace,
      win2c.derivationTrace,
      resMm.derivationTrace,
      winMm.derivationTrace,
    ]) {
      for (const section of trace.sections) {
        for (const step of section.steps) {
          expect(() =>
            katex.renderToString(step.symbolicLatex, { throwOnError: true, strict: false }),
          ).not.toThrow();
          expect(() =>
            katex.renderToString(step.substitutedLatex, { throwOnError: true, strict: false }),
          ).not.toThrow();
        }
      }
    }
  });
});

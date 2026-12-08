import katex from 'katex';
import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  evaluateBatemanFactor,
  evaluateBatemanTimeDerivative,
  evaluateCandidateDisplay,
  evaluateTwoCompExtravascularTimeDerivative,
  evaluateTwoCompExtravascularUnit,
  getCandidateLagTimeBase,
  identifyModels,
  isLagTimeModelId,
  loadPresetProfile,
  solveMichaelisMentenExtravascular,
  solveMichaelisMentenExtravascularWithSensitivities,
  type ConcentrationTimeProfile,
} from './index';

function relError(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.abs(expected);
}

function buildSyntheticOneCompLagProfile(args: {
  readonly doseMg?: number;
  readonly vd?: number;
  readonly ka: number;
  readonly ke: number;
  readonly tLag: number;
  readonly quantTimes: readonly number[];
  readonly blqTimes?: readonly number[];
  readonly timeUnit?: 'h' | 'min';
}): ConcentrationTimeProfile {
  const doseMg = args.doseMg ?? 500;
  const vd = args.vd ?? 25;
  const scale = doseMg / vd;
  const timeMult = args.timeUnit === 'min' ? 60 : 1;

  const observations = [
    ...(args.blqTimes ?? []).map((t, idx) =>
      createObservation({
        id: `blq-${idx + 1}`,
        time: t * timeMult,
        concentration: 0,
        rawConcentration: 'BLQ',
        blq: true,
      }),
    ),
    ...args.quantTimes.map((t, idx) => {
      const c = scale * evaluateBatemanFactor(args.ka, args.ke, t - args.tLag);
      return createObservation({
        id: `q-${idx + 1}`,
        time: t * timeMult,
        concentration: c,
      });
    }),
  ];

  return createBlankProfile({
    id: 'synth-1c-lag',
    subjectId: 'SYNTH-1C-LAG',
    units: { time: args.timeUnit ?? 'h', concentration: 'mg/L', dose: 'mg' },
    dosingEvents: [{ id: 'dose-1', time: 0, amount: doseMg }],
    observations,
  });
}

function buildSyntheticTwoCompLagProfile(args: {
  readonly doseMg?: number;
  readonly vc?: number;
  readonly k10: number;
  readonly k12: number;
  readonly k21: number;
  readonly ka: number;
  readonly tLag: number;
  readonly quantTimes: readonly number[];
  readonly blqTimes?: readonly number[];
}): ConcentrationTimeProfile {
  const doseMg = args.doseMg ?? 500;
  const vc = args.vc ?? 10;
  const scale = doseMg / vc;

  const observations = [
    ...(args.blqTimes ?? []).map((t, idx) =>
      createObservation({
        id: `blq-${idx + 1}`,
        time: t,
        concentration: 0,
        rawConcentration: 'BLQ',
        blq: true,
      }),
    ),
    ...args.quantTimes.map((t, idx) => {
      const c =
        scale *
        evaluateTwoCompExtravascularUnit(
          args.k10,
          args.k12,
          args.k21,
          args.ka,
          t - args.tLag,
        );
      return createObservation({
        id: `q-${idx + 1}`,
        time: t,
        concentration: c,
      });
    }),
  ];

  return createBlankProfile({
    id: 'synth-2c-lag',
    subjectId: 'SYNTH-2C-LAG',
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    dosingEvents: [{ id: 'dose-1', time: 0, amount: doseMg }],
    observations,
  });
}

function buildSyntheticMmLagProfile(args: {
  readonly doseMg?: number;
  readonly vd?: number;
  readonly vmax: number;
  readonly km: number;
  readonly ka: number;
  readonly tLag: number;
  readonly quantTimes: readonly number[];
  readonly blqTimes?: readonly number[];
}): ConcentrationTimeProfile {
  const doseMg = args.doseMg ?? 1000;
  const vd = args.vd ?? 40;
  const doseOverVd = doseMg / vd;
  const vm = args.vmax / vd;
  const concs = solveMichaelisMentenExtravascular(
    { doseOverVd, vm, km: args.km, ka: args.ka, tLag: args.tLag },
    args.quantTimes,
  );

  const observations = [
    ...(args.blqTimes ?? []).map((t, idx) =>
      createObservation({
        id: `blq-${idx + 1}`,
        time: t,
        concentration: 0,
        rawConcentration: 'BLQ',
        blq: true,
      }),
    ),
    ...args.quantTimes.map((t, idx) =>
      createObservation({
        id: `q-${idx + 1}`,
        time: t,
        concentration: concs[idx]!,
      }),
    ),
  ];

  return createBlankProfile({
    id: 'synth-mm-lag',
    subjectId: 'SYNTH-MM-LAG',
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    dosingEvents: [{ id: 'dose-1', time: 0, amount: doseMg }],
    observations,
  });
}

describe('V2.2 Absorption Lag Time (t_lag) — Seam 1 Pure PK Engine', () => {
  it('returns C(t) = 0 for all t <= t_lag and exact shifted positive concentrations for t > t_lag', () => {
    const profile = loadPresetProfile('1comp-oral-tlag');
    const result = identifyModels(profile);
    const cand = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    const tLag = getCandidateLagTimeBase(cand)!;

    expect(tLag).toBeCloseTo(1.25, 2);
    expect(evaluateCandidateDisplay(cand, 0)).toBe(0);
    expect(evaluateCandidateDisplay(cand, 0.5)).toBe(0);
    expect(evaluateCandidateDisplay(cand, tLag)).toBe(0);
    expect(evaluateCandidateDisplay(cand, tLag + 0.25)).toBeGreaterThan(0);
  });

  it('matches analytical dC/d(t_lag) sensitivities against central finite differences across 1-Comp, 2-Comp, and MM Extravascular', () => {
    const h = 1e-6;
    const t = 2.4;
    const tLag = 1.1;

    // 1-Comp Bateman
    const d1Analytic = -evaluateBatemanTimeDerivative(1.4, 0.12, t - tLag);
    const d1Numeric =
      (evaluateBatemanFactor(1.4, 0.12, t - (tLag + h)) -
        evaluateBatemanFactor(1.4, 0.12, t - (tLag - h))) /
      (2 * h);
    expect(relError(d1Analytic, d1Numeric)).toBeLessThan(1e-6);

    // 2-Comp Extravascular
    const d2Analytic = -evaluateTwoCompExtravascularTimeDerivative(0.25, 0.6, 0.3, 3.0, t - tLag);
    const d2Numeric =
      (evaluateTwoCompExtravascularUnit(0.25, 0.6, 0.3, 3.0, t - (tLag + h)) -
        evaluateTwoCompExtravascularUnit(0.25, 0.6, 0.3, 3.0, t - (tLag - h))) /
      (2 * h);
    expect(relError(d2Analytic, d2Numeric)).toBeLessThan(1e-6);

    // 1-Comp MM Extravascular RK4 forward sensitivity
    const mmParams = { doseOverVd: 25, vm: 2.0, km: 4.0, ka: 1.5, tLag };
    const { sensitivities } = solveMichaelisMentenExtravascularWithSensitivities(mmParams, [t]);
    const cPlus = solveMichaelisMentenExtravascular({ ...mmParams, tLag: tLag + h }, [t])[0]!;
    const cMinus = solveMichaelisMentenExtravascular({ ...mmParams, tLag: tLag - h }, [t])[0]!;
    const dMmNumeric = (cPlus - cMinus) / (2 * h);
    expect(relError(sensitivities[0]![4]!, dMmNumeric)).toBeLessThan(1e-5);
  });

  it('recovers 1-Comp Extravascular +t_lag parameters within < 1% error on noiseless data with leading post-dose BLQ', () => {
    const profile = buildSyntheticOneCompLagProfile({
      doseMg: 500,
      vd: 25,
      ka: 1.4,
      ke: 0.12,
      tLag: 1.25,
      blqTimes: [0, 0.5, 1.0],
      quantTimes: [1.5, 1.75, 2, 2.5, 3, 4, 6, 8, 12, 16, 24],
    });

    const result = identifyModels(profile);
    expect(result.lagTime.candidatesActivated).toBe(true);
    expect(result.lagTime.triggerReason).toBe('leading-post-dose-blq');
    expect(result.recommendedModelId).toBe('1comp-extravascular-tlag');

    const winner = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    expect(winner.identifiable).toBe(true);
    expect(winner.parameterCount).toBe(4);
    expect(relError(winner.parameters!.tLag.base!, 1.25)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.ka.base!, 1.4)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.k10.base!, 0.12)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.vd.base!, 25)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.cl.base!, 3.0)).toBeLessThan(0.01);
    expect(winner.parameters!.tLag.seDisplay).not.toBeNull();
    expect(winner.parameters!.tLag.cvPercent).not.toBeNull();
    expect(winner.parameters!.tLag.ci95Display).not.toBeNull();
  });

  it('auto-detects delayed rising onset without leading BLQ Observations and recovers 1-Comp +t_lag < 1%', () => {
    const profile = buildSyntheticOneCompLagProfile({
      doseMg: 400,
      vd: 20,
      ka: 1.8,
      ke: 0.1,
      tLag: 0.8,
      blqTimes: [0],
      quantTimes: [1.0, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 18, 24],
    });

    const result = identifyModels(profile);
    expect(result.lagTime.candidatesActivated).toBe(true);
    expect(result.lagTime.triggerReason).toBe('delayed-rising-onset');
    expect(result.recommendedModelId).toBe('1comp-extravascular-tlag');

    const winner = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    expect(relError(winner.parameters!.tLag.base!, 0.8)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.ka.base!, 1.8)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.k10.base!, 0.1)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.vd.base!, 20)).toBeLessThan(0.01);
  });

  it('recovers 2-Comp Extravascular +t_lag parameters (t_lag, ka, Vc/F, V2/F, CL/F, Q/F) within < 1% error', () => {
    const profile = buildSyntheticTwoCompLagProfile({
      doseMg: 500,
      vc: 10,
      k10: 0.25, // CL/F = 2.5
      k12: 0.6, // Q/F = 6.0
      k21: 0.3, // V2/F = 20
      ka: 3.0,
      tLag: 1.0,
      blqTimes: [0, 0.5, 0.75],
      quantTimes: [1.15, 1.3, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0, 7.0, 9.0, 13.0, 17.0, 25.0, 37.0],
    });

    const result = identifyModels(profile);
    expect(result.lagTime.candidatesActivated).toBe(true);
    expect(result.recommendedModelId).toBe('2comp-extravascular-tlag');

    const winner = result.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!;
    expect(winner.identifiable).toBe(true);
    expect(winner.parameterCount).toBe(6);
    expect(relError(winner.parameters!.tLag.base!, 1.0)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.ka.base!, 3.0)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.vc.base!, 10)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.v2.base!, 20)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.cl.base!, 2.5)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.q.base!, 6.0)).toBeLessThan(0.01);
  });

  it('recovers 1-Comp Michaelis-Menten Extravascular +t_lag parameters (t_lag, Vmax/F, Km, Vd/F, ka) within < 1% error', () => {
    const profile = buildSyntheticMmLagProfile({
      doseMg: 1000,
      vd: 40,
      vmax: 80,
      km: 4.0,
      ka: 1.5,
      tLag: 1.0,
      blqTimes: [0, 0.5],
      quantTimes: [1.25, 1.5, 2.0, 2.5, 3.5, 5.0, 7.0, 9.0, 11.0, 13.0, 15.0, 17.0, 19.0, 22.0],
    });

    const result = identifyModels(profile);
    expect(result.lagTime.candidatesActivated).toBe(true);
    expect(result.recommendedModelId).toBe('1comp-mm-extravascular-tlag');

    const winner = result.candidates.find((c) => c.modelId === '1comp-mm-extravascular-tlag')!;
    expect(winner.identifiable).toBe(true);
    expect(winner.parameterCount).toBe(5);
    expect(relError(winner.parameters!.tLag.base!, 1.0)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.vmax.base!, 80)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.km.base!, 4.0)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.vd.base!, 40)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.ka.base!, 1.5)).toBeLessThan(0.01);
  });

  it('automatically suppresses +t_lag candidates on clean immediate-release 1-Comp and 2-Comp Oral profiles', () => {
    for (const presetId of ['1comp-oral', '2comp-oral'] as const) {
      const result = identifyModels(loadPresetProfile(presetId));
      expect(result.lagTime.mode).toBe('auto');
      expect(result.lagTime.candidatesActivated).toBe(false);
      expect(result.lagTime.onsetDelayDetected).toBe(false);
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

  it('honors manual include and exclude lagTimeMode overrides on both immediate-release and delayed profiles', () => {
    const irProfile = loadPresetProfile('1comp-oral');
    const irIncluded = identifyModels(irProfile, { lagTimeMode: 'include' });
    expect(irIncluded.lagTime.mode).toBe('include');
    expect(irIncluded.lagTime.candidatesActivated).toBe(true);
    expect(irIncluded.candidates.some((c) => c.modelId === '1comp-extravascular-tlag')).toBe(true);
    expect(irIncluded.candidates.some((c) => c.modelId === '2comp-extravascular-tlag')).toBe(true);
    expect(irIncluded.candidates.some((c) => c.modelId === '1comp-mm-extravascular-tlag')).toBe(true);
    // On a true immediate-release profile, baseline 1-Comp Extravascular still wins AICc
    expect(irIncluded.recommendedModelId).toBe('1comp-extravascular');

    const delayedProfile = loadPresetProfile('1comp-oral-tlag');
    const delayedExcluded = identifyModels(delayedProfile, { lagTimeMode: 'exclude' });
    expect(delayedExcluded.lagTime.mode).toBe('exclude');
    expect(delayedExcluded.lagTime.candidatesActivated).toBe(false);
    expect(delayedExcluded.candidates.some((c) => isLagTimeModelId(c.modelId))).toBe(false);
  });

  it('enforces strict [0, t_first,quant) optimization bounds and skips +t_lag when t_first,quant = 0', () => {
    // Immediate-release profile forced to include -> t_lag stays >= 0 and < t_first,quant, flagging boundary collapse
    const irIncluded = identifyModels(loadPresetProfile('1comp-oral'), { lagTimeMode: 'include' });
    const lag1c = irIncluded.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    const tFirst = irIncluded.routeInference.tFirstBase;
    const fittedLag = getCandidateLagTimeBase(lag1c)!;
    expect(fittedLag).toBeGreaterThanOrEqual(0);
    expect(fittedLag).toBeLessThan(tFirst);
    expect(lag1c.warnings.some((w) => w.code === 'LAG_TIME_BOUNDARY')).toBe(true);
    expect(lag1c.identifiable).toBe(false);

    // Profile with quantifiable observation at t = 0 -> +t_lag candidates skipped cleanly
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
    const t0Res = identifyModels(t0QuantProfile);
    for (const id of [
      '1comp-extravascular-tlag',
      '2comp-extravascular-tlag',
      '1comp-mm-extravascular-tlag',
    ] as const) {
      const cand = t0Res.candidates.find((c) => c.modelId === id)!;
      expect(cand.status).toBe('skipped');
      expect(cand.skipReason).toMatch(/t > 0/i);
    }
  });

  it('enforces ADR-0007 minimum active Observation thresholds (5 for 1-Comp, 6 for MM, 7 for 2-Comp +t_lag)', () => {
    const fourObs = buildSyntheticOneCompLagProfile({
      ka: 1.4,
      ke: 0.12,
      tLag: 1.0,
      blqTimes: [0.5],
      quantTimes: [1.5, 3.0, 6.0, 12.0],
    });
    const res4 = identifyModels(fourObs, { routeOverride: 'extravascular', lagTimeMode: 'include' });
    expect(res4.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!.status).toBe('skipped');
    expect(res4.candidates.find((c) => c.modelId === '1comp-mm-extravascular-tlag')!.status).toBe('skipped');
    expect(res4.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!.status).toBe('skipped');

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
    expect(res5.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!.status).toBe('skipped');

    const sixObs = buildSyntheticOneCompLagProfile({
      ka: 1.4,
      ke: 0.12,
      tLag: 1.0,
      blqTimes: [0.5],
      quantTimes: [1.5, 2.0, 3.0, 5.0, 8.0, 16.0],
    });
    const res6 = identifyModels(sixObs, { routeOverride: 'extravascular', lagTimeMode: 'include' });
    expect(res6.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!.status).toBe('fitted');
    expect(res6.candidates.find((c) => c.modelId === '1comp-mm-extravascular-tlag')!.status).toBe('fitted');
    expect(res6.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!.status).toBe('skipped');
  });

  it('auto-activates and wins with 1-Comp Extravascular (+t_lag) on the built-in Delayed-Absorption Oral preset', () => {
    const profile = loadPresetProfile('1comp-oral-tlag');
    const result = identifyModels(profile);

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.lagTime.candidatesActivated).toBe(true);
    expect(result.lagTime.triggerReason).toBe('leading-post-dose-blq');
    expect(result.recommendedModelId).toBe('1comp-extravascular-tlag');

    const winner = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    expect(relError(winner.parameters!.tLag.display!, 1.25)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.ka.display!, 1.4)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.k10.display!, 0.12)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.vd.display!, 25)).toBeLessThan(0.01);
    expect(relError(winner.parameters!.cl.display!, 3.0)).toBeLessThan(0.01);

    // Deterministic bit-identical repeatability
    expect(identifyModels(profile)).toEqual(result);
  });

  it('reports t_lag in profile display time units (minutes) and emits time-shifted (t - t_lag) Derivation Trace', () => {
    const profileMin = buildSyntheticOneCompLagProfile({
      ka: 1.4,
      ke: 0.12,
      tLag: 1.25, // 75 min
      blqTimes: [0, 0.5, 1.0],
      quantTimes: [1.5, 1.75, 2, 2.5, 3, 4, 6, 8, 12, 16, 24],
      timeUnit: 'min',
    });

    const result = identifyModels(profileMin);
    const winner = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    expect(winner.parameters!.tLag.unit).toBe('min');
    expect(relError(winner.parameters!.tLag.display!, 75)).toBeLessThan(0.01);

    const modelIdStep = result.derivationTrace.sections[0]!.steps.find(
      (s) => s.id === 'model-id-lag-time',
    );
    expect(modelIdStep).toBeDefined();
    expect(modelIdStep!.notes.join(' ')).toMatch(/post-dose BLQ/i);

    const eqStep = winner.derivationTrace.sections[0]!.steps.find(
      (s) => s.id === 'comp-model-equation',
    )!;
    expect(eqStep.symbolicLatex).toContain('t - t_{\\text{lag}}');
    expect(eqStep.substitutedLatex).toContain('t - ');
    expect(eqStep.intermediates.some((i) => i.symbolLatex === 't_{\\text{lag}}')).toBe(true);
  });

  it('auto-detects delayed rising onset without leading BLQs for 2-Comp and MM Extravascular and renders valid KaTeX traces', () => {
    const twoCompNoBlq = buildSyntheticTwoCompLagProfile({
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
    const res2c = identifyModels(twoCompNoBlq);
    expect(res2c.lagTime.triggerReason).toBe('delayed-rising-onset');
    expect(res2c.recommendedModelId).toBe('2comp-extravascular-tlag');
    const win2c = res2c.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!;
    expect(relError(win2c.parameters!.tLag.base!, 1.0)).toBeLessThan(0.01);

    const mmNoBlq = buildSyntheticMmLagProfile({
      doseMg: 1000,
      vd: 40,
      vmax: 80,
      km: 4.0,
      ka: 1.5,
      tLag: 1.0,
      blqTimes: [0],
      quantTimes: [1.25, 1.5, 2.0, 2.5, 3.5, 5.0, 7.0, 9.0, 11.0, 13.0, 15.0, 17.0, 19.0, 22.0],
    });
    const resMm = identifyModels(mmNoBlq);
    expect(resMm.lagTime.triggerReason).toBe('delayed-rising-onset');
    expect(resMm.recommendedModelId).toBe('1comp-mm-extravascular-tlag');
    const winMm = resMm.candidates.find((c) => c.modelId === '1comp-mm-extravascular-tlag')!;
    expect(relError(winMm.parameters!.tLag.base!, 1.0)).toBeLessThan(0.01);

    // Every emitted LaTeX formula across 2-Comp +t_lag and MM +t_lag must compile cleanly in strict KaTeX
    for (const trace of [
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

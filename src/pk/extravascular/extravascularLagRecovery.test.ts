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
  getDerivedDisplayUnits,
  identifyModels,
  loadPresetProfile,
  shiftTerminalPhaseByLag,
  solveMichaelisMentenExtravascular,
  solveMichaelisMentenExtravascularWithSensitivities,
  type ConcentrationTimeProfile,
  type TerminalPhaseResult,
} from '../index';

function relError(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.abs(expected);
}

export function buildSyntheticOneCompLagProfile(args: {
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
    ...args.quantTimes.map((t, idx) =>
      createObservation({
        id: `q-${idx + 1}`,
        time: t * timeMult,
        concentration: scale * evaluateBatemanFactor(args.ka, args.ke, t - args.tLag),
      }),
    ),
  ];

  return createBlankProfile({
    id: 'synth-1c-lag',
    subjectId: 'SYNTH-1C-LAG',
    units: { time: args.timeUnit ?? 'h', concentration: 'mg/L', dose: 'mg' },
    dosingEvents: [{ id: 'dose-1', time: 0, amount: doseMg }],
    observations,
  });
}

export function buildSyntheticTwoCompLagProfile(args: {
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
    ...args.quantTimes.map((t, idx) =>
      createObservation({
        id: `q-${idx + 1}`,
        time: t,
        concentration:
          scale *
          evaluateTwoCompExtravascularUnit(
            args.k10,
            args.k12,
            args.k21,
            args.ka,
            t - args.tLag,
          ),
      }),
    ),
  ];

  return createBlankProfile({
    id: 'synth-2c-lag',
    subjectId: 'SYNTH-2C-LAG',
    units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    dosingEvents: [{ id: 'dose-1', time: 0, amount: doseMg }],
    observations,
  });
}

export function buildSyntheticMmLagProfile(args: {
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
  const concs = solveMichaelisMentenExtravascular(
    { doseOverVd: doseMg / vd, vm: args.vmax / vd, km: args.km, ka: args.ka, tLag: args.tLag },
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

describe('V2.2 Absorption Lag Time (t_lag) — Evaluation, Sensitivities & Parameter Recovery (Seam 1)', () => {
  it('returns C(t) = 0 for all t <= t_lag and positive time-shifted concentrations for t > t_lag', () => {
    const result = identifyModels(loadPresetProfile('1comp-oral-tlag'));
    const cand = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    const tLag = getCandidateLagTimeBase(cand)!;

    expect(tLag).toBeCloseTo(1.25, 2);
    expect(evaluateCandidateDisplay(cand, 0)).toBe(0);
    expect(evaluateCandidateDisplay(cand, 0.5)).toBe(0);
    expect(evaluateCandidateDisplay(cand, tLag)).toBe(0);
    expect(evaluateCandidateDisplay(cand, tLag + 0.25)).toBeGreaterThan(0);
  });

  it('matches analytical dC/d(t_lag) sensitivities against central finite differences across 1-Comp, 2-Comp, and MM', () => {
    const h = 1e-6;
    const t = 2.4;
    const tLag = 1.1;

    const d1Analytic = -evaluateBatemanTimeDerivative(1.4, 0.12, t - tLag);
    const d1Numeric =
      (evaluateBatemanFactor(1.4, 0.12, t - (tLag + h)) -
        evaluateBatemanFactor(1.4, 0.12, t - (tLag - h))) /
      (2 * h);
    expect(relError(d1Analytic, d1Numeric)).toBeLessThan(1e-6);

    const d2Analytic = -evaluateTwoCompExtravascularTimeDerivative(0.25, 0.6, 0.3, 3.0, t - tLag);
    const d2Numeric =
      (evaluateTwoCompExtravascularUnit(0.25, 0.6, 0.3, 3.0, t - (tLag + h)) -
        evaluateTwoCompExtravascularUnit(0.25, 0.6, 0.3, 3.0, t - (tLag - h))) /
      (2 * h);
    expect(relError(d2Analytic, d2Numeric)).toBeLessThan(1e-6);

    const mmParams = { doseOverVd: 25, vm: 2.0, km: 4.0, ka: 1.5, tLag };
    const { sensitivities } = solveMichaelisMentenExtravascularWithSensitivities(mmParams, [t]);
    const cPlus = solveMichaelisMentenExtravascular({ ...mmParams, tLag: tLag + h }, [t])[0]!;
    const cMinus = solveMichaelisMentenExtravascular({ ...mmParams, tLag: tLag - h }, [t])[0]!;
    expect(relError(sensitivities[0]![4]!, (cPlus - cMinus) / (2 * h))).toBeLessThan(1e-5);
  });

  it('shifts Terminal Phase intercept by slope * t_lag for Stage-1 double Feathering on shifted observations', () => {
    const du = getDerivedDisplayUnits({ time: 'h', concentration: 'mg/L', dose: 'mg' });
    const term: TerminalPhaseResult = {
      mode: 'auto',
      status: 'valid',
      autoSelectedIds: ['a', 'b', 'c'],
      selectedIds: ['a', 'b', 'c'],
      candidates: [],
      pointCount: 3,
      slopeBase: -0.2,
      interceptBase: 3.0,
      rSquared: 1,
      adjustedRSquared: 1,
      timeRangeBase: [6, 24],
      timeRangeDisplay: [6, 24],
      regressionDisplay: { interceptLn: 3.0, lambdaZ: 0.2, tStart: 6, tEnd: 24 },
    };
    const shifted = shiftTerminalPhaseByLag(term, 1.5, du);
    expect(shifted.interceptBase).toBeCloseTo(2.7, 10);
    expect(shifted.regressionDisplay?.interceptLn).toBeCloseTo(2.7, 10);
    expect(shifted.timeRangeBase).toEqual([4.5, 22.5]);
  });

  it('recovers 1-Comp Extravascular +t_lag parameters within < 1% error on noiseless delayed data', () => {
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

  it('recovers 2-Comp Extravascular +t_lag parameters within < 1% error on noiseless delayed data', () => {
    const profile = buildSyntheticTwoCompLagProfile({
      doseMg: 500,
      vc: 10,
      k10: 0.25,
      k12: 0.6,
      k21: 0.3,
      ka: 3.0,
      tLag: 1.0,
      blqTimes: [0, 0.5, 0.75],
      quantTimes: [1.15, 1.3, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0, 7.0, 9.0, 13.0, 17.0, 25.0, 37.0],
    });

    const result = identifyModels(profile);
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

  it('recovers 1-Comp Michaelis-Menten Extravascular +t_lag parameters within < 1% error on noiseless delayed data', () => {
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
});

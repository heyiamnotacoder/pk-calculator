import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  deriveNonLinearEliminationAlert,
  evaluateBatemanFactor,
  evaluateCandidateDisplay,
  identifyModels,
  loadPresetProfile,
  solveMichaelisMentenExtravascular,
  solveMichaelisMentenIvBolus,
  solveMichaelisMentenIvInfusion,
} from '../index';
import { studentTCritical95 } from '../fitting/statistics';

function relativeErrorPct(actual: number | null, expected: number): number {
  if (actual === null) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

describe('Michaelis–Menten Model Identification & Weighted LM Fitting (Seam 1)', () => {
  it('identifies the built-in Michaelis–Menten preset over 1-comp and 2-comp linear by AICc and recovers Vmax, Km, Vd within < 0.5%', () => {
    // Built-in preset truth: D = 1000 mg, Vd = 40 L, Vmax = 80 mg/h, Km = 4.0 mg/L
    const result = identifyModels(loadPresetProfile('1comp-michaelis-menten'));
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-bolus')!;

    expect(result.recommendedModelId).toBe('1comp-mm-iv-bolus');
    expect(mm.status).toBe('fitted');
    expect(mm.identifiable).toBe(true);
    expect(mm.metrics!.aicc!).toBeLessThan(oneComp.metrics!.aicc!);
    expect(mm.metrics!.aicc!).toBeLessThan(twoComp.metrics!.aicc!);

    const p = mm.parameters!;
    expect(relativeErrorPct(p.vmax.display, 80)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.km.display, 4.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.vd.display, 40)).toBeLessThan(0.5);
    expect(p.vmax.unit).toBe('mg/h');
    expect(p.km.unit).toBe('mg/L');
    expect(p.vd.unit).toBe('L');
    expect(p.cl.display).toBeNull();
    expect(p.tHalfBeta.display).toBeNull();

    const alert = deriveNonLinearEliminationAlert(result);
    expect(alert.active).toBe(true);
    expect(alert.message).toMatch(/concentration-dependent/i);
  });

  it('recovers synthetic noiseless MM IV Bolus parameters within < 0.5% and beats linear models by AICc', () => {
    const times = [0.5, 1, 2, 4, 6, 8, 10, 12, 15, 18, 22];
    const concs = solveMichaelisMentenIvBolus({ c0: 20, vm: 1.5, km: 3.0 }, times);
    const profile = createBlankProfile({
      id: 'synth-mm-bolus',
      subjectId: 'SYNTH-MM-IVB',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 600 }],
      observations: times.map((t, i) =>
        createObservation({ id: `obs-${i + 1}`, time: t, concentration: concs[i]! }),
      ),
    });

    const result = identifyModels(profile);
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-bolus')!;

    expect(result.recommendedModelId).toBe('1comp-mm-iv-bolus');
    expect(mm.metrics!.aicc!).toBeLessThan(oneComp.metrics!.aicc!);
    expect(mm.metrics!.aicc!).toBeLessThan(twoComp.metrics!.aicc!);
    expect(relativeErrorPct(mm.parameters!.vmax.display, 45)).toBeLessThan(0.5);
    expect(relativeErrorPct(mm.parameters!.km.display, 3.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(mm.parameters!.vd.display, 30)).toBeLessThan(0.5);
  });

  it('recovers synthetic noiseless MM IV Infusion parameters within < 0.5%, infers T_inf, and beats linear models by AICc', () => {
    const times = [0.5, 1, 1.5, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22];
    const concs = solveMichaelisMentenIvInfusion(
      { doseOverVd: 25, vm: 2.0, km: 4.0, infusionDuration: 2.0 },
      times,
    );
    const profile = createBlankProfile({
      id: 'synth-mm-infusion',
      subjectId: 'SYNTH-MM-INF',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1000 }],
      observations: [
        createObservation({ id: 'obs-0', time: 0, concentration: 0, rawConcentration: '0', blq: true }),
        ...times.map((t, i) =>
          createObservation({ id: `obs-${i + 1}`, time: t, concentration: concs[i]! }),
        ),
      ],
    });

    const result = identifyModels(profile);
    const mmInf = result.candidates.find((c) => c.modelId === '1comp-mm-iv-infusion')!;
    const oneCompInf = result.candidates.find((c) => c.modelId === '1comp-iv-infusion')!;
    const twoCompInf = result.candidates.find((c) => c.modelId === '2comp-iv-infusion')!;

    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.routeInference.effectiveInfusionDurationDisplay).toBeCloseTo(2.0, 2);
    expect(result.recommendedModelId).toBe('1comp-mm-iv-infusion');
    expect(mmInf.metrics!.aicc!).toBeLessThan(oneCompInf.metrics!.aicc!);
    expect(mmInf.metrics!.aicc!).toBeLessThan(twoCompInf.metrics!.aicc!);
    expect(relativeErrorPct(mmInf.parameters!.vmax.display, 80)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmInf.parameters!.km.display, 4.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmInf.parameters!.vd.display, 40)).toBeLessThan(0.5);
  });

  it('recovers unsampled T_inf and MM IV Infusion parameters within < 0.5% when infusion ends between sample times', () => {
    const times = [0.5, 1, 1.5, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20];
    const concs = solveMichaelisMentenIvInfusion(
      { doseOverVd: 25, vm: 2.0, km: 4.0, infusionDuration: 1.75 },
      times,
    );
    const profile = createBlankProfile({
      id: 'synth-mm-inf-unsampled',
      subjectId: 'SYNTH-MM-INF-U',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1000 }],
      observations: times.map((t, i) =>
        createObservation({ id: `obs-${i + 1}`, time: t, concentration: concs[i]! }),
      ),
    });

    const result = identifyModels(profile);
    const mmInf = result.candidates.find((c) => c.modelId === '1comp-mm-iv-infusion')!;
    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.recommendedModelId).toBe('1comp-mm-iv-infusion');
    expect(
      relativeErrorPct(result.routeInference.effectiveInfusionDurationDisplay, 1.75),
    ).toBeLessThan(0.5);
    expect(relativeErrorPct(mmInf.parameters!.vmax.display, 80)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmInf.parameters!.km.display, 4.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmInf.parameters!.vd.display, 40)).toBeLessThan(0.5);
  });

  it('recovers synthetic noiseless MM Extravascular Apparent Parameters (Vmax/F, Km, Vd/F, ka) within < 0.5% and beats linear oral by AICc', () => {
    const times = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22];
    const concs = solveMichaelisMentenExtravascular(
      { doseOverVd: 25, vm: 2.0, km: 4.0, ka: 1.2 },
      times,
    );
    const profile = createBlankProfile({
      id: 'synth-mm-oral',
      subjectId: 'SYNTH-MM-ORAL',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1000 }],
      observations: [
        createObservation({ id: 'obs-0', time: 0, concentration: null, rawConcentration: 'BLQ', blq: true }),
        ...times.map((t, i) =>
          createObservation({ id: `obs-${i + 1}`, time: t, concentration: concs[i]! }),
        ),
      ],
    });

    const result = identifyModels(profile);
    const mmOral = result.candidates.find((c) => c.modelId === '1comp-mm-extravascular')!;
    const linOral = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('1comp-mm-extravascular');
    expect(mmOral.apparentParameters).toBe(true);
    expect(mmOral.metrics!.aicc!).toBeLessThan(linOral.metrics!.aicc!);
    expect(mmOral.parameters!.vmax.symbol).toBe('Vmax/F');
    expect(mmOral.parameters!.vd.symbol).toBe('Vd/F');
    expect(relativeErrorPct(mmOral.parameters!.vmax.display, 80)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmOral.parameters!.km.display, 4.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmOral.parameters!.vd.display, 40)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmOral.parameters!.ka.display, 1.2)).toBeLessThan(0.5);
  });

  it('converts Apparent MM Extravascular Vmax/F and Vd/F to true Vmax and Vd while keeping Km invariant when F is supplied', () => {
    const times = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22];
    const concs = solveMichaelisMentenExtravascular(
      { doseOverVd: 25, vm: 2.0, km: 4.0, ka: 1.2 },
      times,
    );
    const profileWithF = createBlankProfile({
      id: 'synth-mm-oral-f',
      subjectId: 'SYNTH-MM-ORAL-F',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1000, bioavailability: 0.8 }],
      observations: times.map((t, i) =>
        createObservation({ id: `obs-${i + 1}`, time: t, concentration: concs[i]! }),
      ),
    });

    const result = identifyModels(profileWithF);
    const mmTrue = result.candidates.find((c) => c.modelId === '1comp-mm-extravascular')!;
    expect(mmTrue.apparentParameters).toBe(false);
    expect(mmTrue.parameters!.vmax.symbol).toBe('Vmax');
    expect(mmTrue.parameters!.vd.symbol).toBe('Vd');
    expect(relativeErrorPct(mmTrue.parameters!.vmax.display, 64)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmTrue.parameters!.vd.display, 32)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmTrue.parameters!.km.display, 4.0)).toBeLessThan(0.5);
  });

  it('prefers 1-Compartment Linear Extravascular over MM on a noisy linear oral profile', () => {
    const times = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 12, 16, 24];
    const noise = [1.04, 0.96, 1.03, 0.97, 1.04, 0.96, 1.03, 0.97, 1.03, 0.97, 1.02];
    const profile = createBlankProfile({
      id: 'noisy-linear-oral',
      subjectId: 'NOISY-ORAL',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 320 }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: 10 * evaluateBatemanFactor(1.5, 0.085, t) * noise[i]!,
        }),
      ),
    });

    const result = identifyModels(profile);
    expect(result.recommendedModelId).toBe('1comp-extravascular');
    expect(result.curvature.classification).toBe('linear');
  });

  it('computes finite SE, %CV, and exact Student-t 95% CI on a noisy MM profile', () => {
    const times = [0.5, 1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
    const noise = [1.03, 0.97, 1.02, 0.98, 1.03, 0.97, 1.02, 0.98, 1.03, 0.97, 1.02, 0.98];
    const clean = solveMichaelisMentenIvBolus({ c0: 25, vm: 2.0, km: 4.0 }, times);
    const profile = createBlankProfile({
      id: 'noisy-mm',
      subjectId: 'NOISY-MM',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1000 }],
      observations: times.map((t, i) =>
        createObservation({ id: `obs-${i + 1}`, time: t, concentration: clean[i]! * noise[i]! }),
      ),
    });

    const result = identifyModels(profile);
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    const vmax = mm.parameters!.vmax;
    const km = mm.parameters!.km;
    const tCrit = studentTCritical95(9)!;

    expect(vmax.seDisplay).toBeGreaterThan(0);
    expect(vmax.cvPercent).toBeLessThan(20);
    expect(vmax.ci95Display![0]).toBeCloseTo(vmax.display! - tCrit * vmax.seDisplay!, 6);
    expect(vmax.ci95Display![1]).toBeCloseTo(vmax.display! + tCrit * vmax.seDisplay!, 6);
    expect(km.seDisplay).toBeGreaterThan(0);
    expect(km.cvPercent).toBeLessThan(25);
  });

  it('converts Vmax (mass/time), Km (concentration), and Vd accurately across non-default units', () => {
    const timesHours = [0.5, 1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24];
    const concsMgL = solveMichaelisMentenIvBolus({ c0: 25, vm: 2.0, km: 4.0 }, timesHours);
    const profile = createBlankProfile({
      id: 'units-mm',
      subjectId: 'UNITS-MM',
      units: { time: 'day', concentration: 'ng/mL', dose: 'g' },
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1 }],
      observations: timesHours.map((t, i) =>
        createObservation({ id: `obs-${i + 1}`, time: t / 24, concentration: concsMgL[i]! * 1000 }),
      ),
    });

    const result = identifyModels(profile);
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    expect(result.recommendedModelId).toBe('1comp-mm-iv-bolus');
    expect(mm.parameters!.vmax.unit).toBe('g/day');
    expect(mm.parameters!.km.unit).toBe('ng/mL');
    expect(mm.parameters!.vd.unit).toBe('L');
    expect(relativeErrorPct(mm.parameters!.vmax.display, 1.92)).toBeLessThan(0.5);
    expect(relativeErrorPct(mm.parameters!.km.display, 4000)).toBeLessThan(0.5);
    expect(relativeErrorPct(mm.parameters!.vd.display, 40)).toBeLessThan(0.5);
    expect(evaluateCandidateDisplay(mm, 0)).toBeCloseTo(25_000, -1);
  });

  it('skips MM IV Bolus when fewer than 4 positive observations exist (n <= p, p = 3)', () => {
    const sparse = createBlankProfile({
      id: 'sparse-3',
      subjectId: 'SPARSE-3',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'obs-1', time: 1, concentration: 17.2 }),
        createObservation({ id: 'obs-2', time: 4, concentration: 11.0 }),
        createObservation({ id: 'obs-3', time: 12, concentration: 3.3 }),
      ],
    });
    const sparseRes = identifyModels(sparse);
    const mmSkipped = sparseRes.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    expect(mmSkipped.status).toBe('skipped');
    expect(mmSkipped.skipReason).toMatch(/at least 4 positive observations/i);
  });

  it('flags unsaturated MM collapse as unidentifiable when fitted to a purely linear IV profile', () => {
    const linearRes = identifyModels(loadPresetProfile('1comp-iv-bolus'));
    const mmOnLinear = linearRes.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    expect(linearRes.recommendedModelId).toBe('1comp-iv-bolus');
    expect(mmOnLinear.identifiable).toBe(false);
    expect(mmOnLinear.warnings.some((w) => w.code === 'UNSATURATED_MM_COLLAPSE')).toBe(true);
  });

  it('skips MM Extravascular when fewer than 5 positive observations exist (n <= p, p = 4)', () => {
    const sparseOral = createBlankProfile({
      id: 'sparse-mm-oral',
      subjectId: 'SPARSE-MM-O',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 320 }],
      observations: [
        createObservation({ id: 'obs-1', time: 0.5, concentration: 5.1 }),
        createObservation({ id: 'obs-2', time: 2, concentration: 8.4 }),
        createObservation({ id: 'obs-3', time: 6, concentration: 6.3 }),
        createObservation({ id: 'obs-4', time: 16, concentration: 2.7 }),
      ],
    });
    const res = identifyModels(sparseOral, { routeOverride: 'extravascular' });
    const mmEv = res.candidates.find((c) => c.modelId === '1comp-mm-extravascular')!;
    expect(mmEv.status).toBe('skipped');
    expect(mmEv.skipReason).toMatch(/at least 5 positive observations/i);
  });

  it('produces bit-identical deterministic outputs across repeated MM identifications', () => {
    const profile = loadPresetProfile('1comp-michaelis-menten');
    const run1 = identifyModels(profile);
    const run2 = identifyModels(profile);

    expect(run1).toEqual(run2);
    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
  });
});

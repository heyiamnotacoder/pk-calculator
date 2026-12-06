import { describe, expect, it } from 'vitest';
import {
  analyzeSemiLogCurvature,
  createBlankProfile,
  createObservation,
  deriveNonLinearEliminationAlert,
  evaluateCandidateDisplay,
  getDerivedDisplayUnits,
  identifyModels,
  loadPresetProfile,
  solveMichaelisMentenExtravascular,
  solveMichaelisMentenExtravascularWithSensitivities,
  solveMichaelisMentenIvBolus,
  solveMichaelisMentenIvBolusWithSensitivities,
  solveMichaelisMentenIvInfusion,
  solveMichaelisMentenIvInfusionWithSensitivities,
} from './index';
import { studentTCritical95 } from './statistics';

function relativeErrorPct(actual: number | null, expected: number): number {
  if (actual === null) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

/** Exact implicit solution C0 - C + Km * ln(C0 / C) = vm * t solved to 1e-13 via Newton-Raphson. */
function exactMmBolusConcentration(c0: number, vm: number, km: number, t: number): number {
  if (t <= 0) {
    return c0;
  }
  const target = c0 + km * Math.log(c0) - vm * t;
  // Bracketed Newton on f(C) = C + Km * ln(C) - target (strictly increasing for C > 0)
  let c = Math.min(c0, Math.max(1e-12, c0 * Math.exp((-vm * t) / (km + c0))));
  for (let iter = 0; iter < 60; iter += 1) {
    const f = c + km * Math.log(c) - target;
    const fp = 1 + km / c;
    const next = c - f / fp;
    c = next > 0 ? next : c * 0.5;
    if (Math.abs(f) < 1e-13 * Math.max(1, Math.abs(target))) {
      break;
    }
  }
  return c;
}

describe('1-Compartment Michaelis–Menten RK4 ODE Solver (Seam 1)', () => {
  it('matches the exact implicit IV Bolus Michaelis–Menten solution to < 1e-6 relative error across saturated and first-order regimes', () => {
    const c0 = 25;
    const vm = 2.0; // Vmax=80 mg/h, Vd=40 L
    const km = 4.0;
    const times = [0, 0.5, 1, 2, 4, 8, 12, 16, 20, 24];

    const rk4 = solveMichaelisMentenIvBolus({ c0, vm, km }, times);
    for (let i = 0; i < times.length; i += 1) {
      const exact = exactMmBolusConcentration(c0, vm, km, times[i]!);
      expect(relativeErrorPct(rk4[i]!, exact)).toBeLessThan(1e-4);
    }
  });

  it('integrates IV Infusion MM across the T_inf discontinuity and conserves total eliminated dose mass', () => {
    const doseOverVd = 25; // D=1000, Vd=40
    const vm = 2.0;
    const km = 4.0;
    const infusionDuration = 2.0;

    // Dense grid out to t = 60 h where C -> 0
    const times: number[] = [];
    for (let i = 0; i <= 1200; i += 1) {
      times.push(i * 0.05);
    }
    const concs = solveMichaelisMentenIvInfusion(
      { doseOverVd, vm, km, infusionDuration },
      times,
    );

    expect(concs[0]).toBe(0);
    // Peak occurs exactly at T_inf = 2.0 h (index 20)
    const peakIndex = concs.reduce((best, val, idx) => (val > concs[best]! ? idx : best), 0);
    expect(times[peakIndex]).toBeCloseTo(infusionDuration, 8);
    expect(concs.every((c) => Number.isFinite(c) && c >= 0)).toBe(true);

    // Mass balance: integral_0^inf (vm * C / (km + C)) dt = doseOverVd
    let eliminated = 0;
    for (let i = 1; i < times.length; i += 1) {
      const r1 = (vm * concs[i - 1]!) / (km + concs[i - 1]!);
      const r2 = (vm * concs[i]!) / (km + concs[i]!);
      eliminated += 0.5 * (r1 + r2) * (times[i]! - times[i - 1]!);
    }
    expect(relativeErrorPct(eliminated, doseOverVd)).toBeLessThan(0.05);
  });

  it('integrates Extravascular two-ODE MM with non-negativity and exact mass balance conservation', () => {
    const doseOverVd = 25;
    const vm = 2.0;
    const km = 4.0;
    const ka = 1.4;

    const times: number[] = [];
    for (let i = 0; i <= 1200; i += 1) {
      times.push(i * 0.05);
    }
    const concs = solveMichaelisMentenExtravascular({ doseOverVd, vm, km, ka }, times);

    expect(concs[0]).toBe(0);
    expect(concs.every((c) => Number.isFinite(c) && c >= 0)).toBe(true);
    const maxC = Math.max(...concs);
    expect(maxC).toBeGreaterThan(10);
    expect(concs[concs.length - 1]!).toBeLessThan(1e-4);

    let eliminated = 0;
    for (let i = 1; i < times.length; i += 1) {
      const r1 = (vm * concs[i - 1]!) / (km + concs[i - 1]!);
      const r2 = (vm * concs[i]!) / (km + concs[i]!);
      eliminated += 0.5 * (r1 + r2) * (times[i]! - times[i - 1]!);
    }
    expect(relativeErrorPct(eliminated, doseOverVd)).toBeLessThan(0.05);
  });

  it('computes forward sensitivity ODE derivatives matching central finite differences across all three routes', () => {
    const times = [0.5, 1, 2, 4, 8, 12, 18];
    const eps = 1e-5;

    // IV Bolus sensitivities: [dC/dc0, dC/dvm, dC/dkm]
    const bolusParams = { c0: 25, vm: 2.0, km: 4.0 };
    const bolusSens = solveMichaelisMentenIvBolusWithSensitivities(bolusParams, times);
    const bolusKeys = ['c0', 'vm', 'km'] as const;
    for (let j = 0; j < bolusKeys.length; j += 1) {
      const key = bolusKeys[j]!;
      const h = eps * bolusParams[key];
      const plus = solveMichaelisMentenIvBolus({ ...bolusParams, [key]: bolusParams[key] + h }, times);
      const minus = solveMichaelisMentenIvBolus({ ...bolusParams, [key]: bolusParams[key] - h }, times);
      for (let i = 0; i < times.length; i += 1) {
        const fd = (plus[i]! - minus[i]!) / (2 * h);
        expect(Math.abs(bolusSens.sensitivities[i]![j]! - fd)).toBeLessThan(
          1e-4 * Math.max(1, Math.abs(fd)),
        );
      }
    }

    // IV Infusion sensitivities: [dC/ddoseOverVd, dC/dvm, dC/dkm]
    const infParams = { doseOverVd: 25, vm: 2.0, km: 4.0, infusionDuration: 2.0 };
    const infSens = solveMichaelisMentenIvInfusionWithSensitivities(infParams, times);
    const infKeys = ['doseOverVd', 'vm', 'km'] as const;
    for (let j = 0; j < infKeys.length; j += 1) {
      const key = infKeys[j]!;
      const h = eps * infParams[key];
      const plus = solveMichaelisMentenIvInfusion({ ...infParams, [key]: infParams[key] + h }, times);
      const minus = solveMichaelisMentenIvInfusion({ ...infParams, [key]: infParams[key] - h }, times);
      for (let i = 0; i < times.length; i += 1) {
        const fd = (plus[i]! - minus[i]!) / (2 * h);
        expect(Math.abs(infSens.sensitivities[i]![j]! - fd)).toBeLessThan(
          1e-4 * Math.max(1, Math.abs(fd)),
        );
      }
    }

    // Extravascular sensitivities: [dC/ddoseOverVd, dC/dvm, dC/dkm, dC/dka]
    const evParams = { doseOverVd: 25, vm: 2.0, km: 4.0, ka: 1.5 };
    const evSens = solveMichaelisMentenExtravascularWithSensitivities(evParams, times);
    const evKeys = ['doseOverVd', 'vm', 'km', 'ka'] as const;
    for (let j = 0; j < evKeys.length; j += 1) {
      const key = evKeys[j]!;
      const h = eps * evParams[key];
      const plus = solveMichaelisMentenExtravascular({ ...evParams, [key]: evParams[key] + h }, times);
      const minus = solveMichaelisMentenExtravascular({ ...evParams, [key]: evParams[key] - h }, times);
      for (let i = 0; i < times.length; i += 1) {
        const fd = (plus[i]! - minus[i]!) / (2 * h);
        expect(Math.abs(evSens.sensitivities[i]![j]! - fd)).toBeLessThan(
          1e-4 * Math.max(1, Math.abs(fd)),
        );
      }
    }
  });
});

describe('Semi-Log Curvature Diagnostic (Seam 1)', () => {
  it('distinguishes linear, concave (2-comp), and convex (Non-Linear Elimination) presets accurately', () => {
    const linearResult = identifyModels(loadPresetProfile('1comp-iv-bolus'));
    const twoCompResult = identifyModels(loadPresetProfile('2comp-iv-bolus'));
    const mmResult = identifyModels(loadPresetProfile('1comp-michaelis-menten'));

    expect(linearResult.curvature.classification).toBe('linear');

    expect(twoCompResult.curvature.classification).toBe('concave');
    expect(twoCompResult.curvature.quadraticCoeff!).toBeGreaterThan(0);
    expect(Math.abs(twoCompResult.curvature.earlySlopeBase!)).toBeGreaterThan(
      Math.abs(twoCompResult.curvature.lateSlopeBase!),
    );

    expect(mmResult.curvature.classification).toBe('convex');
    expect(mmResult.curvature.strength).toBe('strong');
    expect(mmResult.curvature.quadraticCoeff!).toBeLessThan(0);
    expect(Math.abs(mmResult.curvature.lateSlopeBase!)).toBeGreaterThan(
      Math.abs(mmResult.curvature.earlySlopeBase!),
    );
  });

  it('does not falsely classify the 1-Compartment Linear Oral preset as convex Non-Linear Elimination', () => {
    const oralLinear = identifyModels(loadPresetProfile('1comp-oral'));
    expect(oralLinear.curvature.classification).toBe('linear');
    expect(oralLinear.recommendedModelId).toBe('1comp-extravascular');
    expect(deriveNonLinearEliminationAlert(oralLinear, null).active).toBe(false);
  });

  it('returns insufficient when fewer than 4 post-peak decay observations exist', () => {
    const du = getDerivedDisplayUnits({ time: 'h', concentration: 'mg/L', dose: 'mg' });
    const diag = analyzeSemiLogCurvature({
      activePoints: [
        { id: '1', timeHours: 1, concentrationBase: 20, lnConcBase: Math.log(20), terminalOverride: null },
        { id: '2', timeHours: 4, concentrationBase: 12, lnConcBase: Math.log(12), terminalOverride: null },
        { id: '3', timeHours: 8, concentrationBase: 5, lnConcBase: Math.log(5), terminalOverride: null },
      ],
      peak: {
        peakIndex: 0,
        tFirstBase: 1,
        tMaxBase: 1,
        cMaxBase: 20,
        trajectoryShape: 'monotonically-declining',
      },
      resolvedRoute: 'iv-bolus',
      displayUnits: du,
    });
    expect(diag.classification).toBe('insufficient');
  });
});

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
    // Linear clearance & half-life are concentration-dependent and must NOT be reported as constants
    expect(p.cl.display).toBeNull();
    expect(p.tHalfBeta.display).toBeNull();

    const alert = deriveNonLinearEliminationAlert(result, mm);
    expect(alert.active).toBe(true);
    expect(alert.message).toMatch(/concentration-dependent/i);
  });

  it('recovers synthetic noiseless MM IV Bolus parameters within < 0.5% and beats linear models by AICc', () => {
    // Ground truth: D = 600 mg, Vd = 30 L (C0 = 20 mg/L), Vmax = 45 mg/h (vm = 1.5), Km = 3.0 mg/L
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

  it('recovers synthetic noiseless MM IV Infusion parameters within < 0.5%, infers T_inf, and beats linear infusion & oral models by AICc', () => {
    // Ground truth: D = 1000 mg over T_inf = 2 h, Vd = 40 L (doseOverVd = 25), Vmax = 80 mg/h (vm = 2), Km = 4 mg/L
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
    expect(result.curvature.classification).toBe('convex');
    expect(mmInf.metrics!.aicc!).toBeLessThan(oneCompInf.metrics!.aicc!);
    expect(mmInf.metrics!.aicc!).toBeLessThan(twoCompInf.metrics!.aicc!);
    expect(relativeErrorPct(mmInf.parameters!.vmax.display, 80)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmInf.parameters!.km.display, 4.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmInf.parameters!.vd.display, 40)).toBeLessThan(0.5);
  });

  it('recovers synthetic noiseless MM Extravascular (Oral) parameters within < 0.5%, reports Apparent Vmax/F & Vd/F, and converts to true Vmax & Vd when F is given', () => {
    // Ground truth: D = 1000 mg, F = 0.8 (effective D = 800 mg), Vd = 32 L -> Vd/F = 40 L,
    // Vmax = 64 mg/h -> Vmax/F = 80 mg/h (vm = Vmax/Vd = 2.0), Km = 4.0 mg/L, ka = 1.2 h^-1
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

    const resultApparent = identifyModels(profile);
    const mmOral = resultApparent.candidates.find((c) => c.modelId === '1comp-mm-extravascular')!;
    const linOral = resultApparent.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(resultApparent.routeInference.resolvedRoute).toBe('extravascular');
    expect(resultApparent.recommendedModelId).toBe('1comp-mm-extravascular');
    expect(resultApparent.curvature.classification).toBe('convex');
    expect(mmOral.apparentParameters).toBe(true);
    expect(mmOral.metrics!.aicc!).toBeLessThan(linOral.metrics!.aicc!);

    expect(mmOral.parameters!.vmax.symbol).toBe('Vmax/F');
    expect(mmOral.parameters!.vd.symbol).toBe('Vd/F');
    expect(mmOral.parameters!.km.symbol).toBe('Km');
    expect(relativeErrorPct(mmOral.parameters!.vmax.display, 80)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmOral.parameters!.km.display, 4.0)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmOral.parameters!.vd.display, 40)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmOral.parameters!.ka.display, 1.2)).toBeLessThan(0.5);

    // Supply bioavailability F = 0.8 -> true Vmax = 64 mg/h, true Vd = 32 L, Km unchanged at 4.0 mg/L
    const profileWithF = {
      ...profile,
      dosingEvents: [{ ...profile.dosingEvents[0]!, bioavailability: 0.8 }],
    };
    const resultTrue = identifyModels(profileWithF);
    const mmTrue = resultTrue.candidates.find((c) => c.modelId === '1comp-mm-extravascular')!;
    expect(mmTrue.apparentParameters).toBe(false);
    expect(mmTrue.parameters!.vmax.symbol).toBe('Vmax');
    expect(mmTrue.parameters!.vd.symbol).toBe('Vd');
    expect(relativeErrorPct(mmTrue.parameters!.vmax.display, 64)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmTrue.parameters!.vd.display, 32)).toBeLessThan(0.5);
    expect(relativeErrorPct(mmTrue.parameters!.km.display, 4.0)).toBeLessThan(0.5);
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
    const tCrit = studentTCritical95(9)!; // n=12, p=3 -> df=9

    expect(vmax.seDisplay).toBeGreaterThan(0);
    expect(vmax.cvPercent).toBeLessThan(20);
    expect(vmax.ci95Display![0]).toBeCloseTo(vmax.display! - tCrit * vmax.seDisplay!, 6);
    expect(vmax.ci95Display![1]).toBeCloseTo(vmax.display! + tCrit * vmax.seDisplay!, 6);

    expect(km.seDisplay).toBeGreaterThan(0);
    expect(km.cvPercent).toBeLessThan(25);
  });

  it('converts Vmax (mass/time), Km (concentration), and Vd accurately across non-default units', () => {
    // Same MM bolus profile expressed in day, ng/mL, and g (1 g = 1000 mg; 1 mg/L = 1000 ng/mL; 1 day = 24 h)
    // True Vmax = 80 mg/h = 0.08 * 24 = 1.92 g/day; Km = 4 mg/L = 4000 ng/mL; Vd = 40 L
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

  it('skips MM IV when fewer than 4 observations exist and flags unsaturated MM collapse on linear profiles', () => {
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

    const linearRes = identifyModels(loadPresetProfile('1comp-iv-bolus'));
    const mmOnLinear = linearRes.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    expect(linearRes.recommendedModelId).toBe('1comp-iv-bolus');
    expect(mmOnLinear.identifiable).toBe(false);
  });

  it('recovers unsampled T_inf and MM IV Infusion parameters within < 0.5% when infusion ends between sample times', () => {
    // Ground truth: D = 1000 mg, T_inf = 1.75 h (not on sample grid), Vd = 40 L, Vmax = 80 mg/h, Km = 4 mg/L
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

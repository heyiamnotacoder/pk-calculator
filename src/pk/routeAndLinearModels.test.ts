import { describe, expect, it } from 'vitest';
import {
  computeNca,
  createBlankProfile,
  createObservation,
  evaluateCandidateDisplay,
  identifyModels,
  loadPresetProfile,
} from './index';

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

function twoCompInfusionConc(args: {
  readonly dose: number;
  readonly tInf: number;
  readonly A: number;
  readonly alpha: number;
  readonly B: number;
  readonly beta: number;
  readonly t: number;
}): number {
  const { tInf, A, alpha, B, beta, t } = args;
  const tIn = Math.min(t, tInf);
  const tPost = Math.max(0, t - tInf);
  return (
    (A / (alpha * tInf)) * (1 - Math.exp(-alpha * tIn)) * Math.exp(-alpha * tPost) +
    (B / (beta * tInf)) * (1 - Math.exp(-beta * tIn)) * Math.exp(-beta * tPost)
  );
}

describe('Automatic Route & T_inf Inference + IV Infusion Linear Models (Seam 1)', () => {
  it('auto-detects IV Infusion and T_inf = 2 h on the textbook IV Infusion preset and recovers 1-Comp parameters within < 0.1%', () => {
    const profile = loadPresetProfile('iv-infusion');
    const result = identifyModels(profile);
    const oneCompInf = result.candidates.find((c) => c.modelId === '1comp-iv-infusion');

    expect(result.routeInference.mode).toBe('auto');
    expect(result.routeInference.trajectoryShape).toBe('rising-then-declining');
    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.recommendedModelId).toBe('1comp-iv-infusion');
    expect(relativeErrorPct(result.routeInference.effectiveInfusionDurationDisplay, 2.0)).toBeLessThan(
      0.1,
    );
    expect(oneCompInf?.status).toBe('fitted');
    expect(relativeErrorPct(oneCompInf!.parameters!.cl.display, 6.0)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf!.parameters!.vd.display, 40.0)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf!.parameters!.vss.display, 40.0)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf!.parameters!.k10.display, 0.15)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf!.parameters!.tHalfBeta.display, Math.LN2 / 0.15)).toBeLessThan(
      0.1,
    );
  });

  it('auto-estimates off-sample T_inf = 1.5 h between observations and recovers 1-Comp IV Infusion parameters within < 0.1%', () => {
    // True: D = 1000 mg, T_inf = 1.5 h, Vd = 25 L, ke = 0.2 h^-1 -> A = 40, CL = 5 L/h
    const tInf = 1.5;
    const times = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 12, 16];
    const profile = createBlankProfile({
      id: 'offsample-1c-inf',
      subjectId: 'INF1-OFF',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1000 }],
      observations: times.map((t, i) => {
        const tIn = Math.min(t, tInf);
        const tPost = Math.max(0, t - tInf);
        const conc = (40 / (0.2 * tInf)) * (1 - Math.exp(-0.2 * tIn)) * Math.exp(-0.2 * tPost);
        return createObservation({ id: `obs-${i + 1}`, time: t, concentration: conc });
      }),
    });

    const result = identifyModels(profile);
    const oneCompInf = result.candidates.find((c) => c.modelId === '1comp-iv-infusion')!;

    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.recommendedModelId).toBe('1comp-iv-infusion');
    expect(relativeErrorPct(result.routeInference.effectiveInfusionDurationDisplay, 1.5)).toBeLessThan(
      0.1,
    );
    expect(relativeErrorPct(oneCompInf.parameters!.cl.display, 5.0)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf.parameters!.vd.display, 25.0)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf.parameters!.k10.display, 0.2)).toBeLessThan(0.1);
    expect(evaluateCandidateDisplay(oneCompInf, 0)).toBe(0);
    expect(evaluateCandidateDisplay(oneCompInf, 1.5)!).toBeGreaterThan(
      evaluateCandidateDisplay(oneCompInf, 1.0)!,
    );
  });

  it('recovers 2-Compartment IV Infusion macro, micro, and physiological parameters within < 0.1% with auto-estimated T_inf', () => {
    // True 2-comp infusion: D = 1000 mg, T_inf = 2 h, A = 60, alpha = 1.6, B = 20, beta = 0.12
    const dose = 1000;
    const tInf = 2.0;
    const A = 60;
    const alpha = 1.6;
    const B = 20;
    const beta = 0.12;
    const times = [0.25, 0.5, 1, 1.5, 2, 2.25, 2.5, 3, 4, 6, 8, 12, 16, 24];
    const profile = createBlankProfile({
      id: 'exact-2c-inf',
      subjectId: 'INF2-EXACT',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: twoCompInfusionConc({ dose, tInf, A, alpha, B, beta, t }),
        }),
      ),
    });

    const result = identifyModels(profile);
    const twoCompInf = result.candidates.find((c) => c.modelId === '2comp-iv-infusion')!;
    const p = twoCompInf.parameters!;

    const expectedCl = dose / (A / alpha + B / beta);
    const expectedVc = dose / (A + B);
    const expectedK21 = (A * beta + B * alpha) / (A + B);
    const expectedK10 = (alpha * beta) / expectedK21;
    const expectedK12 = alpha + beta - expectedK21 - expectedK10;
    const expectedVd = expectedCl / beta;
    const expectedVss = expectedVc * (1 + expectedK12 / expectedK21);

    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.recommendedModelId).toBe('2comp-iv-infusion');
    expect(relativeErrorPct(result.routeInference.effectiveInfusionDurationDisplay, 2.0)).toBeLessThan(
      0.1,
    );
    expect(twoCompInf.status).toBe('fitted');
    expect(relativeErrorPct(p.A.display, A)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.B.display, B)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.alpha.display, alpha)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.beta.display, beta)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k10.display, expectedK10)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k12.display, expectedK12)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k21.display, expectedK21)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.cl.display, expectedCl)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vc.display, expectedVc)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vd.display, expectedVd)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vss.display, expectedVss)).toBeLessThan(0.1);
  });

  it('adjusts NCA MRT and Vss by inferred T_inf/2 when inferred IV Infusion route and duration are supplied', () => {
    const profile = loadPresetProfile('iv-infusion');
    const modeling = identifyModels(profile);
    const nca = computeNca(profile, {
      inferredRoute: modeling.routeInference.resolvedRoute,
      inferredInfusionDurationHours:
        modeling.routeInference.effectiveInfusionDurationBase ?? undefined,
    });

    expect(nca.infusionMrtAdjusted).toBe(true);
    expect(relativeErrorPct(nca.metrics.mrt.display, 6.6667)).toBeLessThan(0.5);
    expect(relativeErrorPct(nca.metrics.vss.display, 40.0)).toBeLessThan(0.5);
  });

  it('recomputes infusion fits and Vss immediately when T_inf is manually overridden', () => {
    const profile = loadPresetProfile('iv-infusion');
    const autoResult = identifyModels(profile);
    const editedProfile = {
      ...profile,
      dosingEvents: [
        { ...profile.dosingEvents[0]!, route: 'iv-infusion' as const, infusionDuration: 1.5 },
      ],
    };
    const editedResult = identifyModels(editedProfile);
    const editedNca = computeNca(editedProfile);

    expect(editedResult.routeInference.infusionDurationMode).toBe('manual');
    expect(editedResult.routeInference.effectiveInfusionDurationDisplay).toBeCloseTo(1.5, 6);
    expect(editedResult.candidates[0]!.metrics!.weightedSse).toBeGreaterThan(
      autoResult.candidates[0]!.metrics!.weightedSse,
    );
    expect(editedNca.infusionMrtAdjusted).toBe(true);
    expect(editedNca.metrics.mrt.display!).toBeGreaterThan(6.7);
  });

  it('skips 2-Compartment IV Infusion when fewer than 5 positive Observations exist', () => {
    const profile = createBlankProfile({
      id: 'sparse-inf',
      subjectId: 'INF-4',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1000, route: 'iv-infusion', infusionDuration: 2 }],
      observations: [
        createObservation({ id: 'o-1', time: 1, concentration: 11.608 }),
        createObservation({ id: 'o-2', time: 2, concentration: 21.598 }),
        createObservation({ id: 'o-3', time: 6, concentration: 11.853 }),
        createObservation({ id: 'o-4', time: 16, concentration: 2.6449 }),
      ],
    });

    const result = identifyModels(profile);
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-infusion')!;
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-infusion')!;

    expect(oneComp.status).toBe('fitted');
    expect(twoComp.status).toBe('skipped');
    expect(twoComp.skipReason).toMatch(/at least 5 positive observations/i);
  });
});

describe('Extravascular 1-Comp Linear, Absorption Feathering, Flip-Flop & Joint Route ID (Seam 1)', () => {
  it('auto-detects Extravascular route on the textbook 1-Comp Oral preset and recovers ka, ke, CL/F, and Vd/F within < 0.1%', () => {
    // True: D = 320 mg, ka = 1.5 h^-1, ke = 0.085 h^-1, Vd/F = 32 L, CL/F = 2.72 L/h
    const profile = loadPresetProfile('1comp-oral');
    const result = identifyModels(profile);
    const oral = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;
    const p = oral.parameters!;

    expect(result.routeInference.mode).toBe('auto');
    expect(result.routeInference.trajectoryShape).toBe('rising-then-declining');
    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('1comp-extravascular');
    expect(oral.status).toBe('fitted');
    expect(oral.apparentParameters).toBe(true);
    expect(oral.flipFlopDetected).toBe(false);

    expect(p.cl.symbol).toBe('CL/F');
    expect(p.vd.symbol).toBe('Vd/F');
    expect(relativeErrorPct(p.ka.display, 1.5)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k10.display, 0.085)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.cl.display, 2.72)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vd.display, 32.0)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.tHalfKa.display, Math.LN2 / 1.5)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.tHalfBeta.display, Math.LN2 / 0.085)).toBeLessThan(0.1);
  });

  it('produces valid Stage 1 absorption Feathering lines recovering ka and ke on an Extravascular profile', () => {
    const result = identifyModels(loadPresetProfile('1comp-oral'));

    expect(result.feathering.status).toBe('valid-absorption');
    expect(result.feathering.phaseKind).toBe('absorption');
    expect(result.feathering.terminalLineDisplay).not.toBeNull();
    expect(result.feathering.absorptionLineDisplay).not.toBeNull();
    expect(result.feathering.peeledPoints.length).toBeGreaterThanOrEqual(3);
    expect(relativeErrorPct(result.feathering.terminalLineDisplay!.rateDisplay, 0.085)).toBeLessThan(
      1.0,
    );
    expect(relativeErrorPct(result.feathering.absorptionLineDisplay!.rateDisplay, 1.5)).toBeLessThan(
      5.0,
    );
  });

  it('converts Apparent Parameters (CL/F, Vd/F) into true CL and Vd when optional bioavailability F is provided', () => {
    const baseOral = loadPresetProfile('1comp-oral');
    const withF = {
      ...baseOral,
      dosingEvents: [{ ...baseOral.dosingEvents[0]!, bioavailability: 0.8 }],
    };

    const result = identifyModels(withF);
    const oral = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;
    const nca = computeNca(withF, { inferredRoute: result.routeInference.resolvedRoute });

    expect(oral.apparentParameters).toBe(false);
    expect(oral.parameters!.cl.symbol).toBe('CL');
    expect(oral.parameters!.vd.symbol).toBe('Vd');
    expect(relativeErrorPct(oral.parameters!.cl.display, 2.72 * 0.8)).toBeLessThan(0.1);
    expect(relativeErrorPct(oral.parameters!.vd.display, 32.0 * 0.8)).toBeLessThan(0.1);
    expect(relativeErrorPct(oral.parameters!.ka.display, 1.5)).toBeLessThan(0.1);
    expect(nca.apparentParameters).toBe(false);
    expect(relativeErrorPct(nca.metrics.cl.display, 2.72 * 0.8)).toBeLessThan(1.0);
  });

  it('recovers flip-flop Extravascular kinetics (ka < ke) within < 0.1% and raises FLIP_FLOP_KINETICS warning', () => {
    // True flip-flop sustained-release profile: D = 500 mg, ka = 0.08 h^-1, ke = 0.60 h^-1, Vd/F = 20 L, CL/F = 12 L/h
    const dose = 500;
    const ka = 0.08;
    const ke = 0.6;
    const vd = 20;
    const times = [0.5, 1, 2, 3, 4, 6, 8, 12, 16, 24, 36];
    const profile = createBlankProfile({
      id: 'flip-flop-oral',
      subjectId: 'SR-FLIP',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration:
            (dose / vd) * (ka / (ka - ke)) * (Math.exp(-ke * t) - Math.exp(-ka * t)),
        }),
      ),
    });

    const result = identifyModels(profile, { flipFlop: true });
    const oral = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;
    const p = oral.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('1comp-extravascular');
    expect(oral.flipFlopDetected).toBe(true);
    expect(oral.warnings.some((w) => w.code === 'FLIP_FLOP_KINETICS')).toBe(true);
    expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k10.display, ke)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vd.display, vd)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.cl.display, vd * ke)).toBeLessThan(0.1);
  });

  it('automatically classifies monotonically declining IV Bolus presets as iv-bolus without testing rising-curve routes', () => {
    const iv1 = identifyModels(loadPresetProfile('1comp-iv-bolus'));
    const iv2 = identifyModels(loadPresetProfile('2comp-iv-bolus'));

    expect(iv1.routeInference.trajectoryShape).toBe('monotonically-declining');
    expect(iv1.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(iv1.routeInference.candidateRoutes).toEqual(['iv-bolus']);
    expect(iv2.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(iv2.recommendedModelId).toBe('2comp-iv-bolus');
  });

  it('auto-detects Extravascular route and matches published Boeckmann et al. (1994) Theophylline Subject 2 (OLS) and Subject 3 (default 1/C²) oral PK references', () => {
    // Published Theoph Subject 2 (Wt = 72.4 kg, oral dose = 4.40 mg/kg = 318.56 mg) — route omitted upfront
    const theophSubj2 = createBlankProfile({
      id: 'theoph-subj-2-auto',
      subjectId: 'THEOPH-2',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg/kg' },
      bodyWeightKg: 72.4,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 4.4 }],
      observations: [
        createObservation({ id: 't-0', time: 0.0, concentration: 0, blq: true, rawConcentration: '0' }),
        createObservation({ id: 't-1', time: 0.27, concentration: 1.72 }),
        createObservation({ id: 't-2', time: 0.52, concentration: 7.91 }),
        createObservation({ id: 't-3', time: 1.0, concentration: 8.31 }),
        createObservation({ id: 't-4', time: 1.92, concentration: 8.33 }),
        createObservation({ id: 't-5', time: 3.5, concentration: 6.85 }),
        createObservation({ id: 't-6', time: 5.02, concentration: 6.08 }),
        createObservation({ id: 't-7', time: 7.03, concentration: 5.4 }),
        createObservation({ id: 't-8', time: 9.0, concentration: 4.55 }),
        createObservation({ id: 't-9', time: 12.0, concentration: 3.01 }),
        createObservation({ id: 't-10', time: 24.3, concentration: 0.9 }),
      ],
    });

    // Uniform weighting matches R nlme::SSfol Subject 2 reference:
    // ka ≈ 1.94 h^-1, ke ≈ 0.102 h^-1, CL/F ≈ 3.24 L/h, Vd/F ≈ 31.88 L
    const olsResult = identifyModels(theophSubj2, { weightingScheme: '1' });
    const oralOls = olsResult.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(olsResult.routeInference.resolvedRoute).toBe('extravascular');
    expect(olsResult.recommendedModelId).toBe('1comp-extravascular');
    expect(oralOls.apparentParameters).toBe(true);
    expect(relativeErrorPct(oralOls.parameters!.cl.display, 3.241)).toBeLessThan(1.0);
    expect(relativeErrorPct(oralOls.parameters!.vd.display, 31.88)).toBeLessThan(1.0);
    expect(relativeErrorPct(oralOls.parameters!.k10.display, 0.1017)).toBeLessThan(1.0);
    expect(relativeErrorPct(oralOls.parameters!.ka.display, 1.943)).toBeLessThan(1.0);

    // Published Theoph Subject 3 (Wt = 70.5 kg, oral dose = 4.53 mg/kg = 319.365 mg) — default 1/C² weighting
    const theophSubj3 = createBlankProfile({
      id: 'theoph-subj-3-auto',
      subjectId: 'THEOPH-3',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg/kg' },
      bodyWeightKg: 70.5,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 4.53 }],
      observations: [
        createObservation({ id: 't-0', time: 0.0, concentration: 0, blq: true, rawConcentration: '0' }),
        createObservation({ id: 't-1', time: 0.27, concentration: 4.4 }),
        createObservation({ id: 't-2', time: 0.58, concentration: 6.9 }),
        createObservation({ id: 't-3', time: 1.02, concentration: 8.2 }),
        createObservation({ id: 't-4', time: 2.02, concentration: 7.8 }),
        createObservation({ id: 't-5', time: 3.62, concentration: 7.5 }),
        createObservation({ id: 't-6', time: 5.08, concentration: 6.2 }),
        createObservation({ id: 't-7', time: 7.07, concentration: 5.3 }),
        createObservation({ id: 't-8', time: 9.0, concentration: 4.9 }),
        createObservation({ id: 't-9', time: 12.15, concentration: 3.7 }),
        createObservation({ id: 't-10', time: 24.17, concentration: 1.05 }),
      ],
    });

    const defaultResult = identifyModels(theophSubj3);
    const oral3 = defaultResult.candidates.find((c) => c.modelId === '1comp-extravascular')!;
    expect(defaultResult.routeInference.resolvedRoute).toBe('extravascular');
    expect(defaultResult.recommendedModelId).toBe('1comp-extravascular');
    expect(oral3.parameters!.cl.display!).toBeGreaterThan(2.6);
    expect(oral3.parameters!.cl.display!).toBeLessThan(3.4);
    expect(oral3.parameters!.vd.display!).toBeGreaterThan(29);
    expect(oral3.parameters!.vd.display!).toBeLessThan(37);
  });

  it('honors manual Administration Route override to evaluate only the chosen route family', () => {
    const oralProfile = loadPresetProfile('1comp-oral');
    const forcedInfusion = identifyModels(oralProfile, { routeOverride: 'iv-infusion' });
    const forcedBolus = identifyModels(oralProfile, { routeOverride: 'iv-bolus' });

    expect(forcedInfusion.routeInference.mode).toBe('manual');
    expect(forcedInfusion.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(forcedInfusion.candidates.every((c) => c.route === 'iv-infusion')).toBe(true);
    expect(forcedBolus.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(forcedBolus.candidates.every((c) => c.route === 'iv-bolus')).toBe(true);
  });

  it('skips 1-Compartment Extravascular when fewer than 4 positive Observations exist (n <= p, p = 3)', () => {
    const sparseOral = createBlankProfile({
      id: 'sparse-oral',
      subjectId: 'ORAL-3',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 320, route: 'extravascular' }],
      observations: [
        createObservation({ id: 'o-1', time: 0.5, concentration: 5.15 }),
        createObservation({ id: 'o-2', time: 2, concentration: 8.42 }),
        createObservation({ id: 'o-3', time: 12, concentration: 3.82 }),
      ],
    });

    const result = identifyModels(sparseOral);
    const oral = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(oral.status).toBe('skipped');
    expect(oral.skipReason).toMatch(/at least 4 positive observations/i);
  });

  it('produces bit-identical deterministic output across repeated runs for rising-then-declining profiles', () => {
    const inf1 = identifyModels(loadPresetProfile('iv-infusion'));
    const inf2 = identifyModels(loadPresetProfile('iv-infusion'));
    const oral1 = identifyModels(loadPresetProfile('1comp-oral'));
    const oral2 = identifyModels(loadPresetProfile('1comp-oral'));

    expect(JSON.stringify(inf1)).toBe(JSON.stringify(inf2));
    expect(JSON.stringify(oral1)).toBe(JSON.stringify(oral2));
  });
});

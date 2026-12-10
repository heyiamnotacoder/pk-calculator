import { describe, expect, it } from 'vitest';
import {
  computeNca,
  createBlankProfile,
  createObservation,
  identifyModels,
  isCandidateFlipFlop,
  loadPresetProfile,
} from '../index';

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

describe('Extravascular 1-Comp Linear, Absorption Feathering, Flip-Flop & Joint Route ID (Seam 1)', () => {
  it('auto-infers Extravascular route on the textbook 1-Comp Oral preset and recovers ka, ke, CL/F, and Vd/F within < 0.1%', () => {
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
    expect(isCandidateFlipFlop(oral)).toBe(false);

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

  it('converts compartmental Apparent Parameters (CL/F, Vd/F) into true CL and Vd when bioavailability F is provided', () => {
    const baseOral = loadPresetProfile('1comp-oral');
    const withF = {
      ...baseOral,
      dosingEvents: [{ ...baseOral.dosingEvents[0]!, bioavailability: 0.8 }],
    };

    const result = identifyModels(withF);
    const oral = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(oral.apparentParameters).toBe(false);
    expect(oral.parameters!.cl.symbol).toBe('CL');
    expect(oral.parameters!.vd.symbol).toBe('Vd');
    expect(relativeErrorPct(oral.parameters!.cl.display, 2.72 * 0.8)).toBeLessThan(0.1);
    expect(relativeErrorPct(oral.parameters!.vd.display, 32.0 * 0.8)).toBeLessThan(0.1);
    expect(relativeErrorPct(oral.parameters!.ka.display, 1.5)).toBeLessThan(0.1);
  });

  it('scales NCA clearance from apparent CL/F to true CL when bioavailability F is supplied for an inferred Extravascular route', () => {
    const baseOral = loadPresetProfile('1comp-oral');
    const withF = {
      ...baseOral,
      dosingEvents: [{ ...baseOral.dosingEvents[0]!, bioavailability: 0.8 }],
    };

    const nca = computeNca(withF, { inferredRoute: 'extravascular' });

    expect(nca.apparentParameters).toBe(false);
    expect(relativeErrorPct(nca.metrics.cl.display, 2.72 * 0.8)).toBeLessThan(1.0);
  });

  it('recovers flip-flop Extravascular kinetics (ka < ke) within < 0.1% and raises FLIP_FLOP_KINETICS warning', () => {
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
    expect(isCandidateFlipFlop(oral)).toBe(true);
    expect(oral.warnings.some((w) => w.code === 'FLIP_FLOP_KINETICS')).toBe(true);
    expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k10.display, ke)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vd.display, vd)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.cl.display, vd * ke)).toBeLessThan(0.1);
  });

  it('automatically classifies monotonically declining IV Bolus profiles as iv-bolus without testing rising-curve routes', () => {
    const iv2 = identifyModels(loadPresetProfile('2comp-iv-bolus'));

    expect(iv2.routeInference.trajectoryShape).toBe('monotonically-declining');
    expect(iv2.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(iv2.routeInference.candidateRoutes).toEqual(['iv-bolus']);
    expect(iv2.recommendedModelId).toBe('2comp-iv-bolus');
  });

  it('auto-infers Extravascular route and matches published Boeckmann et al. (1994) Theophylline Subject 2 OLS reference', () => {
    // Published Theoph Subject 2 (Wt = 72.4 kg, oral dose = 4.40 mg/kg = 318.56 mg)
    // R nlme::SSfol reference: ka ≈ 1.943 h^-1, ke ≈ 0.1017 h^-1, CL/F ≈ 3.241 L/h, Vd/F ≈ 31.88 L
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

    const olsResult = identifyModels(theophSubj2, { weightingScheme: '1' });
    const oralOls = olsResult.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(olsResult.routeInference.resolvedRoute).toBe('extravascular');
    expect(olsResult.recommendedModelId).toBe('1comp-extravascular');
    expect(oralOls.apparentParameters).toBe(true);
    expect(relativeErrorPct(oralOls.parameters!.cl.display, 3.241)).toBeLessThan(1.0);
    expect(relativeErrorPct(oralOls.parameters!.vd.display, 31.88)).toBeLessThan(1.0);
    expect(relativeErrorPct(oralOls.parameters!.k10.display, 0.1017)).toBeLessThan(1.0);
    expect(relativeErrorPct(oralOls.parameters!.ka.display, 1.943)).toBeLessThan(1.0);
  });

  it('auto-infers Extravascular route under default 1/C² weighting on published Boeckmann et al. (1994) Theophylline Subject 3', () => {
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
    // Subject 3 exhibits mild semi-log convexity (known for theophylline CYP1A2 saturation),
    // so an Extravascular candidate wins route competition while linear 1-comp matches reference CL/F & Vd/F.
    expect(['1comp-extravascular', '1comp-mm-extravascular']).toContain(
      defaultResult.recommendedModelId,
    );
    expect(oral3.status).toBe('fitted');
    expect(oral3.identifiable).toBe(true);
    expect(oral3.parameters!.cl.display!).toBeGreaterThan(2.6);
    expect(oral3.parameters!.cl.display!).toBeLessThan(3.4);
    expect(oral3.parameters!.vd.display!).toBeGreaterThan(29);
    expect(oral3.parameters!.vd.display!).toBeLessThan(37);
  });

  it('honors manual Administration Route override to evaluate only IV Infusion candidates', () => {
    const forcedInfusion = identifyModels(loadPresetProfile('1comp-oral'), {
      routeOverride: 'iv-infusion',
    });

    expect(forcedInfusion.routeInference.mode).toBe('manual');
    expect(forcedInfusion.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(forcedInfusion.candidates.every((c) => c.route === 'iv-infusion')).toBe(true);
  });

  it('honors manual Administration Route override to evaluate only IV Bolus candidates', () => {
    const forcedBolus = identifyModels(loadPresetProfile('1comp-oral'), {
      routeOverride: 'iv-bolus',
    });

    expect(forcedBolus.routeInference.mode).toBe('manual');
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

  it('produces bit-identical deterministic output across repeated runs for Extravascular profiles', () => {
    const run1 = identifyModels(loadPresetProfile('1comp-oral'));
    const run2 = identifyModels(loadPresetProfile('1comp-oral'));

    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
  });
});

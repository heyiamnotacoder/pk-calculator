import { describe, expect, it } from 'vitest';
import {
  computeNca,
  createBlankProfile,
  createObservation,
  evaluateCandidateDisplay,
  identifyModels,
  loadPresetProfile,
} from '../index';

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

function twoCompInfusionConc(args: {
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

describe('IV Infusion 1-Comp & 2-Comp Analytical Models & T_inf Inference (Seam 1)', () => {
  it('auto-infers IV Infusion and T_inf = 2 h on the textbook preset and recovers 1-Comp parameters within < 0.1%', () => {
    const profile = loadPresetProfile('iv-infusion');
    const result = identifyModels(profile);
    const oneCompInf = result.candidates.find((c) => c.modelId === '1comp-iv-infusion')!;

    expect(result.routeInference.mode).toBe('auto');
    expect(result.routeInference.trajectoryShape).toBe('rising-then-declining');
    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.recommendedModelId).toBe('1comp-iv-infusion');
    expect(relativeErrorPct(result.routeInference.effectiveInfusionDurationDisplay, 2.0)).toBeLessThan(
      0.1,
    );
    expect(oneCompInf.status).toBe('fitted');
    expect(relativeErrorPct(oneCompInf.parameters!.cl.display, 6.0)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf.parameters!.vd.display, 40.0)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf.parameters!.vss.display, 40.0)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf.parameters!.k10.display, 0.15)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneCompInf.parameters!.tHalfBeta.display, Math.LN2 / 0.15)).toBeLessThan(
      0.1,
    );
  });

  it('auto-estimates off-sample T_inf = 1.5 h between observations and recovers 1-Comp IV Infusion parameters within < 0.1%', () => {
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
          concentration: twoCompInfusionConc({ tInf, A, alpha, B, beta, t }),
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
    const expectedQ = expectedVc * expectedK12;
    const expectedV2 = expectedVc * (expectedK12 / expectedK21);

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
    expect(relativeErrorPct(p.q.display, expectedQ)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vc.display, expectedVc)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.v2.display, expectedV2)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vd.display, expectedVd)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vss.display, expectedVss)).toBeLessThan(0.1);
    expect(p.q.seDisplay).not.toBeNull();
    expect(p.v2.seDisplay).not.toBeNull();
  });

  it('adjusts NCA MRT and Vss by T_inf/2 when inferred IV Infusion route and duration are supplied', () => {
    const profile = loadPresetProfile('iv-infusion');
    const nca = computeNca(profile, {
      inferredRoute: 'iv-infusion',
      inferredInfusionDurationHours: 2.0,
    });

    expect(nca.infusionMrtAdjusted).toBe(true);
    expect(relativeErrorPct(nca.metrics.mrt.display, 6.6667)).toBeLessThan(0.5);
    expect(relativeErrorPct(nca.metrics.vss.display, 40.0)).toBeLessThan(0.5);
  });

  it('recomputes infusion fits when T_inf is manually overridden', () => {
    const profile = loadPresetProfile('iv-infusion');
    const autoResult = identifyModels(profile);
    const editedProfile = {
      ...profile,
      dosingEvents: [
        { ...profile.dosingEvents[0]!, route: 'iv-infusion' as const, infusionDuration: 1.5 },
      ],
    };
    const editedResult = identifyModels(editedProfile);

    expect(editedResult.routeInference.infusionDurationMode).toBe('manual');
    expect(editedResult.routeInference.effectiveInfusionDurationDisplay).toBeCloseTo(1.5, 6);
    expect(editedResult.candidates[0]!.metrics!.weightedSse).toBeGreaterThan(
      autoResult.candidates[0]!.metrics!.weightedSse,
    );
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

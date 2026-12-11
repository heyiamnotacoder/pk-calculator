import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid } from '../derivationTraceTestUtils';
import {
  createBlankProfile,
  createObservation,
  evaluateCandidateDisplay,
  identifyModels,
} from '../index';
import {
  backScaleSteadyStateIntercept,
  evaluateSteadyStateInfusionBasis,
  steadyStateExpBasis,
} from '../kinetics/steadyStateMath';

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

describe('Steady-State Interval linear IV Structural Models & Feathering (Seam 1)', () => {
  it('recovers 1-Comp IV Bolus steady-state parameters within < 0.1%, honors C_ss(0^-) = C_ss(τ), and documents steady-state scaling in Derivation Trace', () => {
    const dose = 500;
    const vd = 25;
    const ke = 0.15;
    const A = dose / vd; // 20 mg/L
    const cl = vd * ke; // 3.75 L/h
    const tau = 8;

    const times = [0, 0.25, 0.5, 1, 2, 3, 4, 6, 8];
    const profile = createBlankProfile({
      id: 'ss-1c-bolus',
      subjectId: 'SS-IV1',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: A * steadyStateExpBasis(ke, t, tau, true),
        }),
      ),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    const p = fit.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(result.recommendedModelId).toBe('1comp-iv-bolus');
    expect(fit.status).toBe('fitted');
    expect(fit.identifiable).toBe(true);

    expect(relativeErrorPct(p.A.display, A)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k10.display, ke)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vd.display, vd)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.cl.display, cl)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.tHalfBeta.display, Math.LN2 / ke)).toBeLessThan(0.1);

    // Exact periodicity at t = 0 and t = tau
    const c0 = evaluateCandidateDisplay(fit, 0)!;
    const cTau = evaluateCandidateDisplay(fit, tau)!;
    expect(c0).toBeCloseTo(cTau, 10);
    expect(fit.residuals[0]!.predictedDisplay).toBeCloseTo(
      fit.residuals[fit.residuals.length - 1]!.predictedDisplay,
      10,
    );

    // Derivation Trace includes steady-state accumulation factor and renders cleanly under strict KaTeX
    const eqStep = fit.derivationTrace.sections[0]!.steps.find(
      (s) => s.id === 'comp-model-equation',
    )!;
    expect(eqStep.symbolicLatex).toContain('1 - e^{-k_{10}');
    assertAllLatexStrictlyValid(result.derivationTrace);
    assertAllLatexStrictlyValid(result.feathering.derivationTrace);
    assertAllLatexStrictlyValid(fit.derivationTrace);

    // Non-linear MM (#46) never claims identifiability on linear steady-state data
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    expect(mm.status === 'skipped' || !mm.identifiable).toBe(true);
  });

  it('recovers 2-Comp IV Bolus steady-state parameters within < 0.5% and runs exact steady-state Feathering with back-scaling', () => {
    const dose = 500;
    const A = 40;
    const alpha = 1.5;
    const B = 10;
    const beta = 0.12;
    const tau = 12;
    const trueVc = dose / (A + B); // 10 L
    const trueCl = dose / (A / alpha + B / beta); // 4.5455 L/h

    const times = [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 10, 12];
    const profile = createBlankProfile({
      id: 'ss-2c-bolus',
      subjectId: 'SS-IV2',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration:
            A * steadyStateExpBasis(alpha, t, tau, true) +
            B * steadyStateExpBasis(beta, t, tau, true),
        }),
      ),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '2comp-iv-bolus')!;
    const p = fit.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(result.recommendedModelId).toBe('2comp-iv-bolus');
    expect(fit.identifiable).toBe(true);

    // Stage 1 Feathering operates directly on [0, tau] steady-state profile and back-scales cleanly
    expect(result.feathering.status).toBe('valid-2comp');
    expect(result.feathering.steadyStateIntervalHours).toBeCloseTo(tau, 10);
    const bSingleFromFeather = backScaleSteadyStateIntercept(
      result.feathering.terminalLineBase!.intercept,
      result.feathering.terminalLineBase!.rate,
      tau,
    );
    const aSingleFromFeather = backScaleSteadyStateIntercept(
      result.feathering.distributionLineBase!.intercept,
      result.feathering.distributionLineBase!.rate,
      tau,
    );
    expect(relativeErrorPct(bSingleFromFeather, B)).toBeLessThan(5);
    expect(relativeErrorPct(aSingleFromFeather, A)).toBeLessThan(10);

    // Feathering Derivation Trace documents steady-state back-scaling
    const backScaleStep = result.feathering.derivationTrace.sections[0]!.steps.find(
      (s) => s.id === 'feathering-steady-state-backscale',
    );
    expect(backScaleStep).toBeDefined();
    expect(backScaleStep!.symbolicLatex).toContain('1 - e^{-');

    // Stage 2 LM recovers exact single-dose parameters
    expect(relativeErrorPct(p.A.display, A)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.alpha.display, alpha)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.B.display, B)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.beta.display, beta)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.vc.display, trueVc)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.cl.display, trueCl)).toBeLessThan(0.5);
    expect(evaluateCandidateDisplay(fit, 0)).toBeCloseTo(evaluateCandidateDisplay(fit, tau)!, 10);
    assertAllLatexStrictlyValid(result.feathering.derivationTrace);
    assertAllLatexStrictlyValid(fit.derivationTrace);
  });

  it('recovers 3-Comp IV Bolus steady-state parameters within < 1% and runs exact steady-state Double Feathering', () => {
    const dose = 400;
    const A = 60;
    const alpha = 4.0;
    const B = 16;
    const beta = 0.5;
    const C = 4;
    const gamma = 0.05;
    const tau = 24;
    const trueVc = dose / (A + B + C); // 5 L
    const trueCl = dose / (A / alpha + B / beta + C / gamma);

    const times = [
      0, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 20, 24,
    ];
    const profile = createBlankProfile({
      id: 'ss-3c-bolus',
      subjectId: 'SS-IV3',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration:
            A * steadyStateExpBasis(alpha, t, tau, true) +
            B * steadyStateExpBasis(beta, t, tau, true) +
            C * steadyStateExpBasis(gamma, t, tau, true),
        }),
      ),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '3comp-iv-bolus')!;
    const p = fit.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(result.recommendedModelId).toBe('3comp-iv-bolus');
    expect(fit.identifiable).toBe(true);
    expect(result.feathering.status).toBe('valid-3comp');

    expect(relativeErrorPct(p.A.display, A)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.alpha.display, alpha)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.B.display, B)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.beta.display, beta)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.C.display, C)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.gamma.display, gamma)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vc.display, trueVc)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.cl.display, trueCl)).toBeLessThan(1.0);
    assertAllLatexStrictlyValid(result.feathering.derivationTrace);
    assertAllLatexStrictlyValid(fit.derivationTrace);
  });

  it('auto-infers 1-Comp IV Infusion at steady state with T_inf estimation and recovers CL, Vd, ke within < 0.5%', () => {
    const dose = 1000;
    const vd = 40;
    const A = dose / vd; // 25 mg/L
    const ke = 0.15;
    const tInf = 2;
    const tau = 12;

    const times = [0, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 10, 12];
    const profile = createBlankProfile({
      id: 'ss-1c-inf',
      subjectId: 'SS-INF1',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: A * evaluateSteadyStateInfusionBasis(ke, t, tInf, tau),
        }),
      ),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '1comp-iv-infusion')!;
    const p = fit.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.recommendedModelId).toBe('1comp-iv-infusion');
    expect(relativeErrorPct(result.routeInference.effectiveInfusionDurationBase, tInf)).toBeLessThan(
      0.5,
    );
    expect(relativeErrorPct(p.cl.display, vd * ke)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.vd.display, vd)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.k10.display, ke)).toBeLessThan(0.5);
    expect(evaluateCandidateDisplay(fit, 0)).toBeCloseTo(evaluateCandidateDisplay(fit, tau)!, 10);
    assertAllLatexStrictlyValid(fit.derivationTrace);
  });

  it('auto-infers 2-Comp IV Infusion at steady state and recovers macro/physiological parameters within < 1%', () => {
    const dose = 1000;
    const A = 45;
    const alpha = 1.5;
    const B = 15;
    const beta = 0.1;
    const tInf = 1;
    const tau = 12;
    const trueVc = dose / (A + B);
    const trueCl = dose / (A / alpha + B / beta);

    const times = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 10, 12];
    const profile = createBlankProfile({
      id: 'ss-2c-inf',
      subjectId: 'SS-INF2',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration:
            A * evaluateSteadyStateInfusionBasis(alpha, t, tInf, tau) +
            B * evaluateSteadyStateInfusionBasis(beta, t, tInf, tau),
        }),
      ),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '2comp-iv-infusion')!;
    const p = fit.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.recommendedModelId).toBe('2comp-iv-infusion');
    expect(result.feathering.status).toBe('valid-2comp');
    expect(relativeErrorPct(p.A.display, A)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.alpha.display, alpha)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.B.display, B)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.beta.display, beta)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vc.display, trueVc)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.cl.display, trueCl)).toBeLessThan(1.0);
    assertAllLatexStrictlyValid(result.feathering.derivationTrace);
    assertAllLatexStrictlyValid(fit.derivationTrace);
  });

  it('recovers 3-Comp IV Infusion at steady state within < 1%', () => {
    const dose = 400;
    const A = 60;
    const alpha = 4.0;
    const B = 16;
    const beta = 0.5;
    const C = 4;
    const gamma = 0.05;
    const tInf = 2;
    const tau = 24;
    const trueVc = dose / (A + B + C);
    const trueCl = dose / (A / alpha + B / beta + C / gamma);

    const times = [
      0, 0.25, 0.5, 1, 1.5, 2, 2.1, 2.25, 2.5, 3, 4, 5, 6, 8, 12, 16, 20, 24,
    ];
    const profile = createBlankProfile({
      id: 'ss-3c-inf',
      subjectId: 'SS-INF3',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration:
            A * evaluateSteadyStateInfusionBasis(alpha, t, tInf, tau) +
            B * evaluateSteadyStateInfusionBasis(beta, t, tInf, tau) +
            C * evaluateSteadyStateInfusionBasis(gamma, t, tInf, tau),
        }),
      ),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '3comp-iv-infusion')!;
    const p = fit.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.recommendedModelId).toBe('3comp-iv-infusion');
    expect(relativeErrorPct(p.A.display, A)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.alpha.display, alpha)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.B.display, B)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.beta.display, beta)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.C.display, C)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.gamma.display, gamma)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vc.display, trueVc)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.cl.display, trueCl)).toBeLessThan(1.0);
    assertAllLatexStrictlyValid(fit.derivationTrace);
  });
});

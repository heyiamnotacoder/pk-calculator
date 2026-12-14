import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid } from '../derivationTraceTestUtils';
import {
  createBlankProfile,
  createObservation,
  evaluateCandidateDisplay,
  extractLinkedLinearParameters,
  identifyModels,
  isCandidateFlipFlop,
  getTerminalApproximationPk,
} from '../index';
import {
  evaluateSteadyStateBatemanFactor,
  evaluateSteadyStateTwoCompExtravascularUnit,
} from '../kinetics/steadyStateMath';

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

describe('Steady-State Interval Extravascular, +t_lag, Overrides & Linkage (Seam 1)', () => {
  it('recovers 1-Comp Extravascular steady-state parameters within < 0.1%, runs exact steady-state absorption Feathering, and renders valid KaTeX Derivation Trace', () => {
    const dose = 300;
    const vd = 30;
    const doseOverVd = dose / vd; // 10 mg/L
    const ka = 1.5;
    const ke = 0.12;
    const cl = vd * ke; // 3.6 L/h
    const tau = 12;

    const times = [0, 0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 10, 12];
    const profile = createBlankProfile({
      id: 'ss-1c-ev',
      subjectId: 'SS-EV1',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: doseOverVd * evaluateSteadyStateBatemanFactor(ka, ke, t, tau),
        }),
      ),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;
    const p = fit.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('1comp-extravascular');
    expect(fit.identifiable).toBe(true);
    expect(fit.apparentParameters).toBe(true);

    expect(result.feathering.status).toBe('valid-absorption');
    expect(result.feathering.steadyStateIntervalHours).toBeCloseTo(tau, 10);
    expect(
      result.feathering.derivationTrace.sections[0]!.steps.some(
        (s) => s.id === 'feathering-steady-state-backscale',
      ),
    ).toBe(true);

    expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k10.display, ke)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vd.display, vd)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.cl.display, cl)).toBeLessThan(0.1);
    expect(evaluateCandidateDisplay(fit, 0)).toBeCloseTo(evaluateCandidateDisplay(fit, tau)!, 10);

    // KaTeX trace validity and steady-state accumulation factor formula
    const eqStep = fit.derivationTrace.sections[0]!.steps.find(
      (s) => s.id === 'comp-model-equation',
    )!;
    expect(eqStep.symbolicLatex).toContain('1 - e^{-k_e');
    assertAllLatexStrictlyValid(result.derivationTrace);
    assertAllLatexStrictlyValid(result.feathering.derivationTrace);
    assertAllLatexStrictlyValid(fit.derivationTrace);

    // Non-linear MM Extravascular (#46) never claims identifiability on linear steady-state data
    const mmEv = result.candidates.find((c) => c.modelId === '1comp-mm-extravascular')!;
    expect(mmEv.status === 'skipped' || !mmEv.identifiable).toBe(true);
  });

  it('recovers 2-Comp Extravascular steady-state parameters within < 1% and runs exact steady-state Double Feathering', () => {
    const dose = 500;
    const vc = 10;
    const doseOverVc = dose / vc; // 50 mg/L
    const k10 = 0.25;
    const k12 = 0.6;
    const k21 = 0.3;
    const ka = 3.0;
    const tau = 12;
    const trueCl = vc * k10; // 2.5 L/h
    const trueQ = vc * k12; // 6.0 L/h
    const trueV2 = vc * (k12 / k21); // 20 L

    const times = [0, 0.15, 0.3, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 10, 12];
    const profile = createBlankProfile({
      id: 'ss-2c-ev',
      subjectId: 'SS-EV2',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration:
            doseOverVc * evaluateSteadyStateTwoCompExtravascularUnit(k10, k12, k21, ka, t, tau),
        }),
      ),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '2comp-extravascular')!;
    const p = fit.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('2comp-extravascular');
    expect(fit.identifiable).toBe(true);
    expect(result.feathering.status).toBe('valid-2comp-absorption');

    expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.k10.display, k10)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.k12.display, k12)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.k21.display, k21)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vc.display, vc)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.v2.display, trueV2)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.cl.display, trueCl)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.q.display, trueQ)).toBeLessThan(1.0);
    expect(evaluateCandidateDisplay(fit, 0)).toBeCloseTo(evaluateCandidateDisplay(fit, tau)!, 10);
    assertAllLatexStrictlyValid(fit.derivationTrace);
  });

  it('auto-activates and recovers 1-Comp Extravascular +t_lag at steady state (including t = 0 trough and wrapped pre-lag carryover) within < 1%', () => {
    const dose = 500;
    const vd = 25;
    const doseOverVd = dose / vd; // 20 mg/L
    const ka = 1.4;
    const ke = 0.12;
    const tLag = 1.25;
    const tau = 12;

    const times = [0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 6.0, 8.0, 10.0, 12.0];
    const profile = createBlankProfile({
      id: 'ss-1c-ev-tlag',
      subjectId: 'SS-EV1-LAG',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: doseOverVd * evaluateSteadyStateBatemanFactor(ka, ke, t, tau, tLag),
        }),
      ),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    const p = fit.parameters!;

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.lagTime.candidatesActivated).toBe(true);
    expect(result.recommendedModelId).toBe('1comp-extravascular-tlag');
    expect(fit.status).toBe('fitted');
    expect(fit.identifiable).toBe(true);

    expect(relativeErrorPct(p.tLag.display, tLag)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.k10.display, ke)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vd.display, vd)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.cl.display, vd * ke)).toBeLessThan(1.0);

    // Exact periodicity C_ss(0^-) = C_ss(tau) and wrapped carryover continuity
    expect(evaluateCandidateDisplay(fit, 0)).toBeCloseTo(evaluateCandidateDisplay(fit, tau)!, 10);
    assertAllLatexStrictlyValid(fit.derivationTrace);
  });

  it('emits steady-state wrapped carryover equations and min(Tmax, τ) bound in Model ID lag Derivation Trace', () => {
    const dose = 400;
    const vd = 25;
    const ka = 1.6;
    const ke = 0.14;
    const tLag = 1.25;
    const tau = 12;
    const times = [0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 6.0, 8.0, 10.0, 12.0];
    const profile = createBlankProfile({
      id: 'ss-1c-ev-tlag-trace',
      subjectId: 'SS-EV1-LAG-TR',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: (dose / vd) * evaluateSteadyStateBatemanFactor(ka, ke, t, tau, tLag),
        }),
      ),
    });

    const result = identifyModels(profile);
    const lagStep = result.derivationTrace.sections
      .flatMap((s) => s.steps)
      .find((s) => s.id === 'model-id-lag-time')!;

    expect(lagStep).toBeDefined();
    expect(lagStep.symbolicLatex).toContain('\\bmod \\tau');
    expect(lagStep.symbolicLatex).toContain('\\min(T_{\\max}, \\tau)');
    expect(lagStep.symbolicLatex).not.toContain('C(t) = 0');
    expect(result.lagTime.upperBoundBase).toBeCloseTo(Math.min(result.routeInference.tMaxBase, tau), 10);
    assertAllLatexStrictlyValid(result.derivationTrace);
  });

  it('recovers 2-Comp Extravascular +t_lag at steady state within < 1% under 1/y² weighting', () => {
    const dose = 500;
    const vc = 10;
    const doseOverVc = dose / vc;
    const k10 = 0.25;
    const k12 = 0.6;
    const k21 = 0.3;
    const ka = 2.5;
    const tLag = 1.0;
    const tau = 12;

    const times = [0, 0.5, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0, 10.0, 12.0];
    const profile = createBlankProfile({
      id: 'ss-2c-ev-tlag',
      subjectId: 'SS-EV2-LAG',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: tau,
      weightingScheme: '1/c2',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: dose }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration:
            doseOverVc *
            evaluateSteadyStateTwoCompExtravascularUnit(k10, k12, k21, ka, t, tau, tLag),
        }),
      ),
    });

    const result = identifyModels(profile, { lagTimeMode: 'include' });
    const fit = result.candidates.find((c) => c.modelId === '2comp-extravascular-tlag')!;
    const p = fit.parameters!;

    expect(result.recommendedModelId).toBe('2comp-extravascular-tlag');
    expect(fit.status).toBe('fitted');
    expect(fit.identifiable).toBe(true);
    expect(relativeErrorPct(p.tLag.display, tLag)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.k10.display, k10)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.vc.display, vc)).toBeLessThan(1.0);
    expect(relativeErrorPct(p.cl.display, vc * k10)).toBeLessThan(1.0);
    expect(evaluateCandidateDisplay(fit, 0)).toBeCloseTo(evaluateCandidateDisplay(fit, tau)!, 10);
  });

  function makeSteadyStateOverrideProfile() {
    const dose = 300;
    const vd = 30;
    const ka = 1.5;
    const ke = 0.12;
    const tau = 12;
    const times = [0, 0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 10, 12];
    return {
      dose,
      vd,
      ka,
      ke,
      tau,
      times,
      profile: createBlankProfile({
        id: 'ss-overrides',
        subjectId: 'SS-OVR',
        dosingMode: 'steady-state-interval',
        steadyStateInterval: tau,
        dosingEvents: [{ id: 'dose-1', time: 0, amount: dose, bioavailability: 0.75 }],
        observations: times.map((t, i) =>
          createObservation({
            id: `obs-${i + 1}`,
            time: t,
            concentration: (dose / vd) * evaluateSteadyStateBatemanFactor(ka, ke, t, tau),
          }),
        ),
      }),
    };
  }

  it('produces bit-identical deterministic output across repeated steady-state runs', () => {
    const { profile } = makeSteadyStateOverrideProfile();
    expect(JSON.stringify(identifyModels(profile))).toBe(JSON.stringify(identifyModels(profile)));
  });

  it('scales apparent parameters by bioavailability F on Steady-State Interval profiles', () => {
    const { profile, vd, ke } = makeSteadyStateOverrideProfile();
    const fit = identifyModels(profile).candidates.find((c) => c.modelId === '1comp-extravascular')!;
    expect(fit.apparentParameters).toBe(false);
    expect(fit.parameters!.cl.symbol).toBe('CL');
    expect(relativeErrorPct(fit.parameters!.cl.display, vd * ke * 0.75)).toBeLessThan(0.1);
    expect(relativeErrorPct(fit.parameters!.vd.display, vd * 0.75)).toBeLessThan(0.1);
  });

  it('links fitted single-dose parameters cleanly into Clinical Dosing from Steady-State Interval fits', () => {
    const { profile, vd, ke } = makeSteadyStateOverrideProfile();
    const fit = identifyModels(profile).candidates.find((c) => c.modelId === '1comp-extravascular')!;
    const linked = extractLinkedLinearParameters(profile, fit);
    expect(linked.status).toBe('ready');
    expect(relativeErrorPct(getTerminalApproximationPk(linked.params!).clBase, vd * ke * 0.75)).toBeLessThan(0.1);
    expect(relativeErrorPct(getTerminalApproximationPk(linked.params!).vdBase, vd * 0.75)).toBeLessThan(0.1);
    expect(linked.params!.bioavailability).toBeCloseTo(0.75, 10);
  });

  it('switches to the Flip-Flop branch reactively on Steady-State Interval profiles', () => {
    const { profile, ka, ke } = makeSteadyStateOverrideProfile();
    const flipFit = identifyModels(profile, { flipFlop: true }).candidates.find(
      (c) => c.modelId === '1comp-extravascular',
    )!;
    expect(isCandidateFlipFlop(flipFit)).toBe(true);
    expect(relativeErrorPct(flipFit.parameters!.ka.display, ke)).toBeLessThan(0.1);
    expect(relativeErrorPct(flipFit.parameters!.k10.display, ka)).toBeLessThan(0.1);
  });

  it('respects outlier exclusion and Weighting Scheme overrides on Steady-State Interval profiles', () => {
    const { profile, times } = makeSteadyStateOverrideProfile();
    const withOutlierExcluded = {
      ...profile,
      weightingScheme: '1' as const,
      observations: profile.observations.map((obs) =>
        obs.id === 'obs-5' ? { ...obs, flags: { ...obs.flags, excluded: true } } : obs,
      ),
    };
    const excludedResult = identifyModels(withOutlierExcluded);
    expect(excludedResult.observationCount).toBe(times.length - 1);
    expect(excludedResult.weightingScheme).toBe('1');
  });

  it('applies manual Terminal Phase overrides reactively on Steady-State Interval profiles', () => {
    const { profile } = makeSteadyStateOverrideProfile();
    const autoResult = identifyModels(profile);
    const excludedTerminalId = autoResult.terminalPhase.selectedIds[0]!;
    const manualProfile = {
      ...profile,
      observations: profile.observations.map((obs) =>
        obs.id === excludedTerminalId
          ? { ...obs, flags: { ...obs.flags, terminalOverride: 'exclude' as const } }
          : obs,
      ),
    };
    const manualResult = identifyModels(manualProfile);
    expect(manualResult.terminalPhase.mode).toBe('manual');
    expect(manualResult.terminalPhase.selectedIds).not.toContain(excludedTerminalId);
    expect(manualResult.feathering.terminalObservationIds).toEqual(
      manualResult.terminalPhase.selectedIds,
    );
    expect(manualResult.recommendedModelId).toBe('1comp-extravascular');
  });
});

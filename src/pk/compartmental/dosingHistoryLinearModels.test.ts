import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid } from '../derivationTraceTestUtils';
import {
  createBlankProfile,
  createObservation,
  evaluateCandidateDisplay,
  identifyModels,
} from '../index';
import type { AdministrationRoute, DosingEvent } from '../core/types';

/*
 * Seam 1 (ADR-0006, #45): linear Structural Models over an arbitrary Dosing History recover the
 * true parameters within 1% on noiseless data. Concentrations come from closed-form superposition
 * written out here, independent of the production regimen code.
 */

interface Dose {
  readonly time: number;
  readonly amount: number;
  readonly infusionDuration?: number;
}

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

function superpose(doses: readonly Dose[], time: number, unit: (dose: Dose, dt: number) => number) {
  return doses.reduce((sum, dose) => (dose.time < time ? sum + unit(dose, time - dose.time) : sum), 0);
}

function bolusOneComp(vd: number, ke: number) {
  return (dose: Dose, dt: number) => (dose.amount / vd) * Math.exp(-ke * dt);
}

function bolusTwoComp(a: number, alpha: number, b: number, beta: number, refDose: number) {
  return (dose: Dose, dt: number) =>
    (dose.amount / refDose) * (a * Math.exp(-alpha * dt) + b * Math.exp(-beta * dt));
}

function bolusMultiExp(terms: readonly (readonly [number, number])[], refDose: number) {
  return (dose: Dose, dt: number) =>
    (dose.amount / refDose) * terms.reduce((sum, [a, rate]) => sum + a * Math.exp(-rate * dt), 0);
}

function infusionMultiExp(terms: readonly (readonly [number, number])[], refDose: number) {
  return (dose: Dose, dt: number) => {
    const tInf = dose.infusionDuration!;
    return (
      (dose.amount / refDose) *
      terms.reduce((sum, [a, rate]) => {
        const during = (1 - Math.exp(-rate * Math.min(dt, tInf))) / (rate * tInf);
        return sum + a * during * Math.exp(-rate * Math.max(dt - tInf, 0));
      }, 0)
    );
  };
}

function extravascularTwoComp(
  vc: number,
  ka: number,
  k10: number,
  k12: number,
  k21: number,
  tLag = 0,
) {
  const sum = k10 + k12 + k21;
  const disc = Math.sqrt(sum * sum - 4 * k10 * k21);
  const alpha = (sum + disc) / 2;
  const beta = (sum - disc) / 2;
  return (dose: Dose, dt: number) => {
    const t = dt - tLag;
    if (t <= 0) return 0;
    const scale = (dose.amount * ka) / vc;
    return (
      scale *
      (((k21 - alpha) / ((ka - alpha) * (beta - alpha))) * Math.exp(-alpha * t) +
        ((k21 - beta) / ((ka - beta) * (alpha - beta))) * Math.exp(-beta * t) +
        ((k21 - ka) / ((alpha - ka) * (beta - ka))) * Math.exp(-ka * t))
    );
  };
}

function infusionOneComp(vd: number, ke: number) {
  return (dose: Dose, dt: number) => {
    const tInf = dose.infusionDuration!;
    const rate = dose.amount / tInf;
    const during = (rate / (vd * ke)) * (1 - Math.exp(-ke * Math.min(dt, tInf)));
    return during * Math.exp(-ke * Math.max(dt - tInf, 0));
  };
}

function extravascularOneComp(vd: number, ka: number, ke: number, tLag = 0) {
  return (dose: Dose, dt: number) => {
    const shifted = dt - tLag;
    if (shifted <= 0) return 0;
    return ((dose.amount * ka) / (vd * (ka - ke))) * (Math.exp(-ke * shifted) - Math.exp(-ka * shifted));
  };
}

function historyProfile(args: {
  readonly id: string;
  readonly route: AdministrationRoute;
  readonly doses: readonly Dose[];
  readonly times: readonly number[];
  readonly unit: (dose: Dose, dt: number) => number;
}) {
  const dosingEvents: DosingEvent[] = args.doses.map((dose, i) => ({
    id: `dose-${i + 1}`,
    time: dose.time,
    amount: dose.amount,
    route: args.route,
    ...(dose.infusionDuration !== undefined ? { infusionDuration: dose.infusionDuration } : {}),
  }));
  return createBlankProfile({
    id: args.id,
    dosingMode: 'dosing-history',
    dosingEvents,
    observations: args.times.map((t, i) =>
      createObservation({
        id: `obs-${i + 1}`,
        time: t,
        concentration: superpose(args.doses, t, args.unit),
      }),
    ),
  });
}

const LOADING_MAINTENANCE: readonly Dose[] = [
  { time: 0, amount: 1000 },
  { time: 12, amount: 500 },
  { time: 24, amount: 500 },
  { time: 36, amount: 500 },
];

const TRACE_PROFILE = historyProfile({
  id: 'dh-trace',
  route: 'iv-bolus',
  doses: LOADING_MAINTENANCE,
  times: [0.5, 1, 2, 4, 8, 12, 13, 18, 24, 36, 37, 48],
  unit: bolusOneComp(25, 0.12),
});

describe('Dosing History linear Structural Models (Seam 1)', () => {
  it('recovers 1-Comp IV Bolus parameters for a loading + maintenance regimen via first-interval Feathering', () => {
    const vd = 25;
    const ke = 0.12;
    const profile = historyProfile({
      id: 'dh-1c-bolus',
      route: 'iv-bolus',
      doses: LOADING_MAINTENANCE,
      times: [0.5, 1, 2, 4, 8, 12, 13, 18, 24, 30, 36, 37, 40, 44, 48],
      unit: bolusOneComp(vd, ke),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;

    expect(result.feathering.stage1Method).toBe('first-interval-feathering');
    expect(fit.status).toBe('fitted');
    expect(relativeErrorPct(fit.parameters!.vd.display, vd)).toBeLessThan(1);
    expect(relativeErrorPct(fit.parameters!.k10.display, ke)).toBeLessThan(1);
  });

  it('recovers 2-Comp IV Bolus parameters over an irregular Dosing History', () => {
    const [a, alpha, b, beta] = [30, 1.2, 8, 0.1];
    const doses: Dose[] = [
      { time: 0, amount: 500 },
      { time: 7, amount: 500 },
      { time: 20, amount: 250 },
      { time: 29, amount: 500 },
    ];
    const profile = historyProfile({
      id: 'dh-2c-bolus',
      route: 'iv-bolus',
      doses,
      times: [0.25, 0.5, 1, 2, 3, 5, 7, 8, 10, 14, 20, 21, 24, 29, 29.5, 31, 36, 44, 52],
      unit: bolusTwoComp(a, alpha, b, beta, 500),
    });

    const fit = identifyModels(profile).candidates.find((c) => c.modelId === '2comp-iv-bolus')!;
    const p = fit.parameters!;

    expect(relativeErrorPct(p.A.display, a)).toBeLessThan(1);
    expect(relativeErrorPct(p.alpha.display, alpha)).toBeLessThan(1);
    expect(relativeErrorPct(p.B.display, b)).toBeLessThan(1);
    expect(relativeErrorPct(p.beta.display, beta)).toBeLessThan(1);
  });

  it('recovers 1-Comp IV Infusion parameters with per-event infusion durations', () => {
    const vd = 30;
    const ke = 0.15;
    const doses: Dose[] = [
      { time: 0, amount: 900, infusionDuration: 1 },
      { time: 8, amount: 600, infusionDuration: 0.5 },
      { time: 16, amount: 600, infusionDuration: 0.5 },
      { time: 24, amount: 600, infusionDuration: 0.5 },
    ];
    const profile = historyProfile({
      id: 'dh-1c-infusion',
      route: 'iv-infusion',
      doses,
      times: [0.5, 1, 1.5, 2, 4, 6, 8, 8.5, 10, 16, 16.5, 20, 24, 24.5, 26, 30, 36],
      unit: infusionOneComp(vd, ke),
    });

    const fit = identifyModels(profile).candidates.find((c) => c.modelId === '1comp-iv-infusion')!;

    expect(fit.status).toBe('fitted');
    expect(relativeErrorPct(fit.parameters!.vd.display, vd)).toBeLessThan(1);
    expect(relativeErrorPct(fit.parameters!.k10.display, ke)).toBeLessThan(1);
  });

  it('applies a post-plot T_inf override to every Dosing Event, replacing per-event durations', () => {
    const vd = 30;
    const ke = 0.15;
    const recorded: Dose[] = [
      { time: 0, amount: 900, infusionDuration: 1 },
      { time: 8, amount: 600, infusionDuration: 0.5 },
      { time: 16, amount: 600, infusionDuration: 0.5 },
    ];
    const actual = recorded.map((dose) => ({ ...dose, infusionDuration: 1 }));
    const profile = historyProfile({
      id: 'dh-tinf-override',
      route: 'iv-infusion',
      doses: recorded,
      times: [0.5, 1, 1.5, 2, 4, 6, 8, 8.5, 9, 10, 16, 16.5, 17, 20, 24],
      unit: infusionOneComp(vd, ke),
    });
    const overridden = {
      ...profile,
      observations: profile.observations.map((obs) =>
        createObservation({
          id: obs.id,
          time: obs.time,
          concentration: superpose(actual, obs.time, infusionOneComp(vd, ke)),
        }),
      ),
    };

    const fit = identifyModels(overridden, { infusionDurationHours: 1 }).candidates.find(
      (c) => c.modelId === '1comp-iv-infusion',
    )!;

    expect(relativeErrorPct(fit.parameters!.vd.display, vd)).toBeLessThan(1);
    expect(relativeErrorPct(fit.parameters!.k10.display, ke)).toBeLessThan(1);
  });

  it('seeds sparse late-interval-only Extravascular samples by superposition QR and recovers parameters', () => {
    const [vd, ka, ke] = [40, 1.1, 0.09];
    const doses: Dose[] = [
      { time: 0, amount: 600 },
      { time: 12, amount: 300 },
      { time: 24, amount: 300 },
      { time: 36, amount: 300 },
      { time: 48, amount: 300 },
    ];
    const profile = historyProfile({
      id: 'dh-1c-ev-sparse',
      route: 'extravascular',
      doses,
      times: [11, 36, 37, 38, 40, 43, 48, 49, 50, 52, 55, 60, 66, 72],
      unit: extravascularOneComp(vd, ka, ke),
    });

    const result = identifyModels(profile);
    const fit = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(result.feathering.stage1Method).toBe('superposition-qr');
    expect(relativeErrorPct(fit.parameters!.ka.display, ka)).toBeLessThan(1);
    expect(relativeErrorPct(fit.parameters!.k10.display, ke)).toBeLessThan(1);
    expect(relativeErrorPct(fit.parameters!.vd.display, vd)).toBeLessThan(1);
  });

  it('treats an Observation at a dose time as the pre-dose trough C(t_dose⁻)', () => {
    const [vd, ka, ke] = [40, 1.1, 0.09];
    const unit = extravascularOneComp(vd, ka, ke);
    const profile = historyProfile({
      id: 'dh-1c-ev-trough',
      route: 'extravascular',
      doses: LOADING_MAINTENANCE,
      times: [0.5, 1, 2, 3, 5, 8, 12, 13, 15, 24, 25, 28, 36, 37, 40, 48],
      unit,
    });

    const fit = identifyModels(profile).candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(relativeErrorPct(fit.parameters!.k10.display, ke)).toBeLessThan(1);
    expect(evaluateCandidateDisplay(fit, 24)).toBeCloseTo(superpose(LOADING_MAINTENANCE, 24, unit), 4);
  });

  it('recovers an Absorption Lag Time over a Dosing History', () => {
    const [vd, ka, ke, tLag] = [40, 1.4, 0.1, 0.6];
    const profile = historyProfile({
      id: 'dh-1c-ev-tlag',
      route: 'extravascular',
      doses: LOADING_MAINTENANCE,
      times: [0.25, 0.75, 1, 1.5, 2, 3, 5, 8, 12, 12.5, 13, 14, 18, 24, 25, 30, 36, 37, 40, 48],
      unit: extravascularOneComp(vd, ka, ke, tLag),
    });

    const result = identifyModels(profile, { lagTimeMode: 'include' });
    const fit = result.candidates.find((c) => c.modelId === '1comp-extravascular-tlag')!;
    const p = fit.parameters!;

    expect(relativeErrorPct(p.tLag.display, tLag)).toBeLessThan(1);
    expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(1);
    expect(relativeErrorPct(p.k10.display, ke)).toBeLessThan(1);
  });

  it('is deterministic: two identical runs give bit-identical parameters', () => {
    const profile = historyProfile({
      id: 'dh-determinism',
      route: 'extravascular',
      doses: LOADING_MAINTENANCE,
      times: [11, 24, 25, 26, 28, 31, 36, 37, 38, 40, 44, 48],
      unit: extravascularOneComp(40, 1.1, 0.09),
    });

    const first = identifyModels(profile).candidates.map((c) => c.parameters);
    const second = identifyModels(profile).candidates.map((c) => c.parameters);

    expect(second).toEqual(first);
  });

  it('skips Michaelis-Menten candidates for a Dosing History', () => {
    const result = identifyModels(TRACE_PROFILE);

    expect(result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!.status).toBe('skipped');
  });

  it('documents the superposition sum in the fitted Structural Model Derivation Trace', () => {
    const result = identifyModels(TRACE_PROFILE);
    const fit = result.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    const allStepIds = fit.derivationTrace.sections.flatMap((s) => s.steps.map((step) => step.id));

    expect(allStepIds).toContain('dosing-history-superposition');
    assertAllLatexStrictlyValid(fit.derivationTrace);
    assertAllLatexStrictlyValid(result.feathering.derivationTrace);
    assertAllLatexStrictlyValid(result.derivationTrace);
  });

  it('recovers 3-Comp IV Bolus parameters from sparse late-interval samples via superposition QR', () => {
    const terms = [
      [40, 3],
      [12, 0.6],
      [5, 0.05],
    ] as const;
    const doses: Dose[] = [
      { time: 0, amount: 500 },
      { time: 24, amount: 500 },
      { time: 48, amount: 500 },
    ];
    const profile = historyProfile({
      id: 'dh-3c-bolus-qr',
      route: 'iv-bolus',
      doses,
      times: [23, 48.1, 48.25, 48.5, 48.75, 49, 49.5, 50, 51, 52, 54, 57, 60, 66, 72, 84, 96, 120],
      unit: bolusMultiExp(terms, 500),
    });

    const result = identifyModels(profile, { routeOverride: 'iv-bolus' });
    const p = result.candidates.find((c) => c.modelId === '3comp-iv-bolus')!.parameters!;

    expect(result.feathering.stage1Method).toBe('superposition-qr');
    expect(relativeErrorPct(p.A.display, 40)).toBeLessThan(1);
    expect(relativeErrorPct(p.alpha.display, 3)).toBeLessThan(1);
    expect(relativeErrorPct(p.B.display, 12)).toBeLessThan(1);
    expect(relativeErrorPct(p.beta.display, 0.6)).toBeLessThan(1);
    expect(relativeErrorPct(p.C.display, 5)).toBeLessThan(1);
    expect(relativeErrorPct(p.gamma.display, 0.05)).toBeLessThan(1);
  });

  it('recovers 2-Comp IV Infusion parameters over a loading + maintenance Dosing History', () => {
    const terms = [
      [45, 1.5],
      [15, 0.1],
    ] as const;
    const doses: Dose[] = [
      { time: 0, amount: 2000, infusionDuration: 1 },
      { time: 12, amount: 1000, infusionDuration: 1 },
      { time: 24, amount: 1000, infusionDuration: 1 },
    ];
    const profile = historyProfile({
      id: 'dh-2c-infusion',
      route: 'iv-infusion',
      doses,
      times: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 13, 18, 24, 25, 27, 30, 36],
      unit: infusionMultiExp(terms, 2000),
    });

    const p = identifyModels(profile).candidates.find((c) => c.modelId === '2comp-iv-infusion')!
      .parameters!;

    expect(relativeErrorPct(p.A.display, 45)).toBeLessThan(1);
    expect(relativeErrorPct(p.alpha.display, 1.5)).toBeLessThan(1);
    expect(relativeErrorPct(p.B.display, 15)).toBeLessThan(1);
    expect(relativeErrorPct(p.beta.display, 0.1)).toBeLessThan(1);
  });

  it('recovers 2-Comp IV Bolus parameters from sparse late-interval samples via superposition QR', () => {
    const doses: Dose[] = [
      { time: 0, amount: 500 },
      { time: 12, amount: 500 },
      { time: 24, amount: 500 },
    ];
    const profile = historyProfile({
      id: 'dh-2c-bolus-qr',
      route: 'iv-bolus',
      doses,
      times: [11, 24.25, 24.5, 25, 26, 27, 29, 31, 34, 36, 42, 48, 60],
      unit: bolusTwoComp(30, 1.2, 8, 0.1, 500),
    });

    const result = identifyModels(profile);
    const p = result.candidates.find((c) => c.modelId === '2comp-iv-bolus')!.parameters!;

    expect(result.feathering.stage1Method).toBe('superposition-qr');
    expect(relativeErrorPct(p.alpha.display, 1.2)).toBeLessThan(1);
    expect(relativeErrorPct(p.beta.display, 0.1)).toBeLessThan(1);
  });

  it('recovers 2-Comp Extravascular parameters over a Dosing History', () => {
    const [vc, ka, k10, k12, k21] = [20, 1.8, 0.15, 0.4, 0.2];
    const profile = historyProfile({
      id: 'dh-2c-ev',
      route: 'extravascular',
      doses: LOADING_MAINTENANCE,
      times: [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 10, 12, 24, 36, 36.5, 37, 38, 40, 42, 44, 48, 60, 72],
      unit: extravascularTwoComp(vc, ka, k10, k12, k21),
    });

    const p = identifyModels(profile).candidates.find((c) => c.modelId === '2comp-extravascular')!
      .parameters!;

    expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(1);
    expect(relativeErrorPct(p.k10.display, k10)).toBeLessThan(1);
    expect(relativeErrorPct(p.k12.display, k12)).toBeLessThan(1);
    expect(relativeErrorPct(p.k21.display, k21)).toBeLessThan(1);
    expect(relativeErrorPct(p.vc.display, vc)).toBeLessThan(1);
  });

  it('recovers 2-Comp Extravascular + t_lag parameters over a Dosing History', () => {
    const [vc, ka, k10, k12, k21, tLag] = [20, 1.8, 0.15, 0.4, 0.2, 0.5];
    const profile = historyProfile({
      id: 'dh-2c-ev-tlag',
      route: 'extravascular',
      doses: LOADING_MAINTENANCE,
      times: [0.25, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 10, 12, 24, 36, 36.75, 37, 38, 40, 42, 44, 48, 60, 72],
      unit: extravascularTwoComp(vc, ka, k10, k12, k21, tLag),
    });

    const p = identifyModels(profile, { lagTimeMode: 'include' }).candidates.find(
      (c) => c.modelId === '2comp-extravascular-tlag',
    )!.parameters!;

    expect(relativeErrorPct(p.tLag.display, tLag)).toBeLessThan(1);
    expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(1);
    expect(relativeErrorPct(p.k10.display, k10)).toBeLessThan(1);
    expect(relativeErrorPct(p.vc.display, vc)).toBeLessThan(1);
  });
});

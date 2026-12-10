import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid, findStep } from '../derivationTraceTestUtils';
import { type DerivationTrace } from '../core/derivationTraceTypes';
import {
  createBlankProfile,
  createObservation,
  evaluateCandidateDisplay,
  identifyModels,
  solveMichaelisMentenRegimen,
  type MmRegimenModel,
} from '../index';
import type { AdministrationRoute, DosingEvent, LagTimeMode, StructuralModelId } from '../core/types';
import { type LinearDosingRegimen } from '../kinetics/dosingRegimen';

/*
 * Seam 1 (ADR-0006, #46): 1-Compartment Michaelis–Menten over a Dosing History (piecewise RK4)
 * and a Steady-State Interval (periodic shooting) recovers phenytoin-like (V_d, V_max, K_m[, k_a,
 * t_lag]) within 1% on noiseless data and wins AICc over the linear models. Data come from the
 * regimen solver, whose accuracy is proven independently in michaelisMentenRegimenOde.test.ts.
 */

// Phenytoin-like (mg, L, h): V_d = 50 L, V_max = 20 mg/h, K_m = 4 mg/L.
const VD = 50;
const VMAX = 20;
const KM = 4;
const KA = 1.2;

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

function simulate(
  model: Omit<MmRegimenModel, 'scale' | 'vm' | 'km' | 'regimen'>,
  referenceDose: number,
  regimen: LinearDosingRegimen,
  times: readonly number[],
): readonly number[] {
  return solveMichaelisMentenRegimen(
    { ...model, scale: referenceDose / VD, vm: VMAX / VD, km: KM, regimen },
    times,
  );
}

function historyProfile(args: {
  readonly id: string;
  readonly route: AdministrationRoute;
  readonly doses: readonly Dose[];
  readonly times: readonly number[];
  readonly concentrations: readonly number[];
  readonly lagTimeMode?: LagTimeMode;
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
    ...(args.lagTimeMode ? { lagTimeMode: args.lagTimeMode } : {}),
    observations: args.times.map((t, i) =>
      createObservation({ id: `obs-${i + 1}`, time: t, concentration: args.concentrations[i]! }),
    ),
  });
}

function toRegimen(doses: readonly Dose[]): LinearDosingRegimen {
  return {
    kind: 'history',
    doses: doses.map((d) => ({
      time: d.time,
      scale: d.amount / doses[0]!.amount,
      ...(d.infusionDuration !== undefined ? { infusionDuration: d.infusionDuration } : {}),
    })),
  };
}

const LOADING_MAINTENANCE: readonly Dose[] = [
  { time: 0, amount: 800 },
  { time: 24, amount: 300 },
  { time: 48, amount: 300 },
  { time: 72, amount: 300 },
];
const HISTORY_TIMES = [0.5, 1, 2, 4, 8, 12, 18, 24, 25, 28, 36, 48, 49, 52, 60, 72, 73, 76, 84, 96, 108];

function expectMmRecovered(
  result: ReturnType<typeof identifyModels>,
  modelId: StructuralModelId,
  extra: { readonly ka?: number; readonly tLag?: number } = {},
) {
  const mm = result.candidates.find((c) => c.modelId === modelId)!;
  expect(mm.status).toBe('fitted');
  const p = mm.parameters!;
  expect(relativeErrorPct(p.vd.display, VD)).toBeLessThan(1);
  expect(relativeErrorPct(p.vmax.display, VMAX)).toBeLessThan(1);
  expect(relativeErrorPct(p.km.display, KM)).toBeLessThan(1);
  if (extra.ka !== undefined) expect(relativeErrorPct(p.ka.display, extra.ka)).toBeLessThan(1);
  if (extra.tLag !== undefined) expect(relativeErrorPct(p.tLag.display, extra.tLag)).toBeLessThan(1);
  const linearAiccs = result.candidates
    .filter((c) => c.status === 'fitted' && !c.modelId.includes('-mm-'))
    .map((c) => c.metrics!.aicc!);
  expect(mm.metrics!.aicc!).toBeLessThan(Math.min(...linearAiccs));
}

describe('Dosing History 1-Compartment Michaelis–Menten fitting (Seam 1)', () => {
  it('recovers a phenytoin-like IV Bolus loading + maintenance accumulation curve and wins AICc', () => {
    const concentrations = simulate({ route: 'iv-bolus' }, 800, toRegimen(LOADING_MAINTENANCE), HISTORY_TIMES);
    const result = identifyModels(
      historyProfile({
        id: 'dh-mm-bolus',
        route: 'iv-bolus',
        doses: LOADING_MAINTENANCE,
        times: HISTORY_TIMES,
        concentrations,
      }),
    );
    expect(result.recommendedModelId).toBe('1comp-mm-iv-bolus');
    expectMmRecovered(result, '1comp-mm-iv-bolus');
  });
});

describe('Dosing History 1-Compartment Michaelis–Menten fitting — other routes (Seam 1)', () => {
  it('recovers an IV Infusion Dosing History with per-event infusion durations', () => {
    const doses: Dose[] = LOADING_MAINTENANCE.map((d, i) => ({ ...d, infusionDuration: i === 0 ? 2 : 1 }));
    const times = HISTORY_TIMES.filter((t) => t !== 1);
    const concentrations = simulate({ route: 'iv-infusion', infusionDuration: 2 }, 800, toRegimen(doses), times);
    const result = identifyModels(
      historyProfile({ id: 'dh-mm-inf', route: 'iv-infusion', doses, times, concentrations }),
    );
    expectMmRecovered(result, '1comp-mm-iv-infusion');
  });

  it('recovers an Extravascular (oral) phenytoin-like Dosing History including k_a', () => {
    const concentrations = simulate({ route: 'extravascular', ka: KA }, 800, toRegimen(LOADING_MAINTENANCE), HISTORY_TIMES);
    const result = identifyModels(
      historyProfile({
        id: 'dh-mm-ev',
        route: 'extravascular',
        doses: LOADING_MAINTENANCE,
        times: HISTORY_TIMES,
        concentrations,
      }),
    );
    expectMmRecovered(result, '1comp-mm-extravascular', { ka: KA });
  });

  it('recovers an Extravascular + t_lag Dosing History including k_a and t_lag', () => {
    const tLag = 0.6;
    const times = [0.75, 1, 1.5, 2, 3, 4, 8, 12, 18, 24, 25, 26, 28, 36, 48, 49, 50, 52, 60, 72, 73, 76, 84, 96];
    const concentrations = simulate({ route: 'extravascular', ka: KA, tLag }, 800, toRegimen(LOADING_MAINTENANCE), times);
    const result = identifyModels(
      historyProfile({
        id: 'dh-mm-ev-lag',
        route: 'extravascular',
        doses: LOADING_MAINTENANCE,
        times,
        concentrations,
        lagTimeMode: 'include',
      }),
    );
    expectMmRecovered(result, '1comp-mm-extravascular-tlag', { ka: KA, tLag });
  });

  it('does not let Michaelis–Menten beat the linear model on a truly linear Dosing History', () => {
    const vd = 50;
    const ke = 0.08;
    const concentrations = HISTORY_TIMES.map((t) =>
      LOADING_MAINTENANCE.filter((d) => d.time < t).reduce(
        (sum, d) => sum + (d.amount / vd) * Math.exp(-ke * (t - d.time)),
        0,
      ),
    );
    const result = identifyModels(
      historyProfile({
        id: 'dh-linear',
        route: 'iv-bolus',
        doses: LOADING_MAINTENANCE,
        times: HISTORY_TIMES,
        concentrations,
      }),
    );
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    expect(result.recommendedModelId).toBe('1comp-iv-bolus');
    expect(mm.status === 'skipped' || mm.identifiable === false).toBe(true);
  });
});

function steadyStateProfile(args: {
  readonly id: string;
  readonly route: AdministrationRoute;
  readonly dose: number;
  readonly tau: number;
  readonly infusionDuration?: number;
  readonly times: readonly number[];
  readonly concentrations: readonly number[];
  readonly lagTimeMode?: LagTimeMode;
}) {
  return createBlankProfile({
    id: args.id,
    dosingMode: 'steady-state-interval',
    steadyStateInterval: args.tau,
    dosingEvents: [
      {
        id: 'dose-1',
        time: 0,
        amount: args.dose,
        route: args.route,
        ...(args.infusionDuration !== undefined ? { infusionDuration: args.infusionDuration } : {}),
      },
    ],
    ...(args.lagTimeMode ? { lagTimeMode: args.lagTimeMode } : {}),
    observations: args.times.map((t, i) =>
      createObservation({ id: `obs-${i + 1}`, time: t, concentration: args.concentrations[i]! }),
    ),
  });
}

describe('Steady-State Interval 1-Compartment Michaelis–Menten fitting (Seam 1)', () => {
  // 200 mg every 12 h uses 83% of V_max: strongly saturated, still below F·D/τ < V_max.
  const TAU_SS = 12;
  const DOSE_SS = 200;
  const SS_TIMES = [0, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 10, 12];
  const regimen: LinearDosingRegimen = { kind: 'steady-state', tau: TAU_SS };

  it('recovers an IV Bolus Steady-State Interval and wins AICc', () => {
    const concentrations = simulate({ route: 'iv-bolus' }, DOSE_SS, regimen, SS_TIMES);
    const result = identifyModels(
      steadyStateProfile({ id: 'ss-mm-bolus', route: 'iv-bolus', dose: DOSE_SS, tau: TAU_SS, times: SS_TIMES, concentrations }),
    );
    expect(result.recommendedModelId).toBe('1comp-mm-iv-bolus');
    expectMmRecovered(result, '1comp-mm-iv-bolus');
  });

  it('recovers an IV Infusion Steady-State Interval', () => {
    const concentrations = simulate({ route: 'iv-infusion', infusionDuration: 1 }, DOSE_SS, regimen, SS_TIMES);
    const result = identifyModels(
      steadyStateProfile({
        id: 'ss-mm-inf',
        route: 'iv-infusion',
        dose: DOSE_SS,
        tau: TAU_SS,
        infusionDuration: 1,
        times: SS_TIMES,
        concentrations,
      }),
    );
    expectMmRecovered(result, '1comp-mm-iv-infusion');
  });

  it('recovers an Extravascular Steady-State Interval including k_a', () => {
    const concentrations = simulate({ route: 'extravascular', ka: KA }, DOSE_SS, regimen, SS_TIMES);
    const result = identifyModels(
      steadyStateProfile({ id: 'ss-mm-ev', route: 'extravascular', dose: DOSE_SS, tau: TAU_SS, times: SS_TIMES, concentrations }),
    );
    expectMmRecovered(result, '1comp-mm-extravascular', { ka: KA });
  });

  it('recovers an Extravascular + t_lag Steady-State Interval including k_a and t_lag', () => {
    const tLag = 0.6;
    const times = [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 10, 12];
    const concentrations = simulate({ route: 'extravascular', ka: KA, tLag }, DOSE_SS, regimen, times);
    const result = identifyModels(
      steadyStateProfile({
        id: 'ss-mm-ev-lag',
        route: 'extravascular',
        dose: DOSE_SS,
        tau: TAU_SS,
        times,
        concentrations,
        lagTimeMode: 'include',
      }),
    );
    expectMmRecovered(result, '1comp-mm-extravascular-tlag', { ka: KA, tLag });
  });
});

describe('Steady-State Interval linear profiles (Seam 1)', () => {
  it('does not let Michaelis–Menten beat the linear model on a truly linear Steady-State Interval', () => {
    const [vd, ke, tau, dose] = [50, 0.08, 12, 300];
    const times = [0, 0.5, 1, 2, 4, 6, 8, 10, 12];
    const concentrations = times.map((t) => {
      const tEff = t === 0 ? tau : t;
      return ((dose / vd) * Math.exp(-ke * tEff)) / (1 - Math.exp(-ke * tau));
    });
    const result = identifyModels(
      steadyStateProfile({ id: 'ss-linear', route: 'iv-bolus', dose, tau, times, concentrations }),
    );
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;

    expect(result.recommendedModelId).toBe('1comp-iv-bolus');
    expect(mm.status === 'skipped' || mm.identifiable === false).toBe(true);
  });
});

describe('Steady-State Interval saturation-boundary guard (Seam 1)', () => {
  it('flags a still-accumulating "steady-state" profile (no periodic orbit) unidentifiable at V_max ≈ F·D/τ', () => {
    // Interval 6 of a saturated regimen (F·D/τ = 1.25 V_max): C(τ) > C(0), so no periodic steady state fits.
    const times = [0, 0.5, 1, 2, 4, 6, 8, 10, 12];
    const doses = Array.from({ length: 6 }, (_, j) => ({ time: j * 12, scale: 1 }));
    const concentrations = solveMichaelisMentenRegimen(
      { route: 'iv-bolus', scale: 6, vm: 0.4, km: 4, regimen: { kind: 'history', doses } },
      times.map((t) => 60 + t),
    );
    const result = identifyModels(
      steadyStateProfile({ id: 'ss-saturated', route: 'iv-bolus', dose: 300, tau: 12, times, concentrations }),
    );
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;

    expect(mm.status).toBe('fitted');
    expect(mm.identifiable).toBe(false);
    expect(mm.warnings.map((w) => w.code)).toContain('MM_SATURATION_BOUNDARY');
    expect(Number.isFinite(mm.metrics!.aicc!)).toBe(true);
    expect(result.recommendedModelId).not.toBe('1comp-mm-iv-bolus');
  });
});

describe('Multi-dose Michaelis–Menten Derivation Trace and fitted curve (Seam 1)', () => {
  function stepIds(candidate: { readonly derivationTrace: DerivationTrace }): string[] {
    return candidate.derivationTrace.sections.flatMap((s) => s.steps.map((step) => step.id));
  }

  it('documents piecewise RK4 (not linear superposition) for a Dosing History fit', () => {
    const concentrations = simulate({ route: 'iv-bolus' }, 800, toRegimen(LOADING_MAINTENANCE), HISTORY_TIMES);
    const result = identifyModels(
      historyProfile({ id: 'dh-trace', route: 'iv-bolus', doses: LOADING_MAINTENANCE, times: HISTORY_TIMES, concentrations }),
    );
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;

    expect(stepIds(mm)).toContain('comp-mm-piecewise-rk4');
    expect(stepIds(mm)).not.toContain('dosing-history-superposition');
    assertAllLatexStrictlyValid(mm.derivationTrace);
  });

  it('documents saturation-constrained periodic Newton shooting for a Steady-State Interval fit', () => {
    const times = [0, 0.5, 1, 2, 3, 4, 6, 8, 10, 12];
    const concentrations = simulate({ route: 'extravascular', ka: KA }, 200, { kind: 'steady-state', tau: 12 }, times);
    const result = identifyModels(
      steadyStateProfile({ id: 'ss-trace', route: 'extravascular', dose: 200, tau: 12, times, concentrations }),
    );
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-extravascular')!;
    const shooting = findStep(mm.derivationTrace, 'comp-mm-periodic-shooting');

    expect(relativeErrorPct(shooting.resultValue, concentrations[0]!)).toBeLessThan(1);
    assertAllLatexStrictlyValid(mm.derivationTrace);
  });

  it('draws the fitted Dosing History curve with the bolus jump after each later dose', () => {
    const concentrations = simulate({ route: 'iv-bolus' }, 800, toRegimen(LOADING_MAINTENANCE), HISTORY_TIMES);
    const result = identifyModels(
      historyProfile({ id: 'dh-curve', route: 'iv-bolus', doses: LOADING_MAINTENANCE, times: HISTORY_TIMES, concentrations }),
    );
    const mm = result.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    const trough = evaluateCandidateDisplay(mm, 24)!;
    const afterDose = evaluateCandidateDisplay(mm, 24.000001)!;

    expect(relativeErrorPct(trough, concentrations[HISTORY_TIMES.indexOf(24)]!)).toBeLessThan(0.1);
    expect(afterDose - trough).toBeCloseTo(300 / VD, 3);
  });
});

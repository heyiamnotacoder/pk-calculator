import { describe, expect, it } from 'vitest';
import {
  solveMichaelisMentenIvBolus,
  solveMichaelisMentenPeriodicState,
  solveMichaelisMentenRegimen,
  solveMichaelisMentenRegimenWithSensitivities,
  type MmRegimenModel,
} from '../index';
import { type LinearDosingRegimen } from './dosingRegimen';

function relErr(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.abs(expected);
}

const TWO_BOLUS_HISTORY: LinearDosingRegimen = {
  kind: 'history',
  doses: [
    { time: 0, scale: 1 },
    { time: 12, scale: 0.5 },
  ],
};

describe('Dosing History Michaelis–Menten piecewise RK4 (Seam 1)', () => {
  it('evaluates an Observation at a later dose time as the pre-dose trough, then restarts from trough + bolus', () => {
    const vm = 2;
    const km = 4;
    const c0 = 25;
    const [trough] = solveMichaelisMentenIvBolus({ c0, vm, km }, [12]);
    const [restartedAt6] = solveMichaelisMentenIvBolus({ c0: trough! + 0.5 * c0, vm, km }, [6]);

    const [atDose, sixHoursLater] = solveMichaelisMentenRegimen(
      { route: 'iv-bolus', scale: c0, vm, km, regimen: TWO_BOLUS_HISTORY },
      [12, 18],
    );

    expect(relErr(atDose!, trough!)).toBeLessThan(1e-6);
    expect(relErr(sixHoursLater!, restartedAt6!)).toBeLessThan(1e-6);
  });
});

// Phenytoin-like (h, mg/L): Vmax/Vd = 0.4 mg/L/h, Km = 4 mg/L, maintenance S = 6 mg/L every 24 h.
const TAU = 24;
const PHENYTOIN = { scale: 6, vm: 0.4, km: 4 } as const;
const STEADY_STATE_MODELS: readonly (readonly [string, Omit<MmRegimenModel, 'regimen'>])[] = [
  ['IV Bolus', { route: 'iv-bolus', ...PHENYTOIN }],
  ['IV Infusion', { route: 'iv-infusion', ...PHENYTOIN, infusionDuration: 2 }],
  ['Extravascular', { route: 'extravascular', ...PHENYTOIN, ka: 1.2 }],
  ['Extravascular + t_lag', { route: 'extravascular', ...PHENYTOIN, ka: 1.2, tLag: 0.75 }],
];

function repeatedHistory(doseCount: number, tau: number): LinearDosingRegimen {
  return {
    kind: 'history',
    doses: Array.from({ length: doseCount }, (_, j) => ({ time: j * tau, scale: 1 })),
  };
}

describe('Steady-State Interval Michaelis–Menten periodic shooting — ADR-0006 proof (Seam 1)', () => {
  const withinInterval = [0, 0.5, 1, 2, 3, 6, 12, 18, 24];

  it.each(STEADY_STATE_MODELS)(
    '%s: periodic Newton shooting agrees with a 120-dose piecewise RK4 burn-in to < 1e-6',
    (_label, model) => {
      const burnInDoses = 120;
      const lastDose = (burnInDoses - 1) * TAU;
      const burnIn = solveMichaelisMentenRegimen(
        { ...model, regimen: repeatedHistory(burnInDoses, TAU) },
        withinInterval.map((t) => lastDose + t),
      );
      const periodic = solveMichaelisMentenRegimen(
        { ...model, regimen: { kind: 'steady-state', tau: TAU } },
        withinInterval,
      );
      periodic.forEach((c, i) => {
        expect(relErr(c, burnIn[i]!)).toBeLessThan(1e-6);
      });
    },
  );

  it.each(STEADY_STATE_MODELS)(
    '%s: the shooting solution is periodic to |C(tau) - C(0)| / C(0) < 1e-7',
    (_label, model) => {
      const solution = solveMichaelisMentenPeriodicState({
        ...model,
        regimen: { kind: 'steady-state', tau: TAU },
      });
      expect(solution?.status).toBe('periodic');
      if (solution?.status !== 'periodic') return;
      expect(solution.relativeResidual).toBeLessThan(1e-7);
    },
  );

  it.each(
    STEADY_STATE_MODELS.flatMap(([label, model]) => [
      [`${label} at V_max = F·D/τ`, { ...model, scale: model.vm * TAU }] as const,
      [`${label} at V_max < F·D/τ`, { ...model, scale: 1.25 * model.vm * TAU }] as const,
    ]),
  )('%s: rejected as saturated with NaN (never finite garbage, never hanging)', (_label, model) => {
    const saturated: MmRegimenModel = { ...model, regimen: { kind: 'steady-state', tau: TAU } };
    expect(solveMichaelisMentenPeriodicState(saturated)?.status).toBe('saturated');
    expect(solveMichaelisMentenRegimen(saturated, [0, 6, 12]).every(Number.isNaN)).toBe(true);
  });
});

describe('Michaelis–Menten regimen forward sensitivities (Seam 1)', () => {
  const cases: readonly (readonly [string, MmRegimenModel, readonly number[]])[] = [
    [
      'Dosing History Extravascular + t_lag',
      {
        route: 'extravascular',
        ...PHENYTOIN,
        ka: 1.2,
        tLag: 0.75,
        regimen: { kind: 'history', doses: [{ time: 0, scale: 2 }, { time: 24, scale: 1 }, { time: 48, scale: 1 }] },
      },
      [1, 3, 10, 24, 30, 50, 60],
    ],
    [
      'Dosing History IV Infusion with per-event T_inf',
      {
        route: 'iv-infusion',
        ...PHENYTOIN,
        infusionDuration: 2,
        regimen: { kind: 'history', doses: [{ time: 0, scale: 1 }, { time: 12, scale: 1.5, infusionDuration: 4 }] },
      },
      [1, 2, 6, 12, 14, 20],
    ],
    ['Steady-State IV Infusion', { ...STEADY_STATE_MODELS[1]![1], regimen: { kind: 'steady-state', tau: TAU } }, [0, 1, 2, 6, 18]],
    [
      'Steady-State Extravascular + t_lag',
      { ...STEADY_STATE_MODELS[3]![1], regimen: { kind: 'steady-state', tau: TAU } },
      [0, 0.5, 1, 2, 6, 18],
    ],
  ];

  it.each(cases)('%s: sensitivities match central finite differences', (_label, model, times) => {
    const keys = (['scale', 'vm', 'km', 'ka', 'tLag'] as const).filter((k) => model[k] !== undefined);
    const { sensitivities } = solveMichaelisMentenRegimenWithSensitivities(model, times);
    keys.forEach((key, j) => {
      const h = 1e-5 * model[key]!;
      const up = solveMichaelisMentenRegimen({ ...model, [key]: model[key]! + h }, times);
      const down = solveMichaelisMentenRegimen({ ...model, [key]: model[key]! - h }, times);
      times.forEach((_, i) => {
        const fd = (up[i]! - down[i]!) / (2 * h);
        expect(Math.abs(sensitivities[i]![j]! - fd)).toBeLessThan(1e-4 * Math.max(1, Math.abs(fd)));
      });
    });
  });
});

describe('Dosing History Michaelis–Menten linear limit (Seam 1)', () => {
  it('reduces to exact linear superposition when K_m ≫ C (v_m / K_m = k)', () => {
    const k = 0.1;
    const km = 1e6;
    const regimen: LinearDosingRegimen = {
      kind: 'history',
      doses: [{ time: 0, scale: 1 }, { time: 8, scale: 2 }, { time: 20, scale: 1 }],
    };
    const times = [2, 8, 10, 20, 26];
    const mm = solveMichaelisMentenRegimen({ route: 'iv-bolus', scale: 10, vm: k * km, km, regimen }, times);
    times.forEach((t, i) => {
      const linear = regimen.doses
        .filter((d) => d.time < t)
        .reduce((sum, d) => sum + 10 * d.scale * Math.exp(-k * (t - d.time)), 0);
      expect(relErr(mm[i]!, linear)).toBeLessThan(1e-4);
    });
  });
});

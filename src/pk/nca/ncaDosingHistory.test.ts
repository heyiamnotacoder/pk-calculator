import { describe, expect, it } from 'vitest';
import {
  computeNca,
  createBlankProfile,
  createObservation,
  type ConcentrationTimeProfile,
  type DosingEvent,
} from '../index';

function oneCompIvMultiDoseConc(
  dose: number,
  v: number,
  ke: number,
  tau: number,
  doseNumber: number,
  tRel: number,
): number {
  const accum = (1 - Math.exp(-doseNumber * ke * tau)) / (1 - Math.exp(-ke * tau));
  return (dose / v) * accum * Math.exp(-ke * tRel);
}

function buildSixDoseIvHistoryProfile(): ConcentrationTimeProfile {
  const dose = 500;
  const v = 25;
  const ke = 0.1;
  const tau = 12;
  const dosingEvents: DosingEvent[] = Array.from({ length: 6 }, (_, i) => ({
    id: `dose-${i + 1}`,
    time: i * tau,
    amount: dose,
    route: 'iv-bolus' as const,
  }));

  const relTimes = [0.5, 2, 4, 8, 12];
  const observations = [
    ...relTimes.map((tRel, i) =>
      createObservation({
        id: `d1-${i + 1}`,
        time: tRel,
        concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 1, tRel),
      }),
    ),
    createObservation({
      id: 'd3-trough0',
      time: 24,
      concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, tau),
    }),
    ...relTimes.map((tRel, i) =>
      createObservation({
        id: `d3-${i + 1}`,
        time: 24 + tRel,
        concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 3, tRel),
      }),
    ),
    createObservation({
      id: 'd6-trough0',
      time: 60,
      concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 5, tau),
    }),
    ...relTimes.map((tRel, i) =>
      createObservation({
        id: `d6-${i + 1}`,
        time: 60 + tRel,
        concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 6, tRel),
      }),
    ),
  ];

  return createBlankProfile({
    id: 'md-iv-6',
    subjectId: 'MD-IV-06',
    dosingMode: 'dosing-history',
    dosingEvents,
    observations,
  });
}

describe('V2.6 Dosing History NCA (Seam 1)', () => {
  it('interpolates C(tau) cleanly when washout Observations exist past tau on the final Dosing History interval', () => {
    const dose = 500;
    const v = 25;
    const ke = 0.1;
    const tau = 12;
    const profile = createBlankProfile({
      id: 'md-washout',
      subjectId: 'MD-WO-01',
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: dose, route: 'iv-bolus' },
        { id: 'dose-2', time: 12, amount: dose, route: 'iv-bolus' },
      ],
      observations: [
        createObservation({ id: 'o1', time: 12, concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 1, 12) }),
        createObservation({ id: 'o2', time: 13, concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 1) }),
        createObservation({ id: 'o3', time: 16, concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 4) }),
        createObservation({ id: 'o4', time: 20, concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 8) }),
        createObservation({ id: 'o5', time: 28, concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 16) }),
      ],
    });

    const nca = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
    });

    expect(nca.multiDose?.activeIntervalIndex).toBe(1);
    expect(nca.multiDose?.tauBoundaryMethod).toBe('interpolated');
    expect(nca.multiDose?.cTauDisplay).toBeCloseTo(oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 12), 6);
    const expectedAucD2 = ((dose / v) * (1 - Math.exp(-2 * ke * tau))) / ke;
    expect(nca.metrics.aucTau.display).toBeCloseTo(expectedAucD2, 5);
  });

  it('extrapolates a non-final Dosing History interval via lambda_z when t_last < t_next_dose instead of interpolating across the next dose', () => {
    const dose = 500;
    const v = 25;
    const ke = 0.1;
    const tau = 12;
    const profile = createBlankProfile({
      id: 'md-nonfinal-extrap',
      subjectId: 'MD-NF-01',
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: dose, route: 'iv-bolus' },
        { id: 'dose-2', time: 12, amount: dose, route: 'iv-bolus' },
      ],
      observations: [
        ...[0.5, 2, 4, 6, 8].map((t, i) =>
          createObservation({
            id: `d1-${i + 1}`,
            time: t,
            concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 1, t),
          }),
        ),
        createObservation({
          id: 'd2-1',
          time: 13,
          concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 1),
        }),
      ],
    });

    const nca = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
      intervalIndex: 0,
    });

    expect(nca.multiDose?.tauBoundaryMethod).toBe('extrapolated');
    expect(nca.multiDose?.cTauDisplay).toBeCloseTo(oneCompIvMultiDoseConc(dose, v, ke, tau, 1, 12), 6);
    const expectedAucD1 = ((dose / v) * (1 - Math.exp(-ke * tau))) / ke;
    expect(nca.metrics.aucTau.display).toBeCloseTo(expectedAucD1, 5);
  });

  it('defaults to the last well-sampled interval (>= 3 active Observations) and auto-confirms steady state at >= 5 t1/2', () => {
    const nca = computeNca(buildSixDoseIvHistoryProfile(), {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
    });

    const expectedAucD6 = (20 * (1 - Math.exp(-6 * 1.2))) / 0.1;
    expect(nca.analysisMode).toBe('dosing-history');
    expect(nca.multiDose?.sampledIntervals.map((iv) => iv.doseNumber)).toEqual([1, 3, 6]);
    expect(nca.multiDose?.defaultIntervalIndex).toBe(5);
    expect(nca.multiDose?.activeInterval.label).toBe('D6');
    expect(nca.multiDose?.steadyStateStatus).toBe('elapsed-5-half-lives');
    expect(nca.multiDose?.steadyStateConfirmed).toBe(true);
    expect(nca.metrics.tMax.display).toBeCloseTo(0.5, 6);
    expect(nca.metrics.clSs.display).toBeCloseTo(500 / expectedAucD6, 5);
    expect(nca.warnings.some((w) => w.code === 'STEADY_STATE_UNCONFIRMED_CLSS')).toBe(false);
  });

  it('computes exact observed Accumulation Ratios (Rac_AUC and Rac_Cmax) comparing a later interval against Dose 1', () => {
    const nca = computeNca(buildSixDoseIvHistoryProfile(), {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
    });

    const expectedRac = (1 - Math.exp(-6 * 1.2)) / (1 - Math.exp(-1.2));
    expect(nca.multiDose?.accumulation).not.toBeNull();
    expect(nca.metrics.racAuc.display).toBeCloseTo(expectedRac, 5);
    expect(nca.metrics.racCMax.display).toBeCloseTo(expectedRac, 5);
    expect(nca.multiDose?.accumulation?.doseMismatch).toBe(false);
  });

  it('withholds CLss on Dose 1 even if confirmSteadyState is true, preventing D/AUC0->tau on Dose 1 from being mislabeled as CLss', () => {
    const dose1Nca = computeNca(buildSixDoseIvHistoryProfile(), {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
      intervalIndex: 0,
      confirmSteadyState: true,
    });

    expect(dose1Nca.multiDose?.activeInterval.label).toBe('D1');
    expect(dose1Nca.multiDose?.steadyStateStatus).toBe('unconfirmed');
    expect(dose1Nca.multiDose?.steadyStateConfirmed).toBe(false);
    expect(dose1Nca.metrics.clSs.display).toBeNull();
    expect(dose1Nca.metrics.cl.display).toBeNull();
    expect(dose1Nca.multiDose?.accumulation).toBeNull();
    expect(dose1Nca.warnings.some((w) => w.code === 'STEADY_STATE_UNCONFIRMED_CLSS')).toBe(true);
  });

  it('withholds CLss with a regulatory warning on a later interval before 5 t1/2 when steady state is unconfirmed', () => {
    const dose3Unconfirmed = computeNca(buildSixDoseIvHistoryProfile(), {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
      intervalIndex: 2,
    });

    expect(dose3Unconfirmed.multiDose?.steadyStateStatus).toBe('unconfirmed');
    expect(dose3Unconfirmed.metrics.clSs.display).toBeNull();
    expect(
      dose3Unconfirmed.warnings.some((w) => w.code === 'STEADY_STATE_UNCONFIRMED_CLSS'),
    ).toBe(true);
    expect(dose3Unconfirmed.metrics.racAuc.display).toBeCloseTo(
      (1 - Math.exp(-3 * 1.2)) / (1 - Math.exp(-1.2)),
      5,
    );
  });

  it('unlocks CLss on a later interval (< 5 t1/2) when confirmSteadyState is explicitly enabled', () => {
    const dose3Confirmed = computeNca(buildSixDoseIvHistoryProfile(), {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
      intervalIndex: 2,
      confirmSteadyState: true,
    });

    expect(dose3Confirmed.multiDose?.steadyStateStatus).toBe('user-confirmed');
    expect(dose3Confirmed.multiDose?.steadyStateConfirmed).toBe(true);
    expect(dose3Confirmed.metrics.clSs.display).toBeCloseTo(
      500 / dose3Confirmed.metrics.aucTau.display!,
      6,
    );
    expect(dose3Confirmed.warnings.some((w) => w.code === 'STEADY_STATE_UNCONFIRMED_CLSS')).toBe(
      false,
    );
  });

  it('anchors a BLQ pre-dose trough at t = t_dose as zero under regulatory BLQ Policy for extravascular later intervals', () => {
    const profile = createBlankProfile({
      id: 'md-blq-trough',
      subjectId: 'MD-BLQ-01',
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: 500, route: 'extravascular' },
        { id: 'dose-2', time: 12, amount: 500, route: 'extravascular' },
      ],
      observations: [
        createObservation({ id: 'o1', time: 12, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
        createObservation({ id: 'o2', time: 14, concentration: 12 }),
        createObservation({ id: 'o3', time: 18, concentration: 6 }),
        createObservation({ id: 'o4', time: 24, concentration: 2 }),
      ],
    });

    const nca = computeNca(profile, { inferredRoute: 'extravascular', intervalIndex: 1 });
    expect(nca.segments[0]?.tStartDisplay).toBeCloseTo(12, 8);
    expect(nca.segments[0]?.cStartDisplay).toBeCloseTo(0, 8);
    expect(nca.warnings.some((w) => w.code === 'MISSING_INTERVAL_START_TROUGH')).toBe(false);
  });

  it('emits MISSING_INTERVAL_START_TROUGH instead of silently truncating when an unconfirmed non-bolus later interval lacks a pre-dose trough and prior data', () => {
    const profile = createBlankProfile({
      id: 'md-missing-trough',
      subjectId: 'MD-MT-01',
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: 500, route: 'extravascular' },
        { id: 'dose-2', time: 12, amount: 500, route: 'extravascular' },
      ],
      observations: [
        createObservation({ id: 'o1', time: 14, concentration: 12 }),
        createObservation({ id: 'o2', time: 18, concentration: 6 }),
        createObservation({ id: 'o3', time: 24, concentration: 2 }),
      ],
    });

    const nca = computeNca(profile, { inferredRoute: 'extravascular', intervalIndex: 1 });
    expect(nca.warnings.some((w) => w.code === 'MISSING_INTERVAL_START_TROUGH')).toBe(true);
  });

  it('handles sparse Dosing History profiles (1 Observation per interval) gracefully without throwing', () => {
    const profile = createBlankProfile({
      id: 'md-sparse',
      subjectId: 'MD-SPARSE',
      dosingMode: 'dosing-history',
      dosingEvents: [
        { id: 'dose-1', time: 0, amount: 1000 },
        { id: 'dose-2', time: 12, amount: 500 },
        { id: 'dose-3', time: 24, amount: 500 },
        { id: 'dose-4', time: 36, amount: 500 },
      ],
      observations: [
        createObservation({ id: 'o1', time: 2, concentration: 18.4 }),
        createObservation({ id: 'o2', time: 14, concentration: 16.8 }),
        createObservation({ id: 'o3', time: 26, concentration: 17.5 }),
        createObservation({ id: 'o4', time: 38, concentration: 18.1 }),
      ],
    });

    const nca = computeNca(profile);
    expect(nca.analysisMode).toBe('dosing-history');
    expect(nca.multiDose?.activeIntervalIndex).toBe(3);
    expect(nca.metrics.cMax.display).toBeCloseTo(18.1, 6);
    expect(nca.metrics.tMax.display).toBeCloseTo(2, 6);
    expect(nca.metrics.aucTau.display).toBeNull();
    expect(nca.warnings.some((w) => w.code === 'TAU_EXTRAPOLATION_LAMBDA_Z_UNAVAILABLE')).toBe(true);
  });

  it('emits complete KaTeX Derivation Trace steps for confirmed multi-dose steady state and guarded Dose 1', () => {
    const profile = buildSixDoseIvHistoryProfile();
    const d6Nca = computeNca(profile, { inferredRoute: 'iv-bolus' });
    const d1Nca = computeNca(profile, { inferredRoute: 'iv-bolus', intervalIndex: 0 });

    const d6StepIds = d6Nca.derivationTrace.sections.flatMap((s) => s.steps.map((st) => st.id));
    expect(d6StepIds).toContain('nca-interval-extrema');
    expect(d6StepIds).toContain('nca-trapezoidal-tau');
    expect(d6StepIds).toContain('nca-cavg');
    expect(d6StepIds).toContain('nca-ptf');
    expect(d6StepIds).toContain('nca-swing');
    expect(d6StepIds).toContain('nca-clss');
    expect(d6StepIds).toContain('nca-accumulation-ratio');

    const d1ClStep = d1Nca.derivationTrace.sections
      .flatMap((s) => s.steps)
      .find((st) => st.id === 'nca-clss');
    expect(d1ClStep?.resultValue).toBeNull();
    expect(d1ClStep?.notes.join(' ')).toMatch(/steady state/i);
  });
});

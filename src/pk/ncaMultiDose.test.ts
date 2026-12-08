import { describe, expect, it } from 'vitest';
import {
  computeNca,
  createBlankProfile,
  createObservation,
  type ConcentrationTimeProfile,
  type DosingEvent,
} from './index';

function oneCompIvSteadyStateConc(dose: number, v: number, ke: number, tau: number, tRel: number): number {
  const c0ss = (dose / v) / (1 - Math.exp(-ke * tau));
  return c0ss * Math.exp(-ke * tRel);
}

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

function oneCompOralSteadyStateConc(
  dose: number,
  vOverF: number,
  ka: number,
  ke: number,
  tau: number,
  tRel: number,
): number {
  const coeff = (dose * ka) / (vOverF * (ka - ke));
  return (
    coeff *
    (Math.exp(-ke * tRel) / (1 - Math.exp(-ke * tau)) -
      Math.exp(-ka * tRel) / (1 - Math.exp(-ka * tau)))
  );
}

function buildSteadyStateIvProfile(times: readonly number[], tau = 12): ConcentrationTimeProfile {
  const dose = 500;
  const v = 25;
  const ke = 0.1;
  return createBlankProfile({
    id: 'ss-iv-1',
    subjectId: 'SS-IV-01',
    dosingMode: 'steady-state-interval',
    steadyStateInterval: tau,
    dosingEvents: [{ id: 'dose-1', time: 0, amount: dose, route: 'iv-bolus' }],
    observations: times.map((time, idx) =>
      createObservation({
        id: `obs-${idx + 1}`,
        time,
        // At t = 0 in steady-state interval, the observation is pre-dose trough C(0^-) = C(tau)
        concentration:
          time === 0
            ? oneCompIvSteadyStateConc(dose, v, ke, tau, tau)
            : oneCompIvSteadyStateConc(dose, v, ke, tau, time),
      }),
    ),
  });
}

function buildSteadyStateOralProfile(
  times: readonly number[],
  options?: { readonly bioavailability?: number; readonly tau?: number },
): ConcentrationTimeProfile {
  const dose = 500;
  const vOverF = 50;
  const ka = 1.2;
  const ke = 0.1;
  const tau = options?.tau ?? 12;
  return createBlankProfile({
    id: 'ss-oral-1',
    subjectId: 'SS-PO-01',
    dosingMode: 'steady-state-interval',
    steadyStateInterval: tau,
    dosingEvents: [
      {
        id: 'dose-1',
        time: 0,
        amount: dose,
        route: 'extravascular',
        ...(options?.bioavailability !== undefined
          ? { bioavailability: options.bioavailability }
          : {}),
      },
    ],
    observations: times.map((time, idx) =>
      createObservation({
        id: `obs-${idx + 1}`,
        time,
        concentration: oneCompOralSteadyStateConc(dose, vOverF, ka, ke, tau, time),
      }),
    ),
  });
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
    // Dose 1 [0, 12]
    ...relTimes.map((tRel, i) =>
      createObservation({
        id: `d1-${i + 1}`,
        time: tRel,
        concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 1, tRel),
      }),
    ),
    // Dose 3 [24, 36] including pre-dose trough at t = 24 (end of D2)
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
    // Dose 6 [60, 72] (elapsed 60 h >= 5 * 6.9315 h = 34.66 h) including pre-dose trough at t = 60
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

describe('V2.6 Multi-Dose & Steady-State Interval NCA (Seam 1)', () => {
  it('computes exact WinNonlin Steady-State Interval IV Bolus NCA metrics under Linear-Up / Log-Down with exact pre-dose trough at t = 0 and t = tau', () => {
    const profile = buildSteadyStateIvProfile([0, 0.5, 2, 4, 8, 12], 12);
    const nca = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
    });

    const expectedCMax = oneCompIvSteadyStateConc(500, 25, 0.1, 12, 0.5);
    const expectedCMin = oneCompIvSteadyStateConc(500, 25, 0.1, 12, 12);
    const expectedAucTau = 200; // D / CL = 500 / 2.5
    const expectedCAvg = expectedAucTau / 12;
    const expectedPtf = ((expectedCMax - expectedCMin) / expectedCAvg) * 100;
    const expectedSwing = ((expectedCMax - expectedCMin) / expectedCMin) * 100;

    expect(nca.analysisMode).toBe('steady-state-interval');
    expect(nca.multiDose).not.toBeNull();
    expect(nca.multiDose?.steadyStateStatus).toBe('declared-mode');
    expect(nca.multiDose?.steadyStateConfirmed).toBe(true);
    expect(nca.multiDose?.tauBoundaryMethod).toBe('observed');
    expect(nca.metrics.aucTau.display).toBeCloseTo(expectedAucTau, 6);
    expect(nca.metrics.cMax.display).toBeCloseTo(expectedCMax, 6);
    expect(nca.metrics.tMax.display).toBeCloseTo(0.5, 6);
    expect(nca.metrics.cMin.display).toBeCloseTo(expectedCMin, 6);
    expect(nca.metrics.cTrough.display).toBeCloseTo(expectedCMin, 6);
    expect(nca.metrics.cAvg.display).toBeCloseTo(expectedCAvg, 6);
    expect(nca.metrics.ptf.display).toBeCloseTo(expectedPtf, 6);
    expect(nca.metrics.swing.display).toBeCloseTo(expectedSwing, 6);
    expect(nca.metrics.clSs.display).toBeCloseTo(2.5, 6);
    expect(nca.metrics.cl.display).toBeCloseTo(2.5, 6);
    expect(nca.metrics.vzSs.display).toBeCloseTo(25, 6);
    expect(nca.metrics.lambdaZ.display).toBeCloseTo(0.1, 6);
    expect(nca.metrics.halfLife.display).toBeCloseTo(Math.LN2 / 0.1, 6);
    // Single-dose AUC0->inf is withheld on steady-state intervals
    expect(nca.metrics.aucInf.display).toBeNull();
    expect(nca.metrics.mrt.display).toBeNull();
    expect(nca.metrics.vss.display).toBeNull();
  });

  it('computes Steady-State Interval NCA under pure Linear Trapezoidal rule with expected positive bias on convex decay', () => {
    const profile = buildSteadyStateIvProfile([0, 0.5, 2, 4, 8, 12], 12);
    const luld = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
    });
    const linear = computeNca(profile, {
      trapezoidalRule: 'linear',
      inferredRoute: 'iv-bolus',
    });

    expect(linear.metrics.aucTau.display).toBeGreaterThan(luld.metrics.aucTau.display!);
    expect(linear.segments.every((s) => s.method === 'linear')).toBe(true);
    expect(linear.metrics.cAvg.display).toBeCloseTo(linear.metrics.aucTau.display! / 12, 8);
    expect(linear.metrics.clSs.display).toBeCloseTo(500 / linear.metrics.aucTau.display!, 8);
  });

  it('computes Extravascular Steady-State Interval NCA with Apparent CLss/F when F is unknown and true CLss when F is provided', () => {
    const times = [0, 0.5, 1, 2, 4, 6, 8, 10, 12];
    const apparentProfile = buildSteadyStateOralProfile(times);
    const knownFProfile = buildSteadyStateOralProfile(times, { bioavailability: 0.8 });

    const apparentNca = computeNca(apparentProfile, { inferredRoute: 'extravascular' });
    const knownFNca = computeNca(knownFProfile, { inferredRoute: 'extravascular' });

    // True CL/F = ke * (V/F) = 0.1 * 50 = 5 L/h -> analytical AUC0->tau = 100 mg/L*h
    // Discrete trapezoidal sum on [0, 0.5, 1, 2, 4, 6, 8, 10, 12] agrees within 1% of exact integral
    const expectedDiscreteAuc = times.slice(0, -1).reduce((sum, t1, idx) => {
      const t2 = times[idx + 1]!;
      const c1 = oneCompOralSteadyStateConc(500, 50, 1.2, 0.1, 12, t1);
      const c2 = oneCompOralSteadyStateConc(500, 50, 1.2, 0.1, 12, t2);
      const dt = t2 - t1;
      return sum + (c2 < c1 ? ((c1 - c2) / Math.log(c1 / c2)) * dt : ((c1 + c2) / 2) * dt);
    }, 0);
    expect(apparentNca.apparentParameters).toBe(true);
    expect(apparentNca.metrics.aucTau.display).toBeCloseTo(expectedDiscreteAuc, 8);
    expect(Math.abs(apparentNca.metrics.aucTau.display! - 100) / 100).toBeLessThan(0.01);
    expect(apparentNca.metrics.clSs.display).toBeCloseTo(500 / apparentNca.metrics.aucTau.display!, 6);
    expect(apparentNca.metrics.cMin.display).toBeCloseTo(
      oneCompOralSteadyStateConc(500, 50, 1.2, 0.1, 12, 0),
      6,
    );
    expect(apparentNca.metrics.cTrough.display).toBeCloseTo(
      oneCompOralSteadyStateConc(500, 50, 1.2, 0.1, 12, 12),
      6,
    );

    expect(knownFNca.apparentParameters).toBe(false);
    expect(knownFNca.metrics.clSs.display).toBeCloseTo(apparentNca.metrics.clSs.display! * 0.8, 6);
  });

  it('anchors missing t = 0 on Extravascular Steady-State Interval using periodicity C(0) = C(tau)', () => {
    const withZero = buildSteadyStateOralProfile([0, 0.5, 1, 2, 4, 6, 8, 10, 12]);
    const withoutZero = buildSteadyStateOralProfile([0.5, 1, 2, 4, 6, 8, 10, 12]);

    const ncaWithZero = computeNca(withZero, { inferredRoute: 'extravascular' });
    const ncaWithoutZero = computeNca(withoutZero, { inferredRoute: 'extravascular' });

    expect(ncaWithoutZero.segments[0]?.tStartDisplay).toBeCloseTo(0, 8);
    expect(ncaWithoutZero.segments[0]?.cStartDisplay).toBeCloseTo(
      oneCompOralSteadyStateConc(500, 50, 1.2, 0.1, 12, 12),
      6,
    );
    expect(ncaWithoutZero.metrics.aucTau.display).toBeCloseTo(ncaWithZero.metrics.aucTau.display!, 6);
  });

  it('extrapolates cleanly to exact tau via lambda_z when t_last < tau inside a Steady-State Interval', () => {
    const profile = buildSteadyStateIvProfile([0, 0.5, 2, 4, 6, 8], 12);
    const nca = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
    });

    const expectedCTau = oneCompIvSteadyStateConc(500, 25, 0.1, 12, 12);
    expect(nca.multiDose?.tauBoundaryMethod).toBe('extrapolated');
    expect(nca.multiDose?.cTauDisplay).toBeCloseTo(expectedCTau, 6);
    expect(nca.metrics.aucTau.display).toBeCloseTo(200, 6);
    expect(nca.metrics.clSs.display).toBeCloseTo(2.5, 6);
    expect(nca.segments[nca.segments.length - 1]?.tEndDisplay).toBeCloseTo(12, 8);
    expect(nca.warnings.some((w) => w.code === 'TAU_EXTRAPOLATION_LAMBDA_Z_UNAVAILABLE')).toBe(false);
  });

  it('flags missing lambda_z and withholds AUC0->tau, Cavg, %PTF, and CLss when t_last < tau and fewer than 3 post-Tmax points exist', () => {
    const profile = buildSteadyStateIvProfile([0, 0.5, 4, 8], 12);
    const nca = computeNca(profile, { inferredRoute: 'iv-bolus' });

    expect(nca.multiDose?.tauBoundaryMethod).toBe('unavailable');
    expect(nca.metrics.aucTau.display).toBeNull();
    expect(nca.metrics.cAvg.display).toBeNull();
    expect(nca.metrics.ptf.display).toBeNull();
    expect(nca.metrics.clSs.display).toBeNull();
    expect(nca.metrics.cMax.display).not.toBeNull();
    expect(nca.metrics.cTrough.display).toBeCloseTo(
      oneCompIvSteadyStateConc(500, 25, 0.1, 12, 12),
      6,
    );
    expect(nca.warnings.some((w) => w.code === 'TAU_EXTRAPOLATION_LAMBDA_Z_UNAVAILABLE')).toBe(true);
  });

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
      // Final interval is [12, 24], no point at t=24, washout points at t=28 and t=36
      observations: [
        createObservation({
          id: 'o1',
          time: 12,
          concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 1, 12),
        }),
        createObservation({
          id: 'o2',
          time: 13,
          concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 1),
        }),
        createObservation({
          id: 'o3',
          time: 16,
          concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 4),
        }),
        createObservation({
          id: 'o4',
          time: 20,
          concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 8),
        }),
        createObservation({
          id: 'o5',
          time: 28,
          concentration: oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 16),
        }),
      ],
    });

    const nca = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
    });

    expect(nca.multiDose?.activeIntervalIndex).toBe(1);
    expect(nca.multiDose?.tauBoundaryMethod).toBe('interpolated');
    expect(nca.multiDose?.cTauDisplay).toBeCloseTo(
      oneCompIvMultiDoseConc(dose, v, ke, tau, 2, 12),
      6,
    );
    expect(nca.segments[nca.segments.length - 1]?.tEndDisplay).toBeCloseTo(24, 8);
    // Exact integral of D2 over [12, 24] = (D/V) * (1 + e^-1.2) * (1 - e^-1.2) / 0.1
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
        // Dose 1 ends at t = 8 (< 12), followed by high post-D2 peak at t = 13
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

    const expectedCTau = oneCompIvMultiDoseConc(dose, v, ke, tau, 1, 12);
    expect(nca.multiDose?.tauBoundaryMethod).toBe('extrapolated');
    expect(nca.multiDose?.cTauDisplay).toBeCloseTo(expectedCTau, 6);
    const expectedAucD1 = ((dose / v) * (1 - Math.exp(-ke * tau))) / ke;
    expect(nca.metrics.aucTau.display).toBeCloseTo(expectedAucD1, 5);
  });

  it('defaults Dosing History NCA to the last well-sampled interval (>= 3 active Observations), confirms steady state at >= 5 t1/2, and computes exact Accumulation Ratios vs Dose 1', () => {
    const profile = buildSixDoseIvHistoryProfile();
    const nca = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
    });

    const expectedRac = (1 - Math.exp(-6 * 1.2)) / (1 - Math.exp(-1.2));
    const expectedAucD6 = (20 * (1 - Math.exp(-6 * 1.2))) / 0.1;

    expect(nca.analysisMode).toBe('dosing-history');
    expect(nca.multiDose?.sampledIntervals.map((iv) => iv.doseNumber)).toEqual([1, 3, 6]);
    expect(nca.multiDose?.defaultIntervalIndex).toBe(5);
    expect(nca.multiDose?.activeIntervalIndex).toBe(5);
    expect(nca.multiDose?.activeInterval.label).toBe('D6');
    expect(nca.multiDose?.steadyStateStatus).toBe('elapsed-5-half-lives');
    expect(nca.multiDose?.steadyStateConfirmed).toBe(true);
    // Tmax is relative to D6 dose time (60.5 - 60 = 0.5 h)
    expect(nca.metrics.tMax.display).toBeCloseTo(0.5, 6);
    expect(nca.metrics.aucTau.display).toBeCloseTo(expectedAucD6, 5);
    expect(nca.metrics.clSs.display).toBeCloseTo(500 / expectedAucD6, 5);
    expect(nca.warnings.some((w) => w.code === 'STEADY_STATE_UNCONFIRMED_CLSS')).toBe(false);

    expect(nca.multiDose?.accumulation).not.toBeNull();
    expect(nca.metrics.racAuc.display).toBeCloseTo(expectedRac, 5);
    expect(nca.metrics.racCMax.display).toBeCloseTo(expectedRac, 5);
    expect(nca.multiDose?.accumulation?.doseMismatch).toBe(false);
  });

  it('withholds CLss with an explicit regulatory warning on Dose 1 and non-steady-state intervals (< 5 t1/2), and unlocks CLss when user confirms steady state', () => {
    const profile = buildSixDoseIvHistoryProfile();

    // Dose 1 (intervalIndex = 0)
    const dose1Nca = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
      intervalIndex: 0,
    });
    expect(dose1Nca.multiDose?.activeInterval.label).toBe('D1');
    expect(dose1Nca.multiDose?.steadyStateStatus).toBe('unconfirmed');
    expect(dose1Nca.multiDose?.steadyStateConfirmed).toBe(false);
    expect(dose1Nca.metrics.clSs.display).toBeNull();
    expect(dose1Nca.metrics.cl.display).toBeNull();
    expect(dose1Nca.metrics.vzSs.display).toBeNull();
    expect(dose1Nca.multiDose?.accumulation).toBeNull();
    expect(dose1Nca.warnings.some((w) => w.code === 'STEADY_STATE_UNCONFIRMED_CLSS')).toBe(true);

    // Dose 3 (intervalIndex = 2, elapsed = 24 h < 5 * 6.93 h = 34.66 h)
    const dose3Unconfirmed = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
      intervalIndex: 2,
    });
    expect(dose3Unconfirmed.multiDose?.steadyStateStatus).toBe('unconfirmed');
    expect(dose3Unconfirmed.metrics.clSs.display).toBeNull();
    expect(
      dose3Unconfirmed.warnings.some((w) => w.code === 'STEADY_STATE_UNCONFIRMED_CLSS'),
    ).toBe(true);
    // Accumulation ratio still computed against Dose 1
    expect(dose3Unconfirmed.metrics.racAuc.display).toBeCloseTo(
      (1 - Math.exp(-3 * 1.2)) / (1 - Math.exp(-1.2)),
      5,
    );

    // Dose 3 with user steady-state confirmation toggle enabled
    const dose3Confirmed = computeNca(profile, {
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

  it('preserves unit conversion invariance across min and ng/mL on Steady-State Interval NCA', () => {
    const hoursProfile = buildSteadyStateIvProfile([0, 0.5, 2, 4, 8, 12], 12);
    const minNgProfile = createBlankProfile({
      ...hoursProfile,
      units: { time: 'min', concentration: 'ng/mL', dose: 'mg' },
      steadyStateInterval: 720,
      observations: hoursProfile.observations.map((obs) =>
        createObservation({
          id: obs.id,
          time: obs.time * 60,
          concentration: obs.concentration! * 1000,
        }),
      ),
    });

    const ncaH = computeNca(hoursProfile, { inferredRoute: 'iv-bolus' });
    const ncaMin = computeNca(minNgProfile, { inferredRoute: 'iv-bolus' });

    expect(ncaMin.metrics.aucTau.base).toBeCloseTo(ncaH.metrics.aucTau.base!, 6);
    expect(ncaMin.metrics.cAvg.base).toBeCloseTo(ncaH.metrics.cAvg.base!, 6);
    expect(ncaMin.metrics.ptf.display).toBeCloseTo(ncaH.metrics.ptf.display!, 6);
    expect(ncaMin.metrics.swing.display).toBeCloseTo(ncaH.metrics.swing.display!, 6);
    expect(ncaMin.metrics.clSs.base).toBeCloseTo(ncaH.metrics.clSs.base!, 6);
    expect(ncaMin.metrics.tMax.display).toBeCloseTo(30, 6);
  });

  it('emits complete KaTeX Derivation Trace steps documenting multi-dose interval boundaries, fluctuation, CLss guarding, and Accumulation Ratios', () => {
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

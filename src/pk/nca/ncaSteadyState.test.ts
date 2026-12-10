import { describe, expect, it } from 'vitest';
import {
  computeNca,
  createBlankProfile,
  createObservation,
  type ConcentrationTimeProfile,
} from '../index';

function oneCompIvSteadyStateConc(
  dose: number,
  v: number,
  ke: number,
  tau: number,
  tRel: number,
): number {
  const c0ss = dose / v / (1 - Math.exp(-ke * tau));
  return c0ss * Math.exp(-ke * tRel);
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

describe('V2.6 Steady-State Interval NCA (Seam 1)', () => {
  it('computes exact WinNonlin Steady-State IV Bolus metrics under Linear-Up / Log-Down with exact pre-dose trough at t = 0 and t = tau', () => {
    const profile = buildSteadyStateIvProfile([0, 0.5, 2, 4, 8, 12], 12);
    const nca = computeNca(profile, {
      trapezoidalRule: 'linear-up-log-down',
      inferredRoute: 'iv-bolus',
    });

    const expectedCMax = oneCompIvSteadyStateConc(500, 25, 0.1, 12, 0.5);
    const expectedCMin = oneCompIvSteadyStateConc(500, 25, 0.1, 12, 12);
    const expectedAucTau = 200;
    const expectedCAvg = expectedAucTau / 12;
    const expectedPtf = ((expectedCMax - expectedCMin) / expectedCAvg) * 100;
    const expectedSwing = ((expectedCMax - expectedCMin) / expectedCMin) * 100;

    expect(nca.analysisMode).toBe('steady-state-interval');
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
    expect(nca.metrics.vzSs.display).toBeCloseTo(25, 6);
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

  it('computes Apparent CLss/F on Extravascular Steady-State Interval when bioavailability F is unknown', () => {
    const times = [0, 0.5, 1, 2, 4, 6, 8, 10, 12];
    const apparentNca = computeNca(buildSteadyStateOralProfile(times), {
      inferredRoute: 'extravascular',
    });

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
    expect(apparentNca.metrics.cTrough.display).toBeCloseTo(
      oneCompOralSteadyStateConc(500, 50, 1.2, 0.1, 12, 12),
      6,
    );
  });

  it('scales Extravascular Steady-State CLss by bioavailability F when F is supplied', () => {
    const times = [0, 0.5, 1, 2, 4, 6, 8, 10, 12];
    const apparentNca = computeNca(buildSteadyStateOralProfile(times), {
      inferredRoute: 'extravascular',
    });
    const knownFNca = computeNca(buildSteadyStateOralProfile(times, { bioavailability: 0.8 }), {
      inferredRoute: 'extravascular',
    });

    expect(knownFNca.apparentParameters).toBe(false);
    expect(knownFNca.metrics.clSs.display).toBeCloseTo(apparentNca.metrics.clSs.display! * 0.8, 6);
  });

  it('anchors missing t = 0 on Extravascular Steady-State Interval using periodicity C(0) = C(tau)', () => {
    const ncaWithZero = computeNca(buildSteadyStateOralProfile([0, 0.5, 1, 2, 4, 6, 8, 10, 12]), {
      inferredRoute: 'extravascular',
    });
    const ncaWithoutZero = computeNca(buildSteadyStateOralProfile([0.5, 1, 2, 4, 6, 8, 10, 12]), {
      inferredRoute: 'extravascular',
    });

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
    expect(nca.metrics.cTrough.display).toBeCloseTo(
      oneCompIvSteadyStateConc(500, 25, 0.1, 12, 12),
      6,
    );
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
});

import { describe, expect, it } from 'vitest';
import {
  computeNca,
  createBlankProfile,
  createObservation,
  loadPresetProfile,
  resetTerminalPhaseOverrides,
  toggleObservationExclusion,
  toggleObservationTerminalPhase,
} from '../index';

function expectSigFigs(actual: number | null, expected: number, relativeTolerance = 5e-4): void {
  expect(actual).not.toBeNull();
  const relErr = Math.abs((actual as number) - expected) / Math.abs(expected);
  expect(relErr).toBeLessThan(relativeTolerance);
}

describe('Non-Compartmental Analysis (NCA) — Seam 1 (Pure PK Engine)', () => {
  it('reproduces analytical 1-compartment IV bolus NCA metrics to 4+ significant figures under default Linear-Up / Log-Down rule', () => {
    // Exact synthetic 1-comp IV bolus: D = 500 mg, Vd = 25 L, ke = 0.15 h^-1, C(t) = 20 * exp(-0.15 * t)
    const profile = loadPresetProfile('1comp-iv-bolus');
    const logDown = computeNca(profile);

    expect(logDown.trapezoidalRule).toBe('linear-up-log-down');
    expect(logDown.terminalPhase.mode).toBe('auto');
    expect(logDown.terminalPhase.status).toBe('valid');
    expect(logDown.terminalPhase.pointCount).toBe(9);
    expect(logDown.warnings).toHaveLength(0);

    // Independent analytical ground truth:
    // C0 = 20 mg/L, AUC0-24 = 129.69017, AUC0-inf = 133.33333, %AUC_extrap = 2.73237%
    // AUMC0-inf = 888.8889, MRT = 6.66667 h, lambdaZ = 0.15 h^-1, t1/2 = 4.62098 h
    // CL = 3.75 L/h, Vz = 25 L, Vss = 25 L
    expect(logDown.metrics.cMax.display).toBeCloseTo(19.264, 4);
    expect(logDown.metrics.tMax.display).toBeCloseTo(0.25, 6);
    expectSigFigs(logDown.c0BackExtrapolatedDisplay, 20.0);
    expectSigFigs(logDown.metrics.aucLast.display, 129.6902);
    expectSigFigs(logDown.metrics.aucInf.display, 133.3333);
    expectSigFigs(logDown.metrics.percentAucExtrap.display, 2.7324);
    expectSigFigs(logDown.metrics.aumcInf.display, 888.8889);
    expectSigFigs(logDown.metrics.mrt.display, 6.6667);
    expectSigFigs(logDown.metrics.lambdaZ.display, 0.15);
    expectSigFigs(logDown.metrics.halfLife.display, 4.621);
    expectSigFigs(logDown.metrics.cl.display, 3.75);
    expectSigFigs(logDown.metrics.vz.display, 25.0);
    expectSigFigs(logDown.metrics.vss.display, 25.0);

    expect(logDown.metrics.aucInf.unit).toBe('mg/L·h');
    expect(logDown.metrics.aumcInf.unit).toBe('mg/L·h²');
    expect(logDown.metrics.lambdaZ.unit).toBe('h⁻¹');
    expect(logDown.metrics.cl.unit).toBe('L/h');
    expect(logDown.metrics.vz.unit).toBe('L');
    expect(logDown.metrics.vss.unit).toBe('L');
  });

  it('reproduces hand-calculated pure Linear Trapezoidal AUC and CL to 4+ significant figures', () => {
    const profile = loadPresetProfile('1comp-iv-bolus');
    const logDown = computeNca(profile, { trapezoidalRule: 'linear-up-log-down' });
    const linear = computeNca(profile, { trapezoidalRule: 'linear' });

    // Independent hand-summed linear trapezoid truth: AUClast = 131.9914, AUCinf = 135.6345, CL = 3.6864
    expect(linear.trapezoidalRule).toBe('linear');
    expectSigFigs(linear.metrics.aucLast.display, 131.9914);
    expectSigFigs(linear.metrics.aucInf.display, 135.6345);
    expectSigFigs(linear.metrics.cl.display, 3.6864);
    expect((linear.metrics.aucLast.display as number) > (logDown.metrics.aucLast.display as number)).toBe(true);
  });

  it('identifies the true beta-phase on a 2-compartment IV bolus profile without distribution bias', () => {
    // Exact 2-comp IV bolus: C(t) = 40*e^(-1.5t) + 10*e^(-0.12t), D = 500 mg
    const profile = loadPresetProfile('2comp-iv-bolus');
    const result = computeNca(profile);

    expect(result.terminalPhase.status).toBe('valid');
    expect(result.terminalPhase.selectedIds).not.toContain('obs-2');
    expect(result.terminalPhase.selectedIds).not.toContain('obs-3');
    expectSigFigs(result.metrics.lambdaZ.display, 0.12, 5e-3);
    expectSigFigs(result.metrics.halfLife.display, Math.log(2) / 0.12, 5e-3);
    expectSigFigs(result.metrics.aucInf.display, 110.0, 5e-3);
    expectSigFigs(result.metrics.cl.display, 4.5455, 5e-3);
  });

  it('computes IV infusion NCA accurately when infusion duration is not declared', () => {
    const baseInfusion = loadPresetProfile('iv-infusion');
    const unadjusted = computeNca(baseInfusion);

    expect(unadjusted.metrics.cMax.display).toBeCloseTo(21.598, 3);
    expect(unadjusted.metrics.tMax.display).toBeCloseTo(2, 6);
    expectSigFigs(unadjusted.metrics.lambdaZ.display, 0.15);
    expectSigFigs(unadjusted.metrics.aucInf.display, 166.6667, 2e-3);
    expectSigFigs(unadjusted.metrics.cl.display, 6.0, 2e-3);
    expectSigFigs(unadjusted.metrics.vz.display, 40.0, 2e-3);
    expectSigFigs(unadjusted.metrics.mrt.display, 7.6667, 3e-3);
    expect(unadjusted.infusionMrtAdjusted).toBe(false);
  });

  it('applies T_inf/2 MRT and Vss adjustment when IV infusion duration is specified', () => {
    const baseInfusion = loadPresetProfile('iv-infusion');
    const withInfusionDuration = {
      ...baseInfusion,
      dosingEvents: [
        {
          ...baseInfusion.dosingEvents[0]!,
          route: 'iv-infusion' as const,
          infusionDuration: 2,
        },
      ],
    };

    const adjusted = computeNca(withInfusionDuration);
    expect(adjusted.infusionMrtAdjusted).toBe(true);
    expectSigFigs(adjusted.metrics.mrt.display, 6.6667, 3e-3);
    expectSigFigs(adjusted.metrics.vss.display, 40.0, 3e-3);
  });

  it('reduces AUClast by the exact pre-Tmax leading triangle when switching BLQ Policy from regulatory to omit-all', () => {
    const oralReg = loadPresetProfile('1comp-oral');
    const regResult = computeNca(oralReg);
    const omitResult = computeNca({ ...oralReg, blqPolicy: 'omit-all' as const });

    const aucDelta =
      (regResult.metrics.aucLast.display as number) - (omitResult.metrics.aucLast.display as number);
    expect(aucDelta).toBeCloseTo(0.5 * 3.0921 * 0.25, 5);
  });

  it('does not back-extrapolate IV-bolus C0 when a pre-Tmax BLQ precedes the first quantifiable observation', () => {
    const profileWithEarlyBlq = createBlankProfile({
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 200 }],
      observations: [
        createObservation({ id: 'o-0', time: 0.25, concentration: 0, blq: true, rawConcentration: 'BLQ' }),
        createObservation({ id: 'o-1', time: 0.5, concentration: 16 }),
        createObservation({ id: 'o-2', time: 1, concentration: 12 }),
        createObservation({ id: 'o-3', time: 2, concentration: 8 }),
        createObservation({ id: 'o-4', time: 4, concentration: 4 }),
      ],
    });

    const result = computeNca(profileWithEarlyBlq);
    expect(result.c0BackExtrapolatedBase).toBeNull();
    expect(result.zeroAnchorInserted).toBe(true);
    expect(result.segments[0]?.cStartBase).toBe(0);
    expect(result.segments[0]?.cEndBase).toBe(0);
  });

  it('maintains exact dimensional unit consistency across time, concentration, and weight-based dose units', () => {
    const base = loadPresetProfile('1comp-iv-bolus');
    const baseNca = computeNca(base);

    const converted = createBlankProfile({
      id: 'unit-check',
      subjectId: 'UNIT-01',
      units: { time: 'min', concentration: 'ng/mL', dose: 'mg/kg' },
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 / 70 }],
      bodyWeightKg: 70,
      observations: base.observations.map((obs) =>
        createObservation({
          id: obs.id,
          time: obs.time * 60,
          concentration: obs.concentration !== null ? obs.concentration * 1000 : null,
        }),
      ),
    });

    const convNca = computeNca(converted);

    expect(convNca.metrics.aucInf.base).toBeCloseTo(baseNca.metrics.aucInf.base as number, 8);
    expect(convNca.metrics.cl.base).toBeCloseTo(baseNca.metrics.cl.base as number, 8);
    expectSigFigs(convNca.metrics.aucInf.display, (baseNca.metrics.aucInf.display as number) * 60_000, 1e-6);
    expect(convNca.metrics.aucInf.unit).toBe('ng/mL·min');
    expectSigFigs(convNca.metrics.lambdaZ.display, (baseNca.metrics.lambdaZ.display as number) / 60, 1e-6);
    expect(convNca.metrics.lambdaZ.unit).toBe('min⁻¹');
    expectSigFigs(convNca.metrics.halfLife.display, (baseNca.metrics.halfLife.display as number) * 60, 1e-6);
    expect(convNca.metrics.halfLife.unit).toBe('min');
    expectSigFigs(convNca.metrics.cl.display, (baseNca.metrics.cl.display as number) / 60, 1e-6);
    expect(convNca.metrics.cl.unit).toBe('L/min');
    expectSigFigs(convNca.metrics.vz.display, baseNca.metrics.vz.display as number, 1e-6);
  });

  it('emits INSUFFICIENT_TERMINAL_POINTS warning when fewer than 3 post-Cmax positive Observations exist', () => {
    const shortProfile = createBlankProfile({
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 100 }],
      observations: [
        createObservation({ id: 'o-1', time: 1, concentration: 15 }),
        createObservation({ id: 'o-2', time: 2, concentration: 10 }),
        createObservation({ id: 'o-3', time: 6, concentration: 4 }),
      ],
    });

    const shortNca = computeNca(shortProfile);
    expect(shortNca.terminalPhase.status).toBe('insufficient-points');
    expect(shortNca.warnings.some((w) => w.code === 'INSUFFICIENT_TERMINAL_POINTS')).toBe(true);
    expect(shortNca.metrics.cMax.display).toBe(15);
    expect(shortNca.metrics.aucLast.display).not.toBeNull();
    expect(shortNca.metrics.lambdaZ.display).toBeNull();
    expect(shortNca.metrics.aucInf.display).toBeNull();
    expect(shortNca.metrics.cl.display).toBeNull();
  });

  it('emits HIGH_AUC_EXTRAPOLATION warning when %AUC_extrap exceeds 20%', () => {
    const truncated = createBlankProfile({
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'o-1', time: 0.5, concentration: 18.555 }),
        createObservation({ id: 'o-2', time: 1, concentration: 17.214 }),
        createObservation({ id: 'o-3', time: 2, concentration: 14.816 }),
        createObservation({ id: 'o-4', time: 4, concentration: 10.976 }),
        createObservation({ id: 'o-5', time: 6, concentration: 8.1314 }),
      ],
    });

    const truncNca = computeNca(truncated);
    expect(truncNca.terminalPhase.status).toBe('valid');
    expect(truncNca.metrics.percentAucExtrap.display).toBeGreaterThan(20);
    expect(truncNca.warnings.some((w) => w.code === 'HIGH_AUC_EXTRAPOLATION')).toBe(true);
  });

  it('emits NON_DECLINING_TERMINAL_SLOPE warning when post-Cmax concentrations do not decline', () => {
    const nonDeclining = createBlankProfile({
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 100 }],
      observations: [
        createObservation({ id: 'n-1', time: 1, concentration: 20 }),
        createObservation({ id: 'n-2', time: 2, concentration: 5 }),
        createObservation({ id: 'n-3', time: 4, concentration: 8 }),
        createObservation({ id: 'n-4', time: 8, concentration: 12 }),
      ],
    });

    const nonDecliningNca = computeNca(nonDeclining);
    expect(nonDecliningNca.terminalPhase.status).toBe('non-declining');
    expect(nonDecliningNca.warnings.some((w) => w.code === 'NON_DECLINING_TERMINAL_SLOPE')).toBe(
      true,
    );
    expect(nonDecliningNca.metrics.lambdaZ.display).toBeNull();
  });

  it('warns when manual Terminal Phase selection leaves fewer than 3 observations', () => {
    const validProfile = createBlankProfile({
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 100 }],
      observations: [
        createObservation({ id: 'v-1', time: 1, concentration: 20 }),
        createObservation({ id: 'v-2', time: 2, concentration: 14 }),
        createObservation({ id: 'v-3', time: 4, concentration: 8 }),
        createObservation({ id: 'v-4', time: 8, concentration: 3 }),
      ],
    });
    const baseNca = computeNca(validProfile);
    const manualTooFew = toggleObservationTerminalPhase(
      validProfile,
      'v-2',
      baseNca.terminalPhase,
    );

    const manualNca = computeNca(manualTooFew);
    expect(manualNca.terminalPhase.mode).toBe('manual');
    expect(manualNca.terminalPhase.status).toBe('insufficient-points');
    expect(manualNca.terminalPhase.pointCount).toBe(2);
    expect(manualNca.warnings.some((w) => w.code === 'INSUFFICIENT_TERMINAL_POINTS')).toBe(true);
    expect(manualNca.metrics.lambdaZ.display).toBeNull();
  });

  it('produces bit-identical deterministic NCA output across repeated runs', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const run1 = computeNca(profile);
    const run2 = computeNca(profile);
    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
  });

  it('excludes and re-includes manual outlier Observations cleanly', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const baseline = computeNca(profile);

    const withOutlierExcluded = toggleObservationExclusion(profile, 'obs-12');
    expect(withOutlierExcluded.observations.find((o) => o.id === 'obs-12')?.flags.excluded).toBe(
      true,
    );
    const ncaWithoutLast = computeNca(withOutlierExcluded);
    expect(ncaWithoutLast.metrics.tLast.display).toBe(16);
    expect(ncaWithoutLast.terminalPhase.selectedIds).not.toContain('obs-12');

    const restored = toggleObservationExclusion(withOutlierExcluded, 'obs-12');
    expect(JSON.stringify(computeNca(restored))).toBe(JSON.stringify(baseline));
  });

  it('supports manual Terminal Phase overrides and resets cleanly to automatic WinNonlin selection', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const baseline = computeNca(profile);

    const manualTerminal = toggleObservationTerminalPhase(
      profile,
      'obs-3',
      baseline.terminalPhase,
    );
    const manualNca = computeNca(manualTerminal);
    expect(manualNca.terminalPhase.mode).toBe('manual');
    expect(manualNca.terminalPhase.selectedIds).toContain('obs-3');
    expect(manualNca.metrics.lambdaZ.display as number).toBeGreaterThan(
      baseline.metrics.lambdaZ.display as number,
    );

    const resetProfile = resetTerminalPhaseOverrides(manualTerminal);
    expect(JSON.stringify(computeNca(resetProfile))).toBe(JSON.stringify(baseline));
  });

  it('matches published Boeckmann et al. (1994) Theophylline Subject 2 WinNonlin reference NCA and omits extravascular Vss', () => {
    // Classic published clinical dataset: Theoph Subject 2 (Wt = 72.4 kg, oral dose = 4.40 mg/kg = 318.56 mg)
    const theophSubj2 = createBlankProfile({
      id: 'theoph-subj-2',
      subjectId: 'THEOPH-2',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg/kg' },
      bodyWeightKg: 72.4,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 4.4, route: 'extravascular' }],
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

    const luld = computeNca(theophSubj2, { trapezoidalRule: 'linear-up-log-down' });
    expect(luld.apparentParameters).toBe(true);
    expect(luld.extravascularRoute).toBe(true);
    expect(luld.terminalPhase.pointCount).toBe(4);
    expect(luld.terminalPhase.selectedIds).toEqual(['t-7', 't-8', 't-9', 't-10']);
    expectSigFigs(luld.metrics.cMax.display, 8.33);
    expectSigFigs(luld.metrics.tMax.display, 1.92);
    expectSigFigs(luld.metrics.lambdaZ.display, 0.104086);
    expectSigFigs(luld.metrics.halfLife.display, 6.65934);
    expectSigFigs(luld.metrics.aucLast.display, 88.7313);
    expectSigFigs(luld.metrics.aucInf.display, 97.3779);
    expectSigFigs(luld.metrics.percentAucExtrap.display, 8.8795);
    expectSigFigs(luld.metrics.aumcInf.display, 1009.464);
    expectSigFigs(luld.metrics.mrt.display, 10.3665);
    expectSigFigs(luld.metrics.cl.display, 3.27138);
    expectSigFigs(luld.metrics.vz.display, 31.4294);
    // WinNonlin regulatory NCA omits Vss for extravascular profiles because MAT is unknown
    expect(luld.metrics.vss.display).toBeNull();

    const linear = computeNca(theophSubj2, { trapezoidalRule: 'linear' });
    expectSigFigs(linear.metrics.aucLast.display, 91.5268);
    expectSigFigs(linear.metrics.aucInf.display, 100.1735);
  });
});

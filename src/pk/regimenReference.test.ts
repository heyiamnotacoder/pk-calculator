import { describe, expect, it } from 'vitest';
import {
  evaluateCurveParameters,
  extractLinkedLinearParameters,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
  solveTargetCssAvg,
  type ModelCandidateResult,
  type PresetId,
} from './index';
import { REGIMEN_REFERENCE_TOLERANCE, createRegimenReference } from './regimenReferenceTestUtils';

/**
 * The test-only brute-force regimen reference (#85) is the oracle for exact multi-compartment
 * Clinical Dosing (ADR-0012). These tests pin it to the evaluators it must agree with before any
 * later ticket trusts it.
 */

const fitCache = new Map<PresetId, { candidate: ModelCandidateResult; referenceDoseMg: number }>();

function fitPreset(id: PresetId) {
  const cached = fitCache.get(id);
  if (cached) {
    return cached;
  }
  const profile = loadPresetProfile(id);
  const candidate = selectActiveModelCandidate(identifyModels(profile), null)!;
  // Every preset used here doses in mg, so the first Dosing Event amount is the base reference dose.
  const fit = { candidate, referenceDoseMg: profile.dosingEvents[0]!.amount! };
  fitCache.set(id, fit);
  return fit;
}

/**
 * Tolerance for comparisons against a preset's generating textbook parameters (ke = 0.15 h^-1,
 * Vd = 25 L, …) rather than against the fitted candidate. The fit does not recover them exactly,
 * so these checks allow fitting error on top of REGIMEN_REFERENCE_TOLERANCE.
 */
const PRESET_PARAMETER_TOLERANCE = 1e-4;

function relativeError(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.abs(expected);
}

const LINEAR_PRESETS: readonly {
  readonly id: PresetId;
  readonly tau: number;
}[] = [
  { id: '1comp-iv-bolus', tau: 8 },
  { id: '2comp-iv-bolus', tau: 6 },
  { id: '3comp-iv-bolus', tau: 12 },
  { id: 'iv-infusion', tau: 8 },
  { id: '2comp-iv-infusion', tau: 12 },
  { id: '3comp-iv-infusion', tau: 4 },
  { id: '1comp-oral', tau: 12 },
  { id: '2comp-oral', tau: 8 },
  { id: '1comp-oral-tlag', tau: 6 },
];

describe('brute-force regimen reference (test-only oracle)', () => {
  it.each(LINEAR_PRESETS)(
    '$id: 200-dose superposition matches the closed-form steady-state curve across the interval',
    ({ id, tau }) => {
      const { candidate, referenceDoseMg } = fitPreset(id);
      const maintenanceDoseMg = 1.5 * referenceDoseMg;
      const reference = createRegimenReference(candidate, referenceDoseMg, {
        maintenanceDoseMg,
        intervalHours: tau,
      });
      const steadyStateCurve = {
        ...candidate.curveBase!,
        regimen: { kind: 'steady-state', tau },
      } as const;

      for (const fraction of [0.01, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
        const s = fraction * tau;
        const closedForm = 1.5 * evaluateCurveParameters(steadyStateCurve, s);
        expect(relativeError(reference.steadyStateAt(s), closedForm)).toBeLessThan(
          REGIMEN_REFERENCE_TOLERANCE,
        );
      }
    },
  );

  const CLOSED_FORM_PRESETS = ['1comp-iv-bolus', 'iv-infusion', '1comp-oral'] as const;

  /** Today's 1-compartment Target C_ss,avg solve (10 mg/L, τ = 12 h) and its brute-force reference. */
  function targetCssAvgRegimen(id: (typeof CLOSED_FORM_PRESETS)[number]) {
    const { candidate, referenceDoseMg } = fitPreset(id);
    const params = extractLinkedLinearParameters(loadPresetProfile(id), candidate).params!;
    const solution = solveTargetCssAvg(params, {
      targetCssDisplay: 10,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: false,
    });
    const reference = createRegimenReference(candidate, referenceDoseMg, {
      maintenanceDoseMg: solution.maintenanceDose!.base,
      intervalHours: 12,
    });
    return { solution, reference };
  }

  it.each(CLOSED_FORM_PRESETS)(
    '%s: steady-state peak and trough agree with the 1-compartment Clinical Dosing closed forms',
    (id) => {
      const { solution, reference } = targetCssAvgRegimen(id);

      expect(
        relativeError(
          reference.steadyStatePeak().concentration,
          solution.predictedSteadyStatePeak!.base,
        ),
      ).toBeLessThan(REGIMEN_REFERENCE_TOLERANCE);
      expect(
        relativeError(reference.steadyStateTrough(), solution.predictedSteadyStateTrough!.base),
      ).toBeLessThan(REGIMEN_REFERENCE_TOLERANCE);
    },
  );

  it.each(CLOSED_FORM_PRESETS)(
    '%s: the Target C_ss,avg maintenance dose gives the target interval average',
    (id) => {
      const { reference } = targetCssAvgRegimen(id);

      expect(relativeError(reference.steadyStateAverage(), 10)).toBeLessThan(
        REGIMEN_REFERENCE_TOLERANCE,
      );
    },
  );

  it('reaches 90% of the steady-state interval average at ln(10)/ke for a 1-compartment IV bolus', () => {
    // 1-Comp IV Bolus preset: ke = 0.15 h^-1, so 90% of steady state is ln(10) / 0.15 = 15.35 h.
    const { candidate, referenceDoseMg } = fitPreset('1comp-iv-bolus');
    const reference = createRegimenReference(candidate, referenceDoseMg, {
      maintenanceDoseMg: referenceDoseMg,
      intervalHours: 4,
    });

    expect(
      relativeError(reference.timeToFractionOfSteadyState(0.9), Math.LN10 / 0.15),
    ).toBeLessThan(PRESET_PARAMETER_TOLERANCE);
  });

  it('puts dose 1 at the steady-state peak when a 1-compartment IV bolus loading dose is MD / (1 - e^(-ke·τ))', () => {
    // 1-Comp IV Bolus preset: Vd = 25 L, ke = 0.15 h^-1. MD = 250 mg q8h, so C_ss,peak = 10 / (1 - e^(-1.2)).
    const { candidate, referenceDoseMg } = fitPreset('1comp-iv-bolus');
    const tau = 8;
    const loadingDoseMg = 250 / -Math.expm1(-0.15 * tau);
    const reference = createRegimenReference(candidate, referenceDoseMg, {
      maintenanceDoseMg: 250,
      intervalHours: tau,
      loadingDoseMg,
    });

    const expectedPeak = 10 / -Math.expm1(-0.15 * tau);
    expect(relativeError(reference.extremaBetween(0, tau).max, expectedPeak)).toBeLessThan(
      PRESET_PARAMETER_TOLERANCE,
    );
    expect(relativeError(reference.steadyStatePeak().concentration, expectedPeak)).toBeLessThan(
      PRESET_PARAMETER_TOLERANCE,
    );
  });

  it('treats a dose at the end of an extrema window as not yet given', () => {
    // 1-Comp IV Bolus preset (Vd = 25 L): a 250 mg loading dose peaks at 10 mg/L; the 2500 mg dose at τ is outside [0, τ].
    const { candidate, referenceDoseMg } = fitPreset('1comp-iv-bolus');
    const reference = createRegimenReference(candidate, referenceDoseMg, {
      maintenanceDoseMg: 2500,
      intervalHours: 8,
      loadingDoseMg: 250,
    });

    expect(relativeError(reference.extremaBetween(0, 8).max, 10)).toBeLessThan(
      PRESET_PARAMETER_TOLERANCE,
    );
  });

  it('models a continuous infusion of a bolus-fitted Disposition when given an infusion duration', () => {
    // 2-Comp IV Bolus preset: C(t) = 40 e^(-1.5t) + 10 e^(-0.12t) per 500 mg, so CL = 500 / (40/1.5 + 10/0.12).
    const { candidate, referenceDoseMg } = fitPreset('2comp-iv-bolus');
    const clearance = 500 / (40 / 1.5 + 10 / 0.12);
    const rateMgPerHour = 50;
    const horizon = 400;
    const reference = createRegimenReference(candidate, referenceDoseMg, {
      maintenanceDoseMg: rateMgPerHour * horizon,
      intervalHours: horizon,
      infusionDurationHours: horizon,
      doseCount: 1,
    });

    expect(relativeError(reference.concentrationAt(300), rateMgPerHour / clearance)).toBeLessThan(
      PRESET_PARAMETER_TOLERANCE,
    );
  });
});

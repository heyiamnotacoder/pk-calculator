import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  evaluateCandidateDisplay,
  identifyLinearIvModels,
  loadPresetProfile,
  selectActiveModelCandidate,
  WEIGHTING_SCHEMES,
} from '../index';
import { studentTCritical95 } from '../fitting/statistics';

function relativeErrorPct(actual: number | null, expected: number): number {
  if (actual === null) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

describe('Two-Stage Linear Compartmental Engine & Model Identification (Seam 1)', () => {
  it('recovers 1-Compartment IV Bolus parameters within < 0.1% on a noiseless analytical profile', () => {
    // Exact ground truth: D = 500 mg, Vd = 25 L, k10 = 0.15 h^-1 -> A = 20 mg/L, CL = 3.75 L/h, t1/2 = ln(2)/0.15
    const times = [0.25, 0.5, 1, 2, 4, 6, 8, 12, 16, 24];
    const profile = createBlankProfile({
      id: 'exact-1comp',
      subjectId: 'SYNTH-1C',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: 20 * Math.exp(-0.15 * t),
        }),
      ),
    });

    const result = identifyLinearIvModels(profile);
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-bolus');

    expect(result.weightingScheme).toBe('1/c2');
    expect(result.recommendedModelId).toBe('1comp-iv-bolus');
    expect(oneComp?.status).toBe('fitted');
    expect(oneComp?.parameters).not.toBeNull();
    expect(relativeErrorPct(oneComp!.parameters!.A.display, 20)).toBeLessThan(0.1);
    expect(oneComp!.parameters!.alpha.display).toBeNull();
    expect(relativeErrorPct(oneComp!.parameters!.k10.display, 0.15)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneComp!.parameters!.cl.display, 3.75)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneComp!.parameters!.vc.display, 25)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneComp!.parameters!.vd.display, 25)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneComp!.parameters!.vss.display, 25)).toBeLessThan(0.1);
    expect(relativeErrorPct(oneComp!.parameters!.tHalfBeta.display, Math.LN2 / 0.15)).toBeLessThan(
      0.1,
    );
    expect(oneComp!.parameters!.tHalfBeta.symbol).toBe('t½');
    expect(oneComp!.parameters!.A.unit).toBe('mg/L');
    expect(oneComp!.parameters!.k10.unit).toBe('h⁻¹');
    expect(oneComp!.parameters!.cl.unit).toBe('L/h');
    expect(oneComp!.parameters!.vd.unit).toBe('L');
    expect(oneComp!.parameters!.tHalfBeta.unit).toBe('h');
    expect(oneComp!.parameters!.q.display).toBeNull();
    expect(oneComp!.parameters!.v2.display).toBeNull();
  });

  it('recovers 2-Compartment IV Bolus macro, micro, and physiological parameters within < 0.1% on a noiseless profile', () => {
    // Exact ground truth: D = 500 mg, A = 40, alpha = 1.5, B = 10, beta = 0.12
    const times = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
    const profile = createBlankProfile({
      id: 'exact-2comp',
      subjectId: 'SYNTH-2C',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: 40 * Math.exp(-1.5 * t) + 10 * Math.exp(-0.12 * t),
        }),
      ),
    });

    const result = identifyLinearIvModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-bolus');

    expect(result.recommendedModelId).toBe('2comp-iv-bolus');
    expect(twoComp?.status).toBe('fitted');
    expect(twoComp?.parameters).not.toBeNull();

    const p = twoComp!.parameters!;
    const expectedCl = 500 / (40 / 1.5 + 10 / 0.12); // 4.5454545...
    const expectedVc = 500 / 50; // 10
    const expectedK21 = (40 * 0.12 + 10 * 1.5) / 50; // 0.396
    const expectedK10 = (1.5 * 0.12) / expectedK21; // 0.454545...
    const expectedK12 = 1.5 + 0.12 - expectedK21 - expectedK10; // 0.7694545...
    const expectedVd = expectedCl / 0.12; // 37.878787...
    const expectedVss = expectedVc * (1 + expectedK12 / expectedK21); // 29.43067...
    const expectedQ = expectedVc * expectedK12; // 7.694545...
    const expectedV2 = expectedVc * (expectedK12 / expectedK21); // 19.43067...

    expect(relativeErrorPct(p.A.display, 40)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.B.display, 10)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.alpha.display, 1.5)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.beta.display, 0.12)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k10.display, expectedK10)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k12.display, expectedK12)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.k21.display, expectedK21)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.cl.display, expectedCl)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.q.display, expectedQ)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vc.display, expectedVc)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.v2.display, expectedV2)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vd.display, expectedVd)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vss.display, expectedVss)).toBeLessThan(0.1);
    expect(p.q.symbol).toBe('Q');
    expect(p.q.unit).toBe('L/h');
    expect(p.v2.symbol).toBe('V₂');
    expect(p.v2.unit).toBe('L');
    expect(p.q.seDisplay).not.toBeNull();
    expect(p.q.cvPercent).not.toBeNull();
    expect(p.q.ci95Display).not.toBeNull();
    expect(p.v2.seDisplay).not.toBeNull();
    expect(p.v2.cvPercent).not.toBeNull();
    expect(p.v2.ci95Display).not.toBeNull();
    expect(relativeErrorPct(p.tHalfAlpha.display, Math.LN2 / 1.5)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.tHalfBeta.display, Math.LN2 / 0.12)).toBeLessThan(0.1);
  });

  it('correctly distinguishes 1-comp vs 2-comp presets via AICc ranking', () => {
    const oneCompPreset = loadPresetProfile('1comp-iv-bolus');
    const twoCompPreset = loadPresetProfile('2comp-iv-bolus');

    const oneCompId = identifyLinearIvModels(oneCompPreset);
    const twoCompId = identifyLinearIvModels(twoCompPreset);

    expect(oneCompId.recommendedModelId).toBe('1comp-iv-bolus');
    expect(twoCompId.recommendedModelId).toBe('2comp-iv-bolus');

    const twoCompFitOnTwoComp = twoCompId.candidates.find((c) => c.modelId === '2comp-iv-bolus')!;
    const oneCompFitOnTwoComp = twoCompId.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    expect(twoCompFitOnTwoComp.metrics!.aicc!).toBeLessThan(oneCompFitOnTwoComp.metrics!.aicc!);
  });

  it('recovers noiseless 2-comp parameters within < 0.1% across all three Weighting Schemes (1/c2, 1/c, 1)', () => {
    const times = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
    const profile = createBlankProfile({
      id: 'exact-2comp-weights',
      subjectId: 'SYNTH-W',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: 40 * Math.exp(-1.5 * t) + 10 * Math.exp(-0.12 * t),
        }),
      ),
    });

    for (const weightingScheme of WEIGHTING_SCHEMES) {
      const result = identifyLinearIvModels(profile, { weightingScheme });
      const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-bolus')!;
      expect(result.weightingScheme).toBe(weightingScheme);
      expect(result.recommendedModelId).toBe('2comp-iv-bolus');
      expect(relativeErrorPct(twoComp.parameters!.A.display, 40)).toBeLessThan(0.1);
      expect(relativeErrorPct(twoComp.parameters!.B.display, 10)).toBeLessThan(0.1);
      expect(relativeErrorPct(twoComp.parameters!.alpha.display, 1.5)).toBeLessThan(0.1);
      expect(relativeErrorPct(twoComp.parameters!.beta.display, 0.12)).toBeLessThan(0.1);
    }
  });

  it('demonstrates weighting sensitivity: 1/C^2 protects low-concentration terminal tail fit better than uniform 1 weighting', () => {
    // True 1-comp: 50 * exp(-0.2*t), perturbed at t=0.5 (+15%) and t=24 (+0%) so uniform 1 chases the large early residual
    const times = [0.5, 1, 2, 4, 8, 12, 16, 24];
    const perturbations = [1.18, 0.96, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0];
    const profile = createBlankProfile({
      id: 'weighted-sensitivity',
      subjectId: 'WEIGHT-SENS',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: 50 * Math.exp(-0.2 * t) * perturbations[i]!,
        }),
      ),
    });

    const fitInvC2 = identifyLinearIvModels(profile, { weightingScheme: '1/c2' })
      .candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    const fitInvC = identifyLinearIvModels(profile, { weightingScheme: '1/c' })
      .candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    const fitUniform = identifyLinearIvModels(profile, { weightingScheme: '1' })
      .candidates.find((c) => c.modelId === '1comp-iv-bolus')!;

    const kInvC2 = fitInvC2.parameters!.k10.display!;
    const kInvC = fitInvC.parameters!.k10.display!;
    const kUniform = fitUniform.parameters!.k10.display!;

    expect(kInvC2).not.toBeCloseTo(kUniform, 3);
    expect(kInvC).not.toBeCloseTo(kUniform, 3);
    // 1/C^2 is much closer to the true elimination rate constant (0.2 h^-1) than uniform weighting
    expect(Math.abs(kInvC2 - 0.2)).toBeLessThan(Math.abs(kUniform - 0.2));
  });

  it('automatically skips the 2-Compartment model with a clear explanation when fewer than 5 positive Observations exist', () => {
    const profile = createBlankProfile({
      id: 'sparse-4pts',
      subjectId: 'SPARSE-4',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'obs-1', time: 0.5, concentration: 18.555 }),
        createObservation({ id: 'obs-2', time: 2, concentration: 14.816 }),
        createObservation({ id: 'obs-3', time: 6, concentration: 8.1314 }),
        createObservation({ id: 'obs-4', time: 12, concentration: 3.306 }),
      ],
    });

    const result = identifyLinearIvModels(profile);
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-bolus')!;

    expect(result.observationCount).toBe(4);
    expect(result.recommendedModelId).toBe('1comp-iv-bolus');
    expect(oneComp.status).toBe('fitted');
    expect(twoComp.status).toBe('skipped');
    expect(twoComp.skipReason).toMatch(/at least 5 positive observations/i);
    expect(twoComp.warnings.some((w) => w.code === 'INSUFFICIENT_OBSERVATIONS')).toBe(true);
  });

  it('produces valid Stage 1 Feathering terminal and peeled distribution lines on 2-comp IV bolus', () => {
    const twoCompResult = identifyLinearIvModels(loadPresetProfile('2comp-iv-bolus'));
    expect(twoCompResult.feathering.status).toBe('valid-2comp');
    expect(twoCompResult.feathering.terminalLineDisplay).not.toBeNull();
    expect(twoCompResult.feathering.distributionLineDisplay).not.toBeNull();
    expect(twoCompResult.feathering.peeledPoints.length).toBeGreaterThanOrEqual(4);
    expect(
      relativeErrorPct(twoCompResult.feathering.terminalLineDisplay!.interceptDisplay, 10),
    ).toBeLessThan(2);
    expect(
      relativeErrorPct(twoCompResult.feathering.terminalLineDisplay!.rateDisplay, 0.12),
    ).toBeLessThan(2);
    expect(
      relativeErrorPct(twoCompResult.feathering.distributionLineDisplay!.interceptDisplay, 40),
    ).toBeLessThan(5);
    expect(
      relativeErrorPct(twoCompResult.feathering.distributionLineDisplay!.rateDisplay, 1.5),
    ).toBeLessThan(5);
  });

  it('reports terminal-only Feathering with no distribution line on a monoexponential 1-comp profile', () => {
    const oneCompResult = identifyLinearIvModels(loadPresetProfile('1comp-iv-bolus'));
    expect(oneCompResult.feathering.status).toBe('terminal-only');
    expect(oneCompResult.feathering.terminalLineDisplay).not.toBeNull();
    expect(oneCompResult.feathering.distributionLineDisplay).toBeNull();
  });

  it('computes finite Jacobian SE, %CV, and exact Student-t 95% CI on a noisy profile', () => {
    // 1-comp profile with deterministic +/-5% alternating measurement noise
    const times = [0.5, 1, 2, 4, 6, 8, 12, 16, 20, 24];
    const mults = [1.05, 0.95, 1.04, 0.96, 1.05, 0.95, 1.04, 0.96, 1.03, 0.97];
    const profile = createBlankProfile({
      id: 'noisy-1comp',
      subjectId: 'NOISY-1C',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: 20 * Math.exp(-0.15 * t) * mults[i]!,
        }),
      ),
    });

    const result = identifyLinearIvModels(profile);
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    const cl = oneComp.parameters!.cl;
    const tCrit = studentTCritical95(8)!; // n=10, p=2 -> df=8

    expect(tCrit).toBeCloseTo(2.306, 3);
    expect(cl.seDisplay).toBeGreaterThan(0);
    expect(cl.cvPercent).toBeGreaterThan(0);
    expect(cl.cvPercent).toBeLessThan(15);
    expect(cl.ci95Display).not.toBeNull();
    expect(cl.ci95Display![0]).toBeCloseTo(cl.display! - tCrit * cl.seDisplay!, 8);
    expect(cl.ci95Display![1]).toBeCloseTo(cl.display! + tCrit * cl.seDisplay!, 8);
  });

  it('flags systematic residual clustering (runs test) when fitting 1-comp to a 2-comp profile', () => {
    const result = identifyLinearIvModels(loadPresetProfile('2comp-iv-bolus'));
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;

    expect(oneComp.runsTest?.status).toBe('systematic-bias');
    expect(oneComp.runsTest?.pValue).not.toBeNull();
    expect(oneComp.runsTest!.pValue!).toBeLessThan(0.05);
    expect(oneComp.warnings.some((w) => w.code === 'SYSTEMATIC_RESIDUAL_RUNS')).toBe(true);
  });

  it('flags identifiability warnings (%CV > 100%, collapsed phases, or singular Jacobian) when over-fitting 2-comp to monoexponential data', () => {
    const times = [0.25, 0.5, 1, 2, 4, 6, 8, 12, 16, 24];
    const noise = [1.03, 0.98, 1.02, 0.97, 1.03, 0.98, 1.01, 0.99, 1.02, 0.97];
    const profile = createBlankProfile({
      id: 'overfit-1comp',
      subjectId: 'OVERFIT-1C',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: times.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t,
          concentration: 20 * Math.exp(-0.15 * t) * noise[i]!,
        }),
      ),
    });

    const result = identifyLinearIvModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-bolus')!;

    expect(result.recommendedModelId).toBe('1comp-iv-bolus');
    expect(twoComp.identifiable).toBe(false);
    expect(
      twoComp.warnings.some(
        (w) =>
          w.code === 'HIGH_PARAMETER_CV' ||
          w.code === 'COLLAPSED_PHASES' ||
          w.code === 'SINGULAR_JACOBIAN',
      ),
    ).toBe(true);
  });

  it('preserves base fit and converts parameter estimates, SE, and 95% CI accurately across non-default units', () => {
    // Same 2-comp profile expressed in min, ng/mL, and g (0.5 g = 500 mg; 1 mg/L = 1000 ng/mL; 1 h = 60 min)
    const timesHours = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24];
    const profile = createBlankProfile({
      id: 'units-2comp',
      subjectId: 'UNITS-2C',
      units: { time: 'min', concentration: 'ng/mL', dose: 'g' },
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 0.5 }],
      observations: timesHours.map((t, i) =>
        createObservation({
          id: `obs-${i + 1}`,
          time: t * 60,
          concentration: (40 * Math.exp(-1.5 * t) + 10 * Math.exp(-0.12 * t)) * 1000,
        }),
      ),
    });

    const result = identifyLinearIvModels(profile);
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-bolus')!;
    const p = twoComp.parameters!;

    expect(result.recommendedModelId).toBe('2comp-iv-bolus');
    expect(p.A.unit).toBe('ng/mL');
    expect(p.alpha.unit).toBe('min⁻¹');
    expect(p.cl.unit).toBe('L/min');
    expect(p.vc.unit).toBe('L');
    expect(p.tHalfBeta.unit).toBe('min');

    expect(relativeErrorPct(p.A.display, 40_000)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.alpha.display, 1.5 / 60)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.cl.display, 500 / 110 / 60)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.vc.display, 10)).toBeLessThan(0.1);
    expect(relativeErrorPct(p.tHalfBeta.display, (Math.LN2 / 0.12) * 60)).toBeLessThan(0.1);
    expect(evaluateCandidateDisplay(twoComp, 0)).toBeCloseTo(50_000, 0);
  });

  it('computes display-unit weighted residuals consistent with display concentration units under Uniform 1 weighting', () => {
    const profile = createBlankProfile({
      id: 'units-resid',
      subjectId: 'RESID-NG',
      units: { time: 'h', concentration: 'ng/mL', dose: 'mg' },
      weightingScheme: '1',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'obs-1', time: 1, concentration: 18_000 }),
        createObservation({ id: 'obs-2', time: 4, concentration: 10_500 }),
        createObservation({ id: 'obs-3', time: 8, concentration: 6_200 }),
        createObservation({ id: 'obs-4', time: 16, concentration: 1_800 }),
      ],
    });

    const result = identifyLinearIvModels(profile);
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-bolus')!;
    const firstRes = oneComp.residuals[0]!;
    expect(firstRes.weightedResidualDisplay).toBeCloseTo(firstRes.residualDisplay, 8);
    expect(firstRes.weightedResidualDisplay).toBeCloseTo(firstRes.weightedResidual * 1000, 5);
  });

  it('produces bit-identical deterministic outputs across repeated runs', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const run1 = identifyLinearIvModels(profile);
    const run2 = identifyLinearIvModels(profile);

    expect(run1).toEqual(run2);
    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
  });

  it('returns the manually overridden fitted Structural Model via selectActiveModelCandidate', () => {
    const twoCompResult = identifyLinearIvModels(loadPresetProfile('2comp-iv-bolus'));
    expect(selectActiveModelCandidate(twoCompResult, null)?.modelId).toBe('2comp-iv-bolus');
    expect(selectActiveModelCandidate(twoCompResult, '1comp-iv-bolus')?.modelId).toBe(
      '1comp-iv-bolus',
    );
  });

  it('falls back to the recommended Structural Model when a manual override target is skipped', () => {
    const sparseProfile = createBlankProfile({
      id: 'sparse-fallback',
      subjectId: 'SPARSE-FB',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      observations: [
        createObservation({ id: 'obs-1', time: 0.5, concentration: 18.555 }),
        createObservation({ id: 'obs-2', time: 2, concentration: 14.816 }),
        createObservation({ id: 'obs-3', time: 6, concentration: 8.1314 }),
        createObservation({ id: 'obs-4', time: 12, concentration: 3.306 }),
      ],
    });
    const sparseResult = identifyLinearIvModels(sparseProfile);
    expect(selectActiveModelCandidate(sparseResult, '2comp-iv-bolus')?.modelId).toBe(
      '1comp-iv-bolus',
    );
  });
});

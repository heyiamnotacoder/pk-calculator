import { describe, expect, it } from 'vitest';
import {
  analyzeSemiLogCurvature,
  createBlankProfile,
  createObservation,
  deriveNonLinearEliminationAlert,
  getDerivedDisplayUnits,
  identifyModels,
  loadPresetProfile,
  solveMichaelisMentenExtravascular,
  solveMichaelisMentenIvInfusion,
} from '../index';

describe('Semi-Log Curvature Diagnostic & Non-Linear Elimination Alert (Seam 1)', () => {
  it('classifies the 1-Compartment Linear IV Bolus preset as linear monoexponential decay', () => {
    const result = identifyModels(loadPresetProfile('1comp-iv-bolus'));
    expect(result.curvature.classification).toBe('linear');
    expect(deriveNonLinearEliminationAlert(result).active).toBe(false);
  });

  it('classifies the 2-Compartment IV Bolus preset as concave decay with steeper early slope', () => {
    const result = identifyModels(loadPresetProfile('2comp-iv-bolus'));
    expect(result.curvature.classification).toBe('concave');
    expect(result.curvature.quadraticCoeff!).toBeGreaterThan(0);
    expect(Math.abs(result.curvature.earlySlopeBase!)).toBeGreaterThan(
      Math.abs(result.curvature.lateSlopeBase!),
    );
    expect(deriveNonLinearEliminationAlert(result).active).toBe(false);
  });

  it('classifies the 1-Compartment Michaelis–Menten preset as strong convex decay with steeper late slope', () => {
    const result = identifyModels(loadPresetProfile('1comp-michaelis-menten'));
    expect(result.curvature.classification).toBe('convex');
    expect(result.curvature.strength).toBe('strong');
    expect(result.curvature.quadraticCoeff!).toBeLessThan(0);
    expect(Math.abs(result.curvature.lateSlopeBase!)).toBeGreaterThan(
      Math.abs(result.curvature.earlySlopeBase!),
    );
    const alert = deriveNonLinearEliminationAlert(result);
    expect(alert.active).toBe(true);
    expect(alert.reason).toBe('mm-model-won');
  });

  it('does not falsely classify the 1-Compartment Linear Oral preset as convex Non-Linear Elimination', () => {
    const oralLinear = identifyModels(loadPresetProfile('1comp-oral'));
    expect(oralLinear.curvature.classification).toBe('linear');
    expect(oralLinear.recommendedModelId).toBe('1comp-extravascular');
    expect(deriveNonLinearEliminationAlert(oralLinear).active).toBe(false);
  });

  it('classifies a synthetic Michaelis–Menten IV Infusion trajectory as convex decay', () => {
    const times = [0.5, 1, 1.5, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20];
    const concs = solveMichaelisMentenIvInfusion(
      { doseOverVd: 25, vm: 2.0, km: 4.0, infusionDuration: 2.0 },
      times,
    );
    const profile = createBlankProfile({
      id: 'curv-mm-inf',
      subjectId: 'CURV-MM-INF',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1000 }],
      observations: times.map((t, i) =>
        createObservation({ id: `obs-${i + 1}`, time: t, concentration: concs[i]! }),
      ),
    });

    const result = identifyModels(profile);
    expect(result.curvature.classification).toBe('convex');
  });

  it('classifies a synthetic Michaelis–Menten Extravascular trajectory as convex decay', () => {
    const times = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20];
    const concs = solveMichaelisMentenExtravascular(
      { doseOverVd: 25, vm: 2.0, km: 4.0, ka: 1.2 },
      times,
    );
    const profile = createBlankProfile({
      id: 'curv-mm-oral',
      subjectId: 'CURV-MM-ORAL',
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 1000 }],
      observations: times.map((t, i) =>
        createObservation({ id: `obs-${i + 1}`, time: t, concentration: concs[i]! }),
      ),
    });

    const result = identifyModels(profile);
    expect(result.curvature.classification).toBe('convex');
  });

  it('returns insufficient when fewer than 4 post-peak decay observations exist', () => {
    const du = getDerivedDisplayUnits({ time: 'h', concentration: 'mg/L', dose: 'mg' });
    const diag = analyzeSemiLogCurvature({
      activePoints: [
        { id: '1', timeHours: 1, concentrationBase: 20, lnConcBase: Math.log(20), terminalOverride: null },
        { id: '2', timeHours: 4, concentrationBase: 12, lnConcBase: Math.log(12), terminalOverride: null },
        { id: '3', timeHours: 8, concentrationBase: 5, lnConcBase: Math.log(5), terminalOverride: null },
      ],
      peak: {
        peakIndex: 0,
        tFirstBase: 1,
        tMaxBase: 1,
        cMaxBase: 20,
        trajectoryShape: 'monotonically-declining',
      },
      resolvedRoute: 'iv-bolus',
      displayUnits: du,
    });
    expect(diag.classification).toBe('insufficient');
  });
});

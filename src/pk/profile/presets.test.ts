import { describe, expect, it } from 'vitest';
import {
  PRESET_IDS,
  computeNca,
  TEXTBOOK_PRESETS,
  deriveThreeCompMicroFromMacro,
  evaluateProfileGate,
  getPresetById,
  groupTextbookPresets,
  identifyModels,
  isQuantifiableObservation,
  loadPresetProfile,
  normalizeProfile,
  resolveBlqPolicy,
} from '../index';

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

describe('Built-In Textbook Verification Presets (Seam 1)', () => {
  it('groups presets into V1 Single-Dose, V2 Higher-Order & Lag Time, and V2 Multi-Dose & Steady State', () => {
    const groups = groupTextbookPresets();

    expect(groups.map((group) => group.label)).toEqual([
      'V1 Single-Dose',
      'V2 Higher-Order & Lag Time',
      'V2 Multi-Dose & Steady State',
    ]);
    expect(groups[0]?.presets.map((preset) => preset.id)).toEqual([
      '1comp-iv-bolus',
      '2comp-iv-bolus',
      'iv-infusion',
      '1comp-oral',
      '1comp-michaelis-menten',
    ]);
    expect(groups[1]?.presets.map((preset) => preset.id)).toEqual([
      '3comp-iv-bolus',
      '2comp-iv-infusion',
      '3comp-iv-infusion',
      '2comp-oral',
      '1comp-oral-tlag',
    ]);
    expect(groups[2]?.presets.map((preset) => preset.id)).toEqual([
      'steady-state-oral',
      'multi-dose-oral',
      'multi-dose-michaelis-menten',
      'steady-state-michaelis-menten',
    ]);
  });

  it('exposes the fourteen required textbook verification presets with unique IDs', () => {
    expect(PRESET_IDS).toEqual([
      '1comp-iv-bolus',
      '2comp-iv-bolus',
      '3comp-iv-bolus',
      'iv-infusion',
      '2comp-iv-infusion',
      '3comp-iv-infusion',
      '1comp-oral',
      '2comp-oral',
      '1comp-oral-tlag',
      'steady-state-oral',
      'multi-dose-oral',
      '1comp-michaelis-menten',
      'multi-dose-michaelis-menten',
      'steady-state-michaelis-menten',
    ]);
    expect(TEXTBOOK_PRESETS).toHaveLength(14);
    expect(TEXTBOOK_PRESETS.map((p) => p.id)).toEqual(PRESET_IDS);
  });

  it('every preset loads cleanly, passes mandatory gate & normalization, and omits upfront Route/T_inf/F', () => {
    for (const presetId of PRESET_IDS) {
      const preset = getPresetById(presetId);
      expect(preset).toBeDefined();

      const profile = loadPresetProfile(presetId);
      const gate = evaluateProfileGate(profile);
      expect(gate.ready, `preset ${presetId} must pass gate`).toBe(true);
      expect(gate.activeObservationCount).toBeGreaterThanOrEqual(8);

      // Must never spoil Administration Route, T_inf, or bioavailability F upfront
      expect(profile.dosingEvents[0]?.route).toBeUndefined();
      expect(profile.dosingEvents[0]?.infusionDuration).toBeUndefined();
      expect(profile.dosingEvents[0]?.bioavailability).toBeUndefined();

      const normalized = normalizeProfile(profile);
      expect(normalized.dosingEvents[0]?.amountMg).toBeGreaterThan(0);
      expect(normalized.observations.length).toBeGreaterThanOrEqual(8);

      // Log-linear points must never produce NaN/Infinity, and any numeric <LLOQ threshold must be below positive observations
      const blq = resolveBlqPolicy(profile.observations, profile.blqPolicy);
      const minPositive = Math.min(...blq.logLinearPoints.map((pt) => pt.concentration));
      for (const pt of blq.logLinearPoints) {
        expect(Number.isFinite(pt.lnConcentration)).toBe(true);
      }
      for (const obs of profile.observations) {
        const match = /^<=?\s*(\d*\.?\d+(?:e[+-]?\d+)?)$/i.exec(obs.rawConcentration ?? '');
        if (match?.[1]) {
          expect(Number(match[1])).toBeLessThan(minPositive);
        }
      }

      // Deterministic fresh copy across repeated loads
      const profileAgain = loadPresetProfile(presetId);
      expect(profileAgain).toEqual(profile);
      expect(profileAgain).not.toBe(profile);
    }
  });

  it('encodes distinct textbook kinetic signatures (linear, concave 2-comp, rising infusion, oral peak, convex MM)', () => {
    // 1-comp IV bolus: constant semi-log slope = -0.15 h^-1
    const iv1 = loadPresetProfile('1comp-iv-bolus');
    const iv1Pos = iv1.observations.filter(isQuantifiableObservation);
    const slopeEarly =
      (Math.log(iv1Pos[3]!.concentration!) - Math.log(iv1Pos[0]!.concentration!)) /
      (iv1Pos[3]!.time - iv1Pos[0]!.time);
    const slopeLate =
      (Math.log(iv1Pos[iv1Pos.length - 1]!.concentration!) - Math.log(iv1Pos[4]!.concentration!)) /
      (iv1Pos[iv1Pos.length - 1]!.time - iv1Pos[4]!.time);
    expect(slopeEarly).toBeCloseTo(-0.15, 3);
    expect(slopeLate).toBeCloseTo(-0.15, 3);

    // 2-comp IV bolus: steep early semi-log slope -> flatter terminal slope (concave upward)
    const iv2 = loadPresetProfile('2comp-iv-bolus');
    const iv2Pos = iv2.observations.filter(isQuantifiableObservation);
    const iv2EarlySlope =
      (Math.log(iv2Pos[2]!.concentration!) - Math.log(iv2Pos[0]!.concentration!)) /
      (iv2Pos[2]!.time - iv2Pos[0]!.time);
    const iv2LateSlope =
      (Math.log(iv2Pos[iv2Pos.length - 1]!.concentration!) - Math.log(iv2Pos[7]!.concentration!)) /
      (iv2Pos[iv2Pos.length - 1]!.time - iv2Pos[7]!.time);
    expect(iv2EarlySlope).toBeLessThan(-0.8);
    expect(iv2LateSlope).toBeCloseTo(-0.12, 2);

    // IV infusion & 1-comp oral: rising-then-declining with Tmax > t_first and pre-dose BLQ at t=0
    const inf = loadPresetProfile('iv-infusion');
    const infBlq = resolveBlqPolicy(inf.observations, inf.blqPolicy);
    expect(infBlq.tMax).toBe(2);
    expect(infBlq.summary.leadingBlqCount).toBe(1);

    const inf2 = loadPresetProfile('2comp-iv-infusion');
    const inf2Blq = resolveBlqPolicy(inf2.observations, inf2.blqPolicy);
    expect(inf2Blq.tMax).toBe(1);
    expect(inf2Blq.summary.leadingBlqCount).toBe(1);

    const inf3 = loadPresetProfile('3comp-iv-infusion');
    const inf3Blq = resolveBlqPolicy(inf3.observations, inf3.blqPolicy);
    expect(inf3Blq.tMax).toBe(2);
    expect(inf3Blq.summary.leadingBlqCount).toBe(1);

    const oral = loadPresetProfile('1comp-oral');
    const oralBlq = resolveBlqPolicy(oral.observations, oral.blqPolicy);
    expect(oralBlq.tMax).toBe(2);
    expect(oralBlq.summary.leadingBlqCount).toBe(1);

    // 1-comp Michaelis-Menten: shallow early semi-log slope -> steep late semi-log slope (convex downward)
    const mm = loadPresetProfile('1comp-michaelis-menten');
    const mmPos = mm.observations.filter(isQuantifiableObservation);
    const mmEarlySlope =
      (Math.log(mmPos[3]!.concentration!) - Math.log(mmPos[0]!.concentration!)) /
      (mmPos[3]!.time - mmPos[0]!.time);
    const mmLateSlope =
      (Math.log(mmPos[mmPos.length - 1]!.concentration!) - Math.log(mmPos[mmPos.length - 3]!.concentration!)) /
      (mmPos[mmPos.length - 1]!.time - mmPos[mmPos.length - 3]!.time);
    // Convex on semi-log: magnitude of negative slope increases dramatically as C drops below Km
    expect(mmLateSlope).toBeLessThan(mmEarlySlope * 3);
  });

  it('auto-identifies 2-Comp IV Infusion preset with T_inf = 1 h and recovers true parameters within 1%', () => {
    const result = identifyModels(loadPresetProfile('2comp-iv-infusion'));
    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.routeInference.effectiveInfusionDurationBase).toBeCloseTo(1.0, 2);
    expect(result.recommendedModelId).toBe('2comp-iv-infusion');
    expect(result.feathering.status).toBe('valid-2comp');

    const fitted = result.candidates.find((c) => c.modelId === '2comp-iv-infusion')!;
    expect(fitted.identifiable).toBe(true);
    const p = fitted.parameters!;
    const a = 45;
    const alpha = 1.5;
    const b = 15;
    const beta = 0.1;
    const vc = 1000 / (a + b);
    const cl = 1000 / (a / alpha + b / beta);
    const k21 = (a * beta + b * alpha) / (a + b);
    const k10 = (alpha * beta) / k21;
    const k12 = alpha + beta - k21 - k10;
    const v2 = vc * (k12 / k21);
    const q = vc * k12;
    const vss = vc + v2;

    expect(relativeErrorPct(p.alpha.display, alpha)).toBeLessThan(1);
    expect(relativeErrorPct(p.beta.display, beta)).toBeLessThan(1);
    expect(relativeErrorPct(p.cl.display, cl)).toBeLessThan(1);
    expect(relativeErrorPct(p.vc.display, vc)).toBeLessThan(1);
    expect(relativeErrorPct(p.v2.display, v2)).toBeLessThan(1);
    expect(relativeErrorPct(p.q.display, q)).toBeLessThan(1);
    expect(relativeErrorPct(p.vss.display, vss)).toBeLessThan(1);
  });

  it('auto-identifies 3-Comp IV Infusion preset with T_inf = 2 h and recovers true parameters within 1%', () => {
    const result = identifyModels(loadPresetProfile('3comp-iv-infusion'));
    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.routeInference.effectiveInfusionDurationBase).toBeCloseTo(2.0, 2);
    expect(result.recommendedModelId).toBe('3comp-iv-infusion');
    expect(result.feathering.status).toBe('valid-3comp');

    const fitted = result.candidates.find((c) => c.modelId === '3comp-iv-infusion')!;
    expect(fitted.identifiable).toBe(true);
    const p = fitted.parameters!;
    const micro = deriveThreeCompMicroFromMacro(60, 4.0, 16, 0.5, 4, 0.05)!;
    const vc = 400 / (60 + 16 + 4);
    const cl = 400 / (60 / 4.0 + 16 / 0.5 + 4 / 0.05);
    const v2 = vc * (micro.k12 / micro.k21);
    const q2 = vc * micro.k12;
    const v3 = vc * (micro.k13 / micro.k31);
    const q3 = vc * micro.k13;
    const vss = vc + v2 + v3;
    const vdGamma = cl / 0.05;

    expect(relativeErrorPct(p.alpha.display, 4.0)).toBeLessThan(1);
    expect(relativeErrorPct(p.beta.display, 0.5)).toBeLessThan(1);
    expect(relativeErrorPct(p.gamma.display, 0.05)).toBeLessThan(1);
    expect(relativeErrorPct(p.cl.display, cl)).toBeLessThan(1);
    expect(relativeErrorPct(p.vc.display, vc)).toBeLessThan(1);
    expect(relativeErrorPct(p.v2.display, v2)).toBeLessThan(1);
    expect(relativeErrorPct(p.q2.display, q2)).toBeLessThan(1);
    expect(relativeErrorPct(p.v3.display, v3)).toBeLessThan(1);
    expect(relativeErrorPct(p.q3.display, q3)).toBeLessThan(1);
    expect(relativeErrorPct(p.vss.display, vss)).toBeLessThan(1);
    expect(relativeErrorPct(p.vd.display, vdGamma)).toBeLessThan(1);
  });

  it('auto-identifies Steady-State Interval ([0, τ] Oral) preset and recovers exact single-dose PK parameters within 0.5%', () => {
    const profile = loadPresetProfile('steady-state-oral');
    expect(profile.dosingMode).toBe('steady-state-interval');
    expect(profile.steadyStateInterval).toBe(12);

    const result = identifyModels(profile);
    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('1comp-extravascular');
    expect(result.feathering.status).toBe('valid-absorption');
    expect(result.feathering.steadyStateIntervalHours).toBe(12);

    const fitted = result.candidates.find((c) => c.modelId === '1comp-extravascular')!;
    expect(fitted.identifiable).toBe(true);
    const p = fitted.parameters!;
    expect(relativeErrorPct(p.ka.display, 1.5)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.k10.display, 0.12)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.vd.display, 30)).toBeLessThan(0.5);
    expect(relativeErrorPct(p.cl.display, 3.6)).toBeLessThan(0.5);
  });

  it('loads the Multi-Dose Dosing History preset as a loading + maintenance schedule', () => {
    const profile = loadPresetProfile('multi-dose-oral');

    expect(profile.dosingMode).toBe('dosing-history');
    expect(profile.dosingEvents.map((dose) => [dose.time, dose.amount])).toEqual([
      [0, 600],
      [12, 300],
      [24, 300],
      [36, 300],
    ]);
  });

  it('auto-identifies the Multi-Dose Dosing History preset as 1-Comp Extravascular', () => {
    const result = identifyModels(loadPresetProfile('multi-dose-oral'));

    expect(result.routeInference.resolvedRoute).toBe('extravascular');
    expect(result.recommendedModelId).toBe('1comp-extravascular');
  });

  it('seeds the Multi-Dose Dosing History preset by first-interval Feathering', () => {
    const result = identifyModels(loadPresetProfile('multi-dose-oral'));

    expect(result.feathering.stage1Method).toBe('first-interval-feathering');
  });

  it('recovers the Multi-Dose Dosing History preset parameters within 1%', () => {
    const fitted = identifyModels(loadPresetProfile('multi-dose-oral')).candidates.find(
      (c) => c.modelId === '1comp-extravascular',
    )!;
    const p = fitted.parameters!;

    expect(relativeErrorPct(p.ka.display, 1.2)).toBeLessThan(1);
    expect(relativeErrorPct(p.k10.display, 0.1)).toBeLessThan(1);
    expect(relativeErrorPct(p.vd.display, 40)).toBeLessThan(1);
    expect(relativeErrorPct(p.cl.display, 4)).toBeLessThan(1);
  });

  it('reports the multi-interval NCA AUC accumulation ratio (D4 vs. D1) near its exact value', () => {
    // Exact AUC_{36→48} / AUC_{0→12} = 75.889 / 100.714 under the preset's true parameters.
    const nca = computeNca(loadPresetProfile('multi-dose-oral'), { inferredRoute: 'extravascular' });

    expect(nca.multiDose?.activeInterval.label).toBe('D4');
    expect(relativeErrorPct(nca.metrics.racAuc.display, 0.75351)).toBeLessThan(3);
  });

  it('flags the loading-dose mismatch in the Multi-Dose Dosing History accumulation ratio', () => {
    const nca = computeNca(loadPresetProfile('multi-dose-oral'), { inferredRoute: 'extravascular' });

    expect(nca.multiDose?.accumulation?.doseMismatch).toBe(true);
  });

  it.each([
    ['multi-dose-michaelis-menten', '1comp-mm-iv-bolus', null],
    ['steady-state-michaelis-menten', '1comp-mm-extravascular', 1.2],
  ] as const)(
    'auto-identifies the %s preset as %s and recovers (Vd, Vmax, Km[, ka]) within 1%%',
    (presetId, modelId, ka) => {
      const result = identifyModels(loadPresetProfile(presetId));
      const p = result.candidates.find((c) => c.modelId === modelId)!.parameters!;

      expect(result.recommendedModelId).toBe(modelId);
      expect(relativeErrorPct(p.vd.display, 50)).toBeLessThan(1);
      expect(relativeErrorPct(p.vmax.display, 20)).toBeLessThan(1);
      expect(relativeErrorPct(p.km.display, 4)).toBeLessThan(1);
      if (ka !== null) expect(relativeErrorPct(p.ka.display, ka)).toBeLessThan(1);
    },
  );
});

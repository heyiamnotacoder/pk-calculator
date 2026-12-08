import { describe, expect, it } from 'vitest';
import {
  PRESET_IDS,
  TEXTBOOK_PRESETS,
  evaluateProfileGate,
  getPresetById,
  identifyModels,
  isQuantifiableObservation,
  loadPresetProfile,
  normalizeProfile,
  resolveBlqPolicy,
} from './index';

function relativeErrorPct(actual: number | null | undefined, expected: number): number {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) {
    return Number.POSITIVE_INFINITY;
  }
  return (Math.abs(actual - expected) / Math.abs(expected)) * 100;
}

describe('Built-In Textbook Verification Presets (Seam 1)', () => {
  it('exposes the ten required textbook verification presets with unique IDs', () => {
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
      '1comp-michaelis-menten',
    ]);
    expect(TEXTBOOK_PRESETS).toHaveLength(10);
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
    const profile = loadPresetProfile('2comp-iv-infusion');
    const blq = resolveBlqPolicy(profile.observations, profile.blqPolicy);
    expect(blq.tMax).toBe(1);
    expect(blq.summary.leadingBlqCount).toBe(1);

    const result = identifyModels(profile);
    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.routeInference.effectiveInfusionDurationBase).toBeCloseTo(1.0, 2);
    expect(result.recommendedModelId).toBe('2comp-iv-infusion');
    expect(result.feathering.status).toBe('valid-2comp');

    const fitted = result.candidates.find((c) => c.modelId === '2comp-iv-infusion')!;
    expect(fitted.identifiable).toBe(true);
    const p = fitted.parameters!;
    expect(relativeErrorPct(p.alpha.display, 1.5)).toBeLessThan(1);
    expect(relativeErrorPct(p.beta.display, 0.1)).toBeLessThan(1);
    expect(relativeErrorPct(p.cl.display, 1000 / 180)).toBeLessThan(1);
    expect(relativeErrorPct(p.vc.display, 1000 / 60)).toBeLessThan(1);
    expect(relativeErrorPct(p.v2.display, 30.24691358)).toBeLessThan(1);
    expect(relativeErrorPct(p.q.display, 13.61111111)).toBeLessThan(1);
    expect(relativeErrorPct(p.vss.display, 46.91358025)).toBeLessThan(1);
  });

  it('auto-identifies 3-Comp IV Infusion preset with T_inf = 2 h and recovers true parameters within 1%', () => {
    const profile = loadPresetProfile('3comp-iv-infusion');
    const blq = resolveBlqPolicy(profile.observations, profile.blqPolicy);
    expect(blq.tMax).toBe(2);
    expect(blq.summary.leadingBlqCount).toBe(1);

    const result = identifyModels(profile);
    expect(result.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(result.routeInference.effectiveInfusionDurationBase).toBeCloseTo(2.0, 2);
    expect(result.recommendedModelId).toBe('3comp-iv-infusion');
    expect(result.feathering.status).toBe('valid-3comp');

    const fitted = result.candidates.find((c) => c.modelId === '3comp-iv-infusion')!;
    expect(fitted.identifiable).toBe(true);
    const p = fitted.parameters!;
    expect(relativeErrorPct(p.alpha.display, 4.0)).toBeLessThan(1);
    expect(relativeErrorPct(p.beta.display, 0.5)).toBeLessThan(1);
    expect(relativeErrorPct(p.gamma.display, 0.05)).toBeLessThan(1);
    expect(relativeErrorPct(p.cl.display, 400 / (60 / 4 + 16 / 0.5 + 4 / 0.05))).toBeLessThan(1);
    expect(relativeErrorPct(p.vc.display, 5.0)).toBeLessThan(1);
    expect(relativeErrorPct(p.vss.display, 41.39175258)).toBeLessThan(1);
  });
});

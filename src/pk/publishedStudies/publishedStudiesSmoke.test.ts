import { describe, expect, it } from 'vitest';
import {
  buildProfileFromTable,
  computeNca,
  estimateMichaelisMentenTwoPoint,
  evaluateProfileGate,
  extractLinkedLinearParameters,
  extractLinkedMichaelisMentenParameters,
  getCandidateInfusionDurationDisplay,
  identifyModels,
  parseDelimitedTable,
  selectActiveModelCandidate,
  solveMichaelisMentenTargetDose,
  solveTargetCssAvg,
} from '../index';
import bolus1CompCsv from './fixtures/bolus-1comp-schoemaker2019.csv?raw';
import bolus2CompIndomethCsv from './fixtures/bolus-2comp-indometh-kwan1976.csv?raw';
import infusion1CompCsv from './fixtures/infusion-1comp-schoemaker2019.csv?raw';
import mmBolusSchoemakerCsv from './fixtures/mm-1comp-bolus-schoemaker2019.csv?raw';
import mmPhenytoinMartinCsv from './fixtures/mm-1comp-phenytoin-martin1977.csv?raw';
import oralTheophCsv from './fixtures/oral-1comp-theoph-boeckmann1994.csv?raw';

describe('Published-Study CSV Smoke Suite (All V1 Models — Real CSV Import → Model ID → NCA → Clinical Dosing)', () => {
  it('ingests Schoemaker et al. (2019) Bolus_1CPT CSV, identifies 1-Comp IV Bolus, recovers CL/V, and solves Target Css', () => {
    const table = parseDelimitedTable(bolus1CompCsv, 'bolus-1comp-schoemaker2019.csv');
    const built = buildProfileFromTable(table, {
      mapping: table.suggestedMapping,
      fallbackUnits: { time: 'h', concentration: 'µg/L', dose: 'mg' },
    });

    expect(evaluateProfileGate(built.profile).ready).toBe(true);
    expect(built.profile.observations).toHaveLength(19);

    const modeling = identifyModels(built.profile);
    const active = selectActiveModelCandidate(modeling, null);
    const nca = computeNca(built.profile, {
      inferredRoute: active?.route ?? modeling.routeInference.resolvedRoute,
    });

    expect(modeling.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(active?.modelId).toBe('1comp-iv-bolus');
    expect(active?.status).toBe('fitted');

    // Individual ground truth (Schoemaker et al. 2019, Bolus_1CPT ID=112): V = 42.76 L, CL = 5.41 L/h, t1/2 ≈ 5.48 h
    expect(active?.parameters?.cl.display).toBeGreaterThan(4.2);
    expect(active?.parameters?.cl.display).toBeLessThan(6.8);
    expect(active?.parameters?.vd.display).toBeGreaterThan(32);
    expect(active?.parameters?.vd.display).toBeLessThan(58);
    expect(nca.metrics.cl.display).toBeGreaterThan(4.2);
    expect(nca.metrics.cl.display).toBeLessThan(6.8);

    // End-to-end linked Target-to-Dose query
    const linked = extractLinkedLinearParameters(built.profile, active);
    expect(linked.status).toBe('ready');
    const dosing = solveTargetCssAvg(linked.params!, {
      targetCssDisplay: 500, // 500 µg/L
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: true,
    });
    expect(dosing.status).toBe('ok');
    expect(dosing.maintenanceDose?.display).toBeGreaterThan(20);
    expect(dosing.maintenanceDose?.display).toBeLessThan(48);
    expect(dosing.loadingDose?.display).toBeGreaterThan(15);
  });

  it('ingests Kwan et al. (1976) Indomethacin multi-subject CSV, filters Subject 1, identifies 2-Comp IV Bolus, and solves Target Css', () => {
    const table = parseDelimitedTable(bolus2CompIndomethCsv, 'bolus-2comp-indometh-kwan1976.csv');
    const built = buildProfileFromTable(table, {
      mapping: table.suggestedMapping,
      selectedSubjectId: '1',
      fallbackUnits: { time: 'h', concentration: 'µg/mL', dose: 'mg' },
    });

    expect(built.availableSubjects.map((s) => s.id)).toEqual(['1', '2']);
    expect(built.profile.subjectId).toBe('1');
    expect(evaluateProfileGate(built.profile).ready).toBe(true);

    const modeling = identifyModels(built.profile);
    const active = selectActiveModelCandidate(modeling, null);
    const nca = computeNca(built.profile, {
      inferredRoute: active?.route ?? modeling.routeInference.resolvedRoute,
    });

    expect(modeling.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(active?.modelId).toBe('2comp-iv-bolus');
    expect(active?.status).toBe('fitted');

    // Kwan et al. (1976) / R datasets::Indometh Subject 1 (25 mg IV bolus):
    // Cmax = 1.50 µg/mL, AUC_last ≈ 2.04–2.10 µg·h/mL, CL ≈ 9–12 L/h, beta half-life ≈ 2.0–4.0 h
    expect(nca.metrics.cMax.display).toBeCloseTo(1.5, 4);
    expect(nca.metrics.aucLast.display).toBeGreaterThan(1.9);
    expect(nca.metrics.aucLast.display).toBeLessThan(2.5);
    expect(nca.metrics.cl.display).toBeGreaterThan(8.5);
    expect(nca.metrics.cl.display).toBeLessThan(13.0);
    expect(active?.parameters?.cl.display).toBeGreaterThan(8.0);
    expect(active?.parameters?.cl.display).toBeLessThan(13.5);
    expect(active?.parameters?.tHalfBeta.display).toBeGreaterThan(1.5);
    expect(active?.parameters?.tHalfBeta.display).toBeLessThan(5.0);

    const linked = extractLinkedLinearParameters(built.profile, active);
    expect(linked.status).toBe('ready');
    const dosing = solveTargetCssAvg(linked.params!, {
      targetCssDisplay: 0.5, // 0.5 µg/mL
      regimenStyle: 'intermittent',
      intervalDisplay: 8,
      includeLoadingDose: true,
    });
    expect(dosing.status).toBe('ok');
    expect(dosing.maintenanceDose?.display).toBeGreaterThan(25);
    expect(dosing.maintenanceDose?.display).toBeLessThan(65);
  });

  it('ingests Schoemaker et al. (2019) Infusion_1CPT CSV, auto-detects IV Infusion & T_inf ≈ 1 h, recovers CL/V, and solves infusion dosing', () => {
    const table = parseDelimitedTable(infusion1CompCsv, 'infusion-1comp-schoemaker2019.csv');
    const built = buildProfileFromTable(table, {
      mapping: table.suggestedMapping,
      fallbackUnits: { time: 'h', concentration: 'µg/L', dose: 'mg' },
    });

    expect(evaluateProfileGate(built.profile).ready).toBe(true);

    const modeling = identifyModels(built.profile);
    const active = selectActiveModelCandidate(modeling, null);
    const effectiveTinf =
      getCandidateInfusionDurationDisplay(active) ??
      modeling.routeInference.effectiveInfusionDurationDisplay;
    const nca = computeNca(built.profile, {
      inferredRoute: active?.route ?? modeling.routeInference.resolvedRoute,
      inferredInfusionDurationHours: effectiveTinf ?? undefined,
    });

    expect(modeling.routeInference.resolvedRoute).toBe('iv-infusion');
    expect(active?.modelId).toBe('1comp-iv-infusion');
    expect(effectiveTinf).not.toBeNull();
    expect(effectiveTinf!).toBeGreaterThan(0.7);
    expect(effectiveTinf!).toBeLessThan(1.3);

    // Cohort ground truth (Schoemaker et al. 2019, n=30): T_inf = 1.0 h, V = 78.47 L, CL = 3.90 L/h
    expect(active?.parameters?.cl.display).toBeGreaterThan(3.2);
    expect(active?.parameters?.cl.display).toBeLessThan(4.6);
    expect(active?.parameters?.vd.display).toBeGreaterThan(60);
    expect(active?.parameters?.vd.display).toBeLessThan(95);
    expect(nca.infusionMrtAdjusted).toBe(true);

    const linked = extractLinkedLinearParameters(built.profile, active);
    expect(linked.status).toBe('ready');
    const dosing = solveTargetCssAvg(linked.params!, {
      targetCssDisplay: 300, // 300 µg/L
      regimenStyle: 'continuous-infusion',
      includeLoadingDose: true,
    });
    expect(dosing.status).toBe('ok');
    expect(dosing.infusionRate?.display).toBeGreaterThan(0.9);
    expect(dosing.infusionRate?.display).toBeLessThan(1.5);
  });

  it('ingests Boeckmann et al. (1994) Theophylline multi-subject CSV, filters Subject 11 with weight-based dosing, identifies 1-Comp Extravascular, and solves oral dosing', () => {
    const table = parseDelimitedTable(oralTheophCsv, 'oral-1comp-theoph-boeckmann1994.csv');
    const built = buildProfileFromTable(table, {
      mapping: table.suggestedMapping,
      selectedSubjectId: '11',
      fallbackUnits: { time: 'h', concentration: 'mg/L', dose: 'mg/kg' },
    });

    // Attach Subject 11 body weight (65.0 kg from Wt column) for mg/kg dose normalization
    const profileWithWeight = {
      ...built.profile,
      bodyWeightKg: 65.0,
    };

    expect(built.availableSubjects.map((s) => s.id)).toEqual(['1', '2', '11']);
    expect(evaluateProfileGate(profileWithWeight).ready).toBe(true);

    const modeling = identifyModels(profileWithWeight);
    const active = selectActiveModelCandidate(modeling, null);
    const nca = computeNca(profileWithWeight, {
      inferredRoute: active?.route ?? modeling.routeInference.resolvedRoute,
    });

    expect(modeling.routeInference.resolvedRoute).toBe('extravascular');
    expect(active?.modelId).toBe('1comp-extravascular');
    expect(active?.apparentParameters).toBe(true);

    // Published R datasets::Theoph Subject 11 (Wt=65.0 kg, Dose=4.92 mg/kg = 319.8 mg):
    // Cmax = 8.00 mg/L at Tmax = 0.98 h; AUC_last ≈ 79–84 mg·h/L; CL/F ≈ 3.2–4.0 L/h; Vd/F ≈ 34–44 L
    expect(nca.metrics.cMax.display).toBeCloseTo(8.0, 2);
    expect(nca.metrics.tMax.display).toBeCloseTo(0.98, 2);
    expect(nca.metrics.aucLast.display).toBeGreaterThan(74);
    expect(nca.metrics.aucLast.display).toBeLessThan(88);
    expect(nca.metrics.cl.display).toBeGreaterThan(3.0);
    expect(nca.metrics.cl.display).toBeLessThan(4.2);
    expect(active?.parameters?.cl.display).toBeGreaterThan(3.0);
    expect(active?.parameters?.cl.display).toBeLessThan(4.2);
    expect(active?.parameters?.vd.display).toBeGreaterThan(32);
    expect(active?.parameters?.vd.display).toBeLessThan(46);

    // Linked oral Target-to-Dose query: Target Css,avg = 12 mg/L every 12 h
    const linked = extractLinkedLinearParameters(profileWithWeight, active);
    expect(linked.status).toBe('ready');
    const dosing = solveTargetCssAvg(linked.params!, {
      targetCssDisplay: 12,
      regimenStyle: 'intermittent',
      intervalDisplay: 12,
      includeLoadingDose: false,
    });
    expect(dosing.status).toBe('ok');
    // Expected MD ≈ (CL/F) * 12 * 12 ≈ 3.6 * 144 ≈ 518 mg every 12 h
    expect(dosing.maintenanceDose?.base).toBeGreaterThan(420);
    expect(dosing.maintenanceDose?.base).toBeLessThan(620);
  });

  it('ingests Martin et al. (1977) / Gerber & Wagner (1972) Phenytoin MM CSV & Schoemaker (2019) Bolus_1CPTMM CSV, identifies Michaelis–Menten, and solves Phenytoin Target-to-Dose', () => {
    // Part A: Phenytoin Michaelis–Menten concentration-time CSV (Martin et al. 1977 adult parameters)
    const phenytoinTable = parseDelimitedTable(
      mmPhenytoinMartinCsv,
      'mm-1comp-phenytoin-martin1977.csv',
    );
    const phenytoinBuilt = buildProfileFromTable(phenytoinTable, {
      mapping: phenytoinTable.suggestedMapping,
      fallbackUnits: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    });

    expect(evaluateProfileGate(phenytoinBuilt.profile).ready).toBe(true);
    const phenytoinModeling = identifyModels(phenytoinBuilt.profile);
    const phenytoinActive = selectActiveModelCandidate(phenytoinModeling, null);

    expect(phenytoinModeling.routeInference.resolvedRoute).toBe('iv-bolus');
    expect(phenytoinActive?.modelId).toBe('1comp-mm-iv-bolus');
    expect(phenytoinModeling.curvature.classification).toBe('convex');

    // Recover Martin et al. (1977) published adult Phenytoin parameters:
    // Vmax = 20.417 mg/h (490 mg/day), Km = 4.3 mg/L, Vd = 45.5 L
    expect(phenytoinActive?.parameters?.vmax.display).toBeCloseTo(20.417, 1);
    expect(phenytoinActive?.parameters?.km.display).toBeCloseTo(4.3, 1);
    expect(phenytoinActive?.parameters?.vd.display).toBeCloseTo(45.5, 0);

    // Linked Michaelis–Menten Target-to-Dose query: target Css = 15 mg/L (therapeutic 10-20 mg/L)
    const linkedMm = extractLinkedMichaelisMentenParameters(
      phenytoinBuilt.profile,
      phenytoinActive,
    );
    expect(linkedMm.status).toBe('ready');
    const mmDosing = solveMichaelisMentenTargetDose(linkedMm.params!, {
      targetCssDisplay: 15,
      regimenStyle: 'intermittent',
      intervalDisplay: 24,
      currentDailyDoseDisplay: 300,
      includeLoadingDose: false,
    });
    expect(mmDosing.status).toBe('ok');
    // R = 490 * 15 / (4.3 + 15) = 380.8 mg/day active phenytoin
    expect(mmDosing.requiredDailyDose?.display).toBeGreaterThan(365);
    expect(mmDosing.requiredDailyDose?.display).toBeLessThan(395);
    expect(mmDosing.sensitivity?.localElasticity).toBeGreaterThan(4);

    // Part B: Classic Ludden et al. (1977) 2-point steady-state Phenytoin sodium (S = 0.92) verification
    const twoPoint = estimateMichaelisMentenTwoPoint({
      dailyDose1Display: 300,
      css1Display: 10,
      dailyDose2Display: 400,
      css2Display: 25,
      route: 'extravascular',
      units: { time: 'h', concentration: 'mg/L', dose: 'mg' },
      saltFactor: 0.92,
      bioavailability: 1,
      vdDisplay: 45.5,
    });
    expect(twoPoint.valid).toBe(true);
    // Exact Ludden solution: Km = 7.143 mg/L, Vmax = 473.14 mg/day active (= 19.714 mg/h)
    expect(twoPoint.params?.kmBase).toBeCloseTo(7.1429, 2);
    expect(twoPoint.params!.vmaxBase * 24).toBeCloseTo(473.14, 1);

    // Part C: Open ACOP 2016 / Schoemaker et al. (2019) Bolus_1CPTMM noisy benchmark CSV
    const mmBenchmarkTable = parseDelimitedTable(
      mmBolusSchoemakerCsv,
      'mm-1comp-bolus-schoemaker2019.csv',
    );
    const mmBenchmarkBuilt = buildProfileFromTable(mmBenchmarkTable, {
      mapping: mmBenchmarkTable.suggestedMapping,
      fallbackUnits: { time: 'h', concentration: 'µg/L', dose: 'mg' },
    });
    const mmBenchmarkModeling = identifyModels(mmBenchmarkBuilt.profile);
    const mmBenchmarkCandidate = mmBenchmarkModeling.candidates.find(
      (c) => c.modelId === '1comp-mm-iv-bolus',
    );
    expect(mmBenchmarkCandidate?.status).toBe('fitted');
    // Cohort mean ground truth: V = 72.98 L, Vmax = 980.19 µg/h = 0.980 mg/h, Km = 278.49 µg/L
    expect(mmBenchmarkCandidate?.parameters?.vd.display).toBeGreaterThan(55);
    expect(mmBenchmarkCandidate?.parameters?.vd.display).toBeLessThan(85);
    expect(mmBenchmarkCandidate?.parameters?.vmax.base).toBeGreaterThan(0.6);
    expect(mmBenchmarkCandidate?.parameters?.vmax.base).toBeLessThan(1.6);
  });
});

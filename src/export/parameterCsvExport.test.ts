import { describe, expect, it } from 'vitest';
import {
  computeNca,
  createBlankProfile,
  createObservation,
  identifyModels,
  loadPresetProfile,
  parseDelimitedTable,
  selectActiveModelCandidate,
} from '../pk';
import { buildParametersCsv } from './parameterCsvExport';

describe('parameterCsvExport (Seam 1 — CSV Parameter Table Export)', () => {
  it('exports derived NCA metrics with display values and units into valid parseable CSV', () => {
    const profile = loadPresetProfile('1comp-oral');
    const modeling = identifyModels(profile);
    const activeCandidate = selectActiveModelCandidate(modeling, null);
    const nca = computeNca(profile, {
      inferredRoute: activeCandidate?.route ?? modeling.routeInference.resolvedRoute,
    });

    const csv = buildParametersCsv({ profile, nca, modeling, activeCandidate });
    const parsed = parseDelimitedTable(csv);

    expect(parsed.headers).toEqual([
      'Category',
      'Model',
      'Parameter',
      'Symbol',
      'Estimate',
      'Unit',
      'SE',
      'CV_Percent',
      'CI95_Lower',
      'CI95_Upper',
      'Notes',
    ]);

    const clRow = parsed.rows.find((row) => row[0] === 'NCA' && row[3] === 'CL/F');
    expect(clRow).toBeDefined();
    expect(Number(clRow?.[4])).toBeCloseTo(nca.metrics.cl.display!, 4);
    expect(clRow?.[5]).toBe(nca.metrics.cl.unit);

    const aucInfRow = parsed.rows.find((row) => row[0] === 'NCA' && row[3] === 'AUC0-inf');
    expect(aucInfRow).toBeDefined();
    expect(Number(aucInfRow?.[4])).toBeCloseTo(nca.metrics.aucInf.display!, 4);
    expect(aucInfRow?.[5]).toBe(nca.metrics.aucInf.unit);
  });

  it('exports active Structural Model parameters with SE, %CV, 95% CI bounds, and units', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const modeling = identifyModels(profile);
    const activeCandidate = selectActiveModelCandidate(modeling, null);
    const nca = computeNca(profile, {
      inferredRoute: activeCandidate?.route ?? modeling.routeInference.resolvedRoute,
    });

    const csv = buildParametersCsv({ profile, nca, modeling, activeCandidate });
    const parsed = parseDelimitedTable(csv);

    const clRow = parsed.rows.find((row) => row[0] === 'Structural Model' && row[3] === 'CL');
    expect(clRow).toBeDefined();
    const expectedCl = activeCandidate?.parameters?.cl;
    expect(expectedCl?.display).not.toBeNull();
    expect(Number(clRow?.[4])).toBeCloseTo(expectedCl!.display!, 4);
    expect(clRow?.[5]).toBe(expectedCl!.unit);
    expect(clRow?.[6]).not.toBe('');
    expect(clRow?.[7]).not.toBe('');
    expect(clRow?.[8]).not.toBe('');
    expect(clRow?.[9]).not.toBe('');
  });

  it('RFC 4180 escapes commas, quotes, and newlines in metadata fields without breaking CSV columns', () => {
    const base = loadPresetProfile('1comp-iv-bolus');
    const profile = {
      ...base,
      subjectId: 'SUBJ, "Alpha"\nLine2',
    };
    const modeling = identifyModels(profile);
    const activeCandidate = selectActiveModelCandidate(modeling, null);
    const nca = computeNca(profile, {
      inferredRoute: activeCandidate?.route ?? modeling.routeInference.resolvedRoute,
    });

    const csv = buildParametersCsv({ profile, nca, modeling, activeCandidate });
    const parsed = parseDelimitedTable(csv);

    expect(parsed.rows.every((row) => row.length === parsed.headers.length)).toBe(true);
    const subjectRow = parsed.rows.find(
      (row) => row[0] === 'Profile' && row[2] === 'Subject ID',
    );
    expect(subjectRow?.[4]).toBe('SUBJ, "Alpha"\nLine2');
  });

  it('exports Michaelis–Menten Vmax, Km, and Vd parameters without fabricating linear CL or t1/2', () => {
    const profile = loadPresetProfile('1comp-michaelis-menten');
    const modeling = identifyModels(profile);
    const activeCandidate = selectActiveModelCandidate(modeling, null);
    const nca = computeNca(profile, {
      inferredRoute: activeCandidate?.route ?? modeling.routeInference.resolvedRoute,
    });

    const csv = buildParametersCsv({ profile, nca, modeling, activeCandidate });
    const parsed = parseDelimitedTable(csv);

    const mmRows = parsed.rows.filter((row) => row[0] === 'Structural Model');
    const symbols = mmRows.map((row) => row[3]);
    expect(symbols).toContain('Vmax');
    expect(symbols).toContain('Km');
    expect(symbols).toContain('Vd');
    expect(symbols).not.toContain('CL');
  });

  it('exports Multi-Dose Steady-State NCA metrics (AUC0-tau, Cavg, %PTF, Swing, CLss) instead of single-dose AUC0-inf', () => {
    const c0ss = (500 / 25) / (1 - Math.exp(-1.2));
    const profile = createBlankProfile({
      id: 'ss-csv',
      subjectId: 'SS-CSV-01',
      dosingMode: 'steady-state-interval',
      steadyStateInterval: 12,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: 500, route: 'iv-bolus' }],
      observations: [0, 0.5, 2, 4, 8, 12].map((t, idx) =>
        createObservation({
          id: `o-${idx + 1}`,
          time: t,
          concentration: t === 0 ? c0ss * Math.exp(-1.2) : c0ss * Math.exp(-0.1 * t),
        }),
      ),
    });
    const nca = computeNca(profile, { inferredRoute: 'iv-bolus' });
    const csv = buildParametersCsv({ profile, nca, modeling: null, activeCandidate: null });
    const parsed = parseDelimitedTable(csv);

    const ncaRows = parsed.rows.filter((row) => row[0] === 'NCA');
    const symbols = ncaRows.map((row) => row[3]);
    expect(symbols).toContain('AUC0-tau');
    expect(symbols).toContain('Cavg');
    expect(symbols).toContain('%PTF');
    expect(symbols).toContain('Swing');
    expect(symbols).toContain('CLss');
    expect(symbols).not.toContain('AUC0-inf');
  });

  function exportPresetCsv(presetId: Parameters<typeof loadPresetProfile>[0]) {
    const profile = loadPresetProfile(presetId);
    const modeling = identifyModels(profile);
    const activeCandidate = selectActiveModelCandidate(modeling, null);
    const nca = computeNca(profile, {
      inferredRoute: activeCandidate?.route ?? modeling.routeInference.resolvedRoute,
    });
    return parseDelimitedTable(buildParametersCsv({ profile, nca, modeling, activeCandidate }));
  }

  it('exports the Dosing Mode and every Dosing History event (time, amount, route) as Profile metadata', () => {
    const parsed = exportPresetCsv('multi-dose-oral');

    const modeRow = parsed.rows.find((row) => row[0] === 'Profile' && row[3] === 'dosingMode');
    expect(modeRow?.[4]).toBe('dosing-history');

    const eventRows = parsed.rows.filter((row) => row[0] === 'Dosing History');
    expect(eventRows.map((row) => [row[3], row[4], row[5]])).toEqual([
      ['D1', '600', 'mg'],
      ['D2', '300', 'mg'],
      ['D3', '300', 'mg'],
      ['D4', '300', 'mg'],
    ]);
    expect(eventRows.map((row) => row[10])).toEqual([
      expect.stringContaining('t=0 h'),
      expect.stringContaining('t=12 h'),
      expect.stringContaining('t=24 h'),
      expect.stringContaining('t=36 h'),
    ]);
  });

  it('exports the active Multi-Dose NCA interval as Profile metadata', () => {
    const parsed = exportPresetCsv('multi-dose-oral');

    const intervalRow = parsed.rows.find(
      (row) => row[0] === 'Profile' && row[2] === 'Active NCA Interval',
    );
    // The last well-sampled interval (D4, 36–48 h) is the automatic default
    expect(intervalRow?.[4]).toBe('D4');
    expect(intervalRow?.[10]).toContain('36-48 h');
  });

  it('exports the Steady-State Interval tau with its time unit', () => {
    const parsed = exportPresetCsv('steady-state-oral');

    const modeRow = parsed.rows.find((row) => row[0] === 'Profile' && row[3] === 'dosingMode');
    expect(modeRow?.[4]).toBe('steady-state-interval');
    const tauRow = parsed.rows.find((row) => row[0] === 'Profile' && row[3] === 'tau');
    expect(tauRow?.[4]).toBe('12');
    expect(tauRow?.[5]).toBe('h');
    expect(parsed.rows.some((row) => row[0] === 'Dosing History')).toBe(false);
  });

  it('exports extended 3-Compartment parameters (C, gamma, V3, Q3, k13, k31, Vd,gamma, t1/2,gamma)', () => {
    const parsed = exportPresetCsv('3comp-iv-bolus');

    const symbols = parsed.rows.filter((row) => row[0] === 'Structural Model').map((row) => row[3]);
    for (const symbol of ['C', 'γ', 'V₃', 'Q₃', 'k₁₃', 'k₃₁', 'Vd,γ', 't½,γ']) {
      expect(symbols).toContain(symbol);
    }
  });

  it('exports extended 2-Compartment Extravascular parameters (V2/F, Q/F)', () => {
    const parsed = exportPresetCsv('2comp-oral');

    const symbols = parsed.rows.filter((row) => row[0] === 'Structural Model').map((row) => row[3]);
    expect(symbols).toEqual(expect.arrayContaining(['V₂/F', 'Q/F', 'k₁₂', 'k₂₁']));
  });

  it('exports the fitted absorption lag time when the active model includes t_lag', () => {
    const parsed = exportPresetCsv('1comp-oral-tlag');

    const lagRow = parsed.rows.find(
      (row) => row[0] === 'Structural Model' && (row[2] ?? '').toLowerCase().includes('lag'),
    );
    expect(lagRow).toBeDefined();
    expect(Number(lagRow?.[4])).toBeGreaterThan(0);
    expect(lagRow?.[5]).toBe('h');
  });
});

import { describe, expect, it } from 'vitest';
import {
  computeNca,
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
});

import { describe, expect, it } from 'vitest';
import {
  buildProfileFromTable,
  evaluateProfileGate,
  extractSubjectIds,
  importProfile,
  isQuantifiableObservation,
  parseDelimitedTable,
} from '../index';

describe('Tabular CSV & Spreadsheet Paste Ingestion (Seam 1)', () => {
  it('parses messy comma-delimited CSV with UTF-8 BOM, CRLF, comment lines, quoted fields, units in headers, and BLQ tokens', () => {
    const messyCsv = [
      '\uFEFF# Clinical PK Study 104',
      '',
      'Subject_ID,"Time (min)","Plasma Conc (ng/mL)","Dose (mg)",Notes',
      '"PT, 01",0,BLQ,500,"pre-dose, baseline"',
      '"PT, 01",30,1850,500,"peak"',
      '"PT, 01",90,1120,500,""',
      '"PT, 01",240,420,500,""',
      '"PT, 01",480,<0.1,500,"below assay limit"',
      '',
    ].join('\r\n');

    const result = importProfile(messyCsv, { sourceName: 'study-104.csv' });

    expect(result.table.delimiter).toBe(',');
    expect(result.table.hasHeader).toBe(true);
    expect(result.table.suggestedMapping).toEqual({
      timeColumn: 1,
      concColumn: 2,
      idColumn: 0,
      doseColumn: 3,
    });
    expect(result.profile.subjectId).toBe('PT, 01');
    expect(result.profile.units).toEqual({
      time: 'min',
      concentration: 'ng/mL',
      dose: 'mg',
    });
    expect(result.profile.dosingEvents[0]?.amount).toBe(500);
    // Must never spoil Administration Route, T_inf, or F upfront
    expect(result.profile.dosingEvents[0]?.route).toBeUndefined();
    expect(result.profile.dosingEvents[0]?.infusionDuration).toBeUndefined();
    expect(result.profile.dosingEvents[0]?.bioavailability).toBeUndefined();

    expect(result.profile.observations).toHaveLength(5);
    expect(result.profile.observations[0]).toMatchObject({
      time: 0,
      concentration: 0,
      rawConcentration: 'BLQ',
      flags: { blq: true },
    });
    expect(isQuantifiableObservation(result.profile.observations[0]!)).toBe(false);
    expect(result.profile.observations[4]).toMatchObject({
      time: 480,
      concentration: 0,
      rawConcentration: '<0.1',
      flags: { blq: true },
    });
    expect(isQuantifiableObservation(result.profile.observations[4]!)).toBe(false);
    expect(evaluateProfileGate(result.profile).ready).toBe(true);
  });

  it('parses tab-delimited spreadsheet clipboard paste both with headers and headerless', () => {
    const headerlessPaste = '0.5\t18.4\n2\t11.2\n6\t4.1\n12\t<LLOQ\n';
    const result = importProfile(headerlessPaste, {
      fallbackUnits: { time: 'h', concentration: 'µg/mL', dose: 'mg' },
    });

    expect(result.table.delimiter).toBe('\t');
    expect(result.table.hasHeader).toBe(false);
    expect(result.table.headers).toEqual(['Column 1', 'Column 2']);
    expect(result.table.suggestedMapping).toEqual({
      timeColumn: 0,
      concColumn: 1,
      idColumn: null,
      doseColumn: null,
    });
    expect(result.profile.observations.map((o) => [o.time, o.concentration, o.flags.blq])).toEqual([
      [0.5, 18.4, false],
      [2, 11.2, false],
      [6, 4.1, false],
      [12, 0, true],
    ]);
  });

  it('supports arbitrary column headers with manual column-mapping overrides', () => {
    const arbitraryCsv = [
      'visit_code,elapsed_col,assay_col,alt_assay',
      'V1,1,100,25.0',
      'V2,3,90,14.5',
      'V3,6,80,7.2',
      'V4,12,70,2.8',
    ].join('\n');

    const parsed = parseDelimitedTable(arbitraryCsv);
    const built = buildProfileFromTable(parsed, {
      mapping: {
        timeColumn: 1,
        concColumn: 3,
        idColumn: null,
        doseColumn: null,
      },
      fallbackUnits: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    });

    expect(built.profile.observations.map((o) => [o.time, o.concentration])).toEqual([
      [1, 25.0],
      [3, 14.5],
      [6, 7.2],
      [12, 2.8],
    ]);
  });

  it('extracts unique Subject IDs from a multi-subject CSV and filters to one subject cleanly', () => {
    const multiSubjectCsv = [
      'ID,TIME,DV,AMT',
      'S01,0,.,320',
      'S01,0.5,6.2,.',
      'S01,2,10.5,.',
      'S01,6,7.1,.',
      'S01,12,3.4,.',
      'S02,0,0,400',
      'S02,1,12.8,.',
      'S02,4,8.9,.',
      'S02,8,5.0,.',
      'S02,24,BLQ,.',
    ].join('\n');

    const parsed = parseDelimitedTable(multiSubjectCsv);
    const subjects = extractSubjectIds(parsed, parsed.suggestedMapping.idColumn);

    expect(subjects).toEqual([
      { id: 'S01', rowCount: 5 },
      { id: 'S02', rowCount: 5 },
    ]);

    const s01 = buildProfileFromTable(parsed, {
      mapping: parsed.suggestedMapping,
      selectedSubjectId: 'S01',
      fallbackUnits: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    });
    expect(s01.selectedSubjectId).toBe('S01');
    expect(s01.profile.subjectId).toBe('S01');
    expect(s01.profile.dosingEvents[0]?.amount).toBe(320);
    // NONMEM dosing record (time=0, DV='.', AMT=320) supplies dose without emitting an empty observation
    expect(s01.profile.observations.map((o) => [o.time, o.concentration])).toEqual([
      [0.5, 6.2],
      [2, 10.5],
      [6, 7.1],
      [12, 3.4],
    ]);

    const s02 = buildProfileFromTable(parsed, {
      mapping: parsed.suggestedMapping,
      selectedSubjectId: 'S02',
      fallbackUnits: { time: 'h', concentration: 'mg/L', dose: 'mg' },
    });
    expect(s02.selectedSubjectId).toBe('S02');
    expect(s02.profile.subjectId).toBe('S02');
    expect(s02.profile.dosingEvents[0]?.amount).toBe(400);
    expect(s02.profile.observations.map((o) => [o.time, o.flags.blq])).toEqual([
      [0, true],
      [1, false],
      [4, false],
      [8, false],
      [24, true],
    ]);
  });

  it('skips malformed or negative-time rows safely with auditable warnings instead of crashing', () => {
    const raggedCsv = [
      'time,conc',
      'bad_time,12.0',
      '-1,10.0',
      '0.5,14.2',
      '2,9.8',
      '6,4.5',
      '8,not_a_number',
    ].join('\n');

    const result = importProfile(raggedCsv);

    expect(result.profile.observations.map((o) => [o.time, o.concentration])).toEqual([
      [0.5, 14.2],
      [2, 9.8],
      [6, 4.5],
    ]);
    expect(result.skippedRowCount).toBe(3);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('flags missing post-dose concentrations even when Dose is repeated on every row, and preserves headerless rows with missing tokens', () => {
    const repeatedDoseCsv = [
      'time,conc,dose',
      '0.5,18.0,500',
      '2,NA,500',
      '4,9.5,500',
      '8,4.2,500',
    ].join('\n');

    const repeatedResult = importProfile(repeatedDoseCsv);
    expect(repeatedResult.profile.dosingEvents[0]?.amount).toBe(500);
    expect(repeatedResult.profile.observations.map((o) => o.time)).toEqual([0.5, 4, 8]);
    expect(repeatedResult.skippedRowCount).toBe(1);
    expect(repeatedResult.warnings[0]).toMatch(/missing concentration/i);

    const headerlessWithMissing = '0\tNA\n1\t14.0\n2\t9.0\n6\t3.5\n';
    const headerlessResult = importProfile(headerlessWithMissing);
    expect(headerlessResult.table.hasHeader).toBe(false);
    expect(headerlessResult.skippedRowCount).toBe(1);
    expect(headerlessResult.profile.observations.map((o) => [o.time, o.concentration])).toEqual([
      [1, 14],
      [2, 9],
      [6, 3.5],
    ]);
  });

  it('parses a CSV with quoted multi-line cells (LF and CRLF) as a single row per record', () => {
    const multilineCsv = [
      'ID,Time (h),Conc (mg/L),Notes',
      '"PT-01",0.5,18.4,"line 1\nline 2 with ""quoted"" text, and comma"',
      '"PT-01",2,11.2,"# not a comment\r\nbecause inside quotes"',
      '"PT-01",6,4.1,"single line"',
    ].join('\r\n');

    const result = importProfile(multilineCsv);

    expect(result.table.rows).toHaveLength(3);
    expect(result.table.rows[0]?.[3]).toBe('line 1\nline 2 with "quoted" text, and comma');
    expect(result.table.rows[1]?.[3]).toBe('# not a comment\nbecause inside quotes');
    expect(result.skippedRowCount).toBe(0);
    expect(result.profile.observations.map((o) => [o.time, o.concentration])).toEqual([
      [0.5, 18.4],
      [2, 11.2],
      [6, 4.1],
    ]);
  });

  it('ignores delimiters inside quoted fields during delimiter detection and cell splitting', () => {
    const quotedDelimiterCsv = [
      'ID,Time (h),Conc (mg/L),Notes',
      '"SUBJ-1",0.5,20.0,"a\tb\tc;d;e"',
      '"SUBJ-1",2,12.0,"x\ty\tz;w;q"',
      '"SUBJ-1",6,5.0,"m\tn\to;p;r"',
    ].join('\n');

    const result = importProfile(quotedDelimiterCsv);

    expect(result.table.delimiter).toBe(',');
    expect(result.table.rows).toHaveLength(3);
    expect(result.table.rows[0]?.[3]).toBe('a\tb\tc;d;e');
    expect(result.profile.observations).toHaveLength(3);
  });

  it('does not crash or mis-score headers that match Object.prototype property names', () => {
    const csv = ['constructor,toString,time,conc', 'x,y,1,20', 'x,y,2,10', 'x,y,4,5'].join('\n');
    const result = importProfile(csv);

    expect(result.table.suggestedMapping).toEqual({
      timeColumn: 2,
      concColumn: 3,
      idColumn: null,
      doseColumn: null,
    });
    expect(result.profile.observations).toHaveLength(3);
  });

  it('imports multi-row NONMEM AMT/DOSE schedules into Dosing History cleanly (both dosing-only rows and simultaneous trough rows)', () => {
    const nonmemCsv = [
      'ID,TIME (h),DV (mg/L),AMT (mg),TINF (h)',
      'S01,0,.,1000,1',
      'S01,1,24.0,.,.',
      'S01,6,11.5,.,.',
      'S01,12,4.2,500,1',
      'S01,13,18.4,.,.',
      'S01,24,.,500,1',
      'S01,24,5.1,.,.',
      'S01,25,19.2,.,.',
    ].join('\n');

    const result = importProfile(nonmemCsv);

    expect(result.skippedRowCount).toBe(0);
    expect(result.warnings).toEqual([]);
    expect(result.profile.dosingMode).toBe('dosing-history');
    expect(result.profile.dosingEvents.map((e) => [e.time, e.amount, e.infusionDuration])).toEqual([
      [0, 1000, 1],
      [12, 500, 1],
      [24, 500, 1],
    ]);
    expect(result.profile.observations.map((o) => [o.time, o.concentration])).toEqual([
      [1, 24.0],
      [6, 11.5],
      [12, 4.2],
      [13, 18.4],
      [24, 5.1],
      [25, 19.2],
    ]);
    expect(evaluateProfileGate(result.profile).ready).toBe(true);
  });

  it('expands NONMEM II and ADDL columns (including loading + maintenance schedules) into sorted Dosing History events', () => {
    const addlCsv = [
      'ID,TIME,DV,AMT,II,ADDL',
      'MD1,0,.,1000,.,.',
      'MD1,2,18.5,.,.,.',
      'MD1,12,.,500,12,2',
      'MD1,14,16.2,.,.,.',
      'MD1,26,17.4,.,.,.',
      'MD1,38,18.0,.,.,.',
    ].join('\n');

    const result = importProfile(addlCsv);

    expect(result.skippedRowCount).toBe(0);
    expect(result.profile.dosingMode).toBe('dosing-history');
    expect(result.profile.dosingEvents.map((e) => [e.time, e.amount])).toEqual([
      [0, 1000],
      [12, 500],
      [24, 500],
      [36, 500],
    ]);
    expect(result.profile.observations).toHaveLength(4);
    expect(evaluateProfileGate(result.profile).ready).toBe(true);
  });

  it('detects NONMEM SS and II columns and imports into Steady-State Interval mode with tau', () => {
    const ssCsv = [
      'ID,TIME (h),DV (µg/mL),AMT (mg),II (h),SS',
      'SS01,0,4.5,500,12,1',
      'SS01,1,16.2,.,.,.',
      'SS01,4,11.4,.,.,.',
      'SS01,8,7.1,.,.,.',
      'SS01,12,4.5,.,.,.',
    ].join('\n');

    const result = importProfile(ssCsv);

    expect(result.skippedRowCount).toBe(0);
    expect(result.warnings).toEqual([]);
    expect(result.profile.dosingMode).toBe('steady-state-interval');
    expect(result.profile.steadyStateInterval).toBe(12);
    expect(result.profile.dosingEvents).toEqual([{ id: 'dose-1', time: 0, amount: 500 }]);
    expect(result.profile.observations.map((o) => [o.time, o.concentration])).toEqual([
      [0, 4.5],
      [1, 16.2],
      [4, 11.4],
      [8, 7.1],
      [12, 4.5],
    ]);
    expect(evaluateProfileGate(result.profile).ready).toBe(true);
  });

  it('normalizes NONMEM SS=1 tables recorded at nonzero study time (e.g. Day 5 t=96..108) onto [0, tau]', () => {
    const day5SsCsv = [
      'ID,TIME (h),DV (mg/L),AMT (mg),II (h),SS',
      'SS05,96,4.5,500,12,1',
      'SS05,98,16.2,.,.,.',
      'SS05,102,9.8,.,.,.',
      'SS05,108,4.5,.,.,.',
    ].join('\n');

    const result = importProfile(day5SsCsv);

    expect(result.profile.dosingMode).toBe('steady-state-interval');
    expect(result.profile.steadyStateInterval).toBe(12);
    expect(result.profile.dosingEvents).toEqual([{ id: 'dose-1', time: 0, amount: 500 }]);
    expect(result.profile.observations.map((o) => [o.time, o.concentration])).toEqual([
      [0, 4.5],
      [2, 16.2],
      [6, 9.8],
      [12, 4.5],
    ]);
    expect(result.warnings[0]).toMatch(/subtracting dose time t=96/i);
    expect(evaluateProfileGate(result.profile).ready).toBe(true);
  });

  it('handles quoted headers, quoted numeric cells, and embedded commas/newlines on NONMEM multi-dose dosing rows', () => {
    const quotedNonmemCsv = [
      '"ID","TIME (h)","DV (mg/L)","AMT (mg)","II (h)","ADDL","Notes"',
      '"PT, 7","0",".","500","12","2","loading note, ""q12h""\nsecond line"',
      '"PT, 7","2","14.2",".",".",".","peak 1, post-dose"',
      '"PT, 7","12","3.8",".",".",".","trough, pre-D2"',
      '"PT, 7","26","16.1",".",".",".","peak 3"',
    ].join('\r\n');

    const result = importProfile(quotedNonmemCsv);

    expect(result.skippedRowCount).toBe(0);
    expect(result.profile.subjectId).toBe('PT, 7');
    expect(result.profile.dosingMode).toBe('dosing-history');
    expect(result.profile.dosingEvents.map((e) => [e.time, e.amount])).toEqual([
      [0, 500],
      [12, 500],
      [24, 500],
    ]);
    expect(result.profile.observations.map((o) => [o.time, o.concentration])).toEqual([
      [2, 14.2],
      [12, 3.8],
      [26, 16.1],
    ]);
    expect(evaluateProfileGate(result.profile).ready).toBe(true);
  });
});

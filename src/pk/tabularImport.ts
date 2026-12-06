import { createBlankProfile, createObservation, parseConcentrationInput } from './profile';
import {
  DEFAULT_BLQ_POLICY,
  DEFAULT_TRAPEZOIDAL_RULE,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type ConcentrationUnit,
  type DoseUnit,
  type Observation,
  type ProfileUnits,
  type TimeUnit,
  type TrapezoidalRule,
} from './types';

export type TabularDelimiter = ',' | '\t' | ';';

export interface TabularColumnMapping {
  readonly timeColumn: number | null;
  readonly concColumn: number | null;
  readonly idColumn: number | null;
  readonly doseColumn: number | null;
}

export interface ParsedTabularData {
  readonly sourceName?: string;
  readonly delimiter: TabularDelimiter;
  readonly hasHeader: boolean;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly suggestedMapping: TabularColumnMapping;
}

export interface SubjectOption {
  readonly id: string;
  readonly rowCount: number;
}

export interface BaseTabularImportOptions {
  readonly selectedSubjectId?: string | null;
  readonly fallbackUnits?: ProfileUnits;
  readonly fallbackSubjectId?: string;
  readonly fallbackDose?: number | null;
  readonly blqPolicy?: BlqPolicy;
  readonly trapezoidalRule?: TrapezoidalRule;
  readonly label?: string;
}

export interface BuildProfileFromTableOptions extends BaseTabularImportOptions {
  readonly mapping: TabularColumnMapping;
}

export interface TabularImportResult {
  readonly table: ParsedTabularData;
  readonly profile: ConcentrationTimeProfile;
  readonly availableSubjects: readonly SubjectOption[];
  readonly selectedSubjectId: string | null;
  readonly importedRowCount: number;
  readonly skippedRowCount: number;
  readonly warnings: readonly string[];
}

export interface ImportProfileOptions extends BaseTabularImportOptions {
  readonly sourceName?: string;
  readonly mapping?: Partial<TabularColumnMapping>;
}

const DEFAULT_FALLBACK_UNITS: ProfileUnits = {
  time: 'h',
  concentration: 'mg/L',
  dose: 'mg',
};

const MISSING_CELL_TOKENS = new Set(['', '.', 'na', 'n/a', 'nan', 'null', '-', '--']);

function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

function isCommentLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith('#') || trimmed.startsWith('//');
}

function isMissingCell(cell: string): boolean {
  return MISSING_CELL_TOKENS.has(cell.trim().toLowerCase());
}

function splitDelimitedLine(line: string, delimiter: TabularDelimiter): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  cells.push(current.trim());
  return cells;
}

function detectDelimiter(lines: readonly string[]): TabularDelimiter {
  const sample = lines.slice(0, 10);
  const candidates: readonly TabularDelimiter[] = ['\t', ',', ';'];

  let bestDelimiter: TabularDelimiter = ',';
  let bestScore = -1;

  for (const candidate of candidates) {
    const counts = sample.map((line) => splitDelimitedLine(line, candidate).length - 1);
    const nonZeroLines = counts.filter((c) => c > 0);
    if (nonZeroLines.length === 0) {
      continue;
    }
    const minCount = Math.min(...nonZeroLines);
    const maxCount = Math.max(...nonZeroLines);
    const consistencyBonus = minCount === maxCount ? 10 : 0;
    const totalCount = nonZeroLines.reduce((sum, c) => sum + c, 0);
    // Slight tie-breaker in favor of tab when Excel/Sheets paste includes tabs
    const tabBonus = candidate === '\t' ? 2 : 0;
    const score = nonZeroLines.length * 100 + totalCount + consistencyBonus + tabBonus;
    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = candidate;
    }
  }

  return bestDelimiter;
}

function isNumericOrBlqCell(cell: string): boolean {
  const trimmed = cell.trim();
  if (trimmed === '') {
    return false;
  }
  const num = Number(trimmed);
  if (Number.isFinite(num)) {
    return true;
  }
  return parseConcentrationInput(trimmed).blq;
}

function detectHasHeader(firstRow: readonly string[], hasMoreRows: boolean): boolean {
  if (firstRow.length === 0) {
    return false;
  }
  const nonEmpty = firstRow.filter((cell) => cell.trim() !== '');
  if (nonEmpty.length === 0) {
    return false;
  }
  const hasAnyNumericOrBlq = nonEmpty.some(isNumericOrBlqCell);
  const allDataOrMissing = nonEmpty.every(
    (cell) => isNumericOrBlqCell(cell) || isMissingCell(cell),
  );
  // If row 0 contains numeric/BLQ data (with optional missing tokens like '.' or 'NA') and no text headers, treat as headerless
  if (hasAnyNumericOrBlq && allDataOrMissing) {
    return false;
  }
  return hasMoreRows || !allDataOrMissing;
}

function normalizeHeaderToken(header: string): string {
  return header
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function scoreTimeHeader(rawHeader: string): number {
  const norm = normalizeHeaderToken(rawHeader);
  if (norm === 'time' || norm === 't') return 100;
  if (
    norm === 'time_h' ||
    norm === 'time_hr' ||
    norm === 'time_hrs' ||
    norm === 'time_min' ||
    norm === 'time_day' ||
    norm === 'tad' ||
    norm === 'ntim' ||
    norm === 'atim' ||
    norm === 'actual_time' ||
    norm === 'nominal_time' ||
    norm === 'elapsed_time'
  ) {
    return 95;
  }
  if (norm.startsWith('time_') || norm.endsWith('_time')) return 85;
  if (norm === 'hr' || norm === 'hrs' || norm === 'hour' || norm === 'hours' || norm === 'min') {
    return 70;
  }
  return 0;
}

function scoreConcHeader(rawHeader: string): number {
  const norm = normalizeHeaderToken(rawHeader);
  if (
    norm === 'conc' ||
    norm === 'concentration' ||
    norm === 'dv' ||
    norm === 'cp' ||
    norm === 'c'
  ) {
    return 100;
  }
  if (
    norm.includes('conc') ||
    norm === 'plasma_level' ||
    norm === 'drug_level' ||
    norm === 'measured' ||
    norm === 'assay'
  ) {
    return 90;
  }
  if (norm === 'obs' || norm === 'result' || norm === 'level' || norm === 'value') {
    return 65;
  }
  return 0;
}

function scoreIdHeader(rawHeader: string): number {
  const norm = normalizeHeaderToken(rawHeader);
  if (
    norm === 'id' ||
    norm === 'subject_id' ||
    norm === 'subjid' ||
    norm === 'usubjid' ||
    norm === 'subject' ||
    norm === 'patient_id' ||
    norm === 'patient' ||
    norm === 'ptid'
  ) {
    return 100;
  }
  if (norm === 'subj' || norm === 'participant' || norm === 'animal' || norm.endsWith('_id')) {
    return 80;
  }
  return 0;
}

function scoreDoseHeader(rawHeader: string): number {
  const norm = normalizeHeaderToken(rawHeader);
  if (norm === 'dose' || norm === 'amt' || norm === 'amount') {
    return 100;
  }
  if (norm.startsWith('dose_') || norm.endsWith('_dose') || norm === 'administered_dose') {
    return 90;
  }
  return 0;
}

function detectTimeUnitFromHeader(header: string): TimeUnit | undefined {
  const lower = header.toLowerCase();
  if (/\b(min|mins|minute|minutes)\b/.test(lower) || /_min$/.test(lower)) {
    return 'min';
  }
  if (/\b(day|days|d)\b/.test(lower) || /_day$/.test(lower)) {
    return 'day';
  }
  if (/\b(h|hr|hrs|hour|hours)\b/.test(lower) || /_(h|hr|hrs)$/.test(lower)) {
    return 'h';
  }
  return undefined;
}

function detectConcentrationUnitFromHeader(header: string): ConcentrationUnit | undefined {
  const normalized = header.toLowerCase().replace(/\s+/g, '');
  if (normalized.includes('ng/ml') || normalized.includes('ng_ml')) return 'ng/mL';
  if (
    normalized.includes('µg/ml') ||
    normalized.includes('μg/ml') ||
    normalized.includes('ug/ml') ||
    normalized.includes('mcg/ml') ||
    normalized.includes('ug_ml') ||
    normalized.includes('mcg_ml')
  ) {
    return 'µg/mL';
  }
  if (
    normalized.includes('µg/l') ||
    normalized.includes('μg/l') ||
    normalized.includes('ug/l') ||
    normalized.includes('mcg/l') ||
    normalized.includes('ug_l')
  ) {
    return 'µg/L';
  }
  if (normalized.includes('mg/l') || normalized.includes('mg_l')) return 'mg/L';
  if (normalized.includes('nmol/l') || normalized.includes('nmol_l')) {
    return 'nmol/L';
  }
  return undefined;
}

function detectDoseUnitFromHeader(header: string): DoseUnit | undefined {
  const normalized = header.toLowerCase().replace(/\s+/g, '');
  if (normalized.includes('mg/kg') || normalized.includes('mg_kg')) return 'mg/kg';
  if (
    normalized.includes('µg/kg') ||
    normalized.includes('μg/kg') ||
    normalized.includes('ug/kg') ||
    normalized.includes('mcg/kg') ||
    normalized.includes('ug_kg')
  ) {
    return 'µg/kg';
  }
  if (/\((?:µg|μg|ug|mcg)\)/.test(normalized) || /_(?:µg|μg|ug|mcg)$/.test(normalized)) {
    return 'µg';
  }
  if (/\(mg\)/.test(normalized) || /_mg$/.test(normalized)) {
    return 'mg';
  }
  if (/\(g\)/.test(normalized) || /_g$/.test(normalized)) {
    return 'g';
  }
  return undefined;
}

function resolveUnitsForMapping(
  table: ParsedTabularData,
  mapping: TabularColumnMapping,
  fallbackUnits: ProfileUnits,
): ProfileUnits {
  if (!table.hasHeader) {
    return fallbackUnits;
  }
  return {
    time:
      mapping.timeColumn !== null
        ? (detectTimeUnitFromHeader(table.headers[mapping.timeColumn]!) ?? fallbackUnits.time)
        : fallbackUnits.time,
    concentration:
      mapping.concColumn !== null
        ? (detectConcentrationUnitFromHeader(table.headers[mapping.concColumn]!) ??
          fallbackUnits.concentration)
        : fallbackUnits.concentration,
    dose:
      mapping.doseColumn !== null
        ? (detectDoseUnitFromHeader(table.headers[mapping.doseColumn]!) ?? fallbackUnits.dose)
        : fallbackUnits.dose,
  };
}

function columnLooksNumeric(rows: readonly (readonly string[])[], colIdx: number): boolean {
  let validCount = 0;
  let totalNonEmpty = 0;
  for (const row of rows.slice(0, 20)) {
    const cell = (row[colIdx] ?? '').trim();
    if (isMissingCell(cell)) {
      continue;
    }
    totalNonEmpty += 1;
    if (isNumericOrBlqCell(cell)) {
      validCount += 1;
    }
  }
  return totalNonEmpty > 0 && validCount / totalNonEmpty >= 0.7;
}

function pickBestColumn(
  headers: readonly string[],
  scorer: (header: string) => number,
  used: ReadonlySet<number>,
): number | null {
  let bestIdx: number | null = null;
  let bestScore = 0;
  for (let i = 0; i < headers.length; i += 1) {
    if (used.has(i)) continue;
    const score = scorer(headers[i]!);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function suggestMapping(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  hasHeader: boolean,
): TabularColumnMapping {
  if (!hasHeader) {
    return {
      timeColumn: headers.length >= 1 ? 0 : null,
      concColumn: headers.length >= 2 ? 1 : null,
      idColumn: null,
      doseColumn: null,
    };
  }

  const used = new Set<number>();
  let timeColumn = pickBestColumn(headers, scoreTimeHeader, used);
  if (timeColumn !== null) used.add(timeColumn);

  let concColumn = pickBestColumn(headers, scoreConcHeader, used);
  if (concColumn !== null) used.add(concColumn);

  const idColumn = pickBestColumn(headers, scoreIdHeader, used);
  if (idColumn !== null) used.add(idColumn);

  const doseColumn = pickBestColumn(headers, scoreDoseHeader, used);
  if (doseColumn !== null) used.add(doseColumn);

  // Fallback for arbitrary unknown headers: assign first available numeric columns
  const numericCandidates = headers
    .map((_, idx) => idx)
    .filter((idx) => !used.has(idx) && columnLooksNumeric(rows, idx));

  if (timeColumn === null && numericCandidates.length > 0) {
    timeColumn = numericCandidates.shift()!;
    used.add(timeColumn);
  }
  if (concColumn === null && numericCandidates.length > 0) {
    concColumn = numericCandidates.shift()!;
    used.add(concColumn);
  }

  return {
    timeColumn,
    concColumn,
    idColumn,
    doseColumn,
  };
}

export function parseDelimitedTable(rawText: string, sourceName?: string): ParsedTabularData {
  const cleaned = stripBom(rawText).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = cleaned
    .split('\n')
    .filter((line) => line.trim() !== '' && !isCommentLine(line));

  if (rawLines.length === 0) {
    return {
      ...(sourceName !== undefined ? { sourceName } : {}),
      delimiter: ',',
      hasHeader: false,
      headers: [],
      rows: [],
      suggestedMapping: {
        timeColumn: null,
        concColumn: null,
        idColumn: null,
        doseColumn: null,
      },
    };
  }

  const delimiter = detectDelimiter(rawLines);
  const parsedLines = rawLines.map((line) => splitDelimitedLine(line, delimiter));
  const maxCols = parsedLines.reduce((max, row) => Math.max(max, row.length), 0);
  const padded = parsedLines.map((row) =>
    row.length < maxCols ? [...row, ...Array<string>(maxCols - row.length).fill('')] : row,
  );

  const hasHeader = detectHasHeader(padded[0]!, padded.length > 1);
  const headers = hasHeader
    ? padded[0]!.map((cell, idx) => (cell.trim() !== '' ? cell.trim() : `Column ${idx + 1}`))
    : Array.from({ length: maxCols }, (_, idx) => `Column ${idx + 1}`);
  const rows = hasHeader ? padded.slice(1) : padded;
  const mapping = suggestMapping(headers, rows, hasHeader);

  return {
    ...(sourceName !== undefined ? { sourceName } : {}),
    delimiter,
    hasHeader,
    headers,
    rows,
    suggestedMapping: mapping,
  };
}

export function extractSubjectIds(
  table: ParsedTabularData,
  idColumn: number | null,
): readonly SubjectOption[] {
  if (idColumn === null || idColumn < 0 || idColumn >= table.headers.length) {
    return [];
  }

  const counts = new Map<string, number>();
  for (const row of table.rows) {
    const rawId = (row[idColumn] ?? '').trim();
    if (isMissingCell(rawId)) {
      continue;
    }
    counts.set(rawId, (counts.get(rawId) ?? 0) + 1);
  }

  return Array.from(counts.entries()).map(([id, rowCount]) => ({ id, rowCount }));
}

function parseOptionalPositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (isMissingCell(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function buildProfileFromTable(
  table: ParsedTabularData,
  options: BuildProfileFromTableOptions,
): TabularImportResult {
  const { mapping } = options;
  const warnings: string[] = [];
  const availableSubjects = extractSubjectIds(table, mapping.idColumn);

  const selectedSubjectId =
    mapping.idColumn !== null && availableSubjects.length > 0
      ? options.selectedSubjectId &&
        availableSubjects.some((subject) => subject.id === options.selectedSubjectId)
        ? options.selectedSubjectId
        : availableSubjects[0]!.id
      : null;

  const filteredRows =
    mapping.idColumn !== null && selectedSubjectId !== null
      ? table.rows.filter((row) => (row[mapping.idColumn!] ?? '').trim() === selectedSubjectId)
      : table.rows;

  const observations: Observation[] = [];
  let detectedDose: number | null = null;
  let consumedDosingRecord = false;
  let skippedRowCount = 0;

  if (mapping.timeColumn === null || mapping.concColumn === null) {
    warnings.push('Map both a Time column and a Concentration column to import Observations.');
  } else {
    filteredRows.forEach((row, idx) => {
      const rowLabel = `Row ${idx + 1}`;
      const rawDose = mapping.doseColumn !== null ? (row[mapping.doseColumn] ?? '') : '';
      const parsedRowDose = parseOptionalPositiveNumber(rawDose);
      if (parsedRowDose !== null && detectedDose === null) {
        detectedDose = parsedRowDose;
      }

      const rawTime = (row[mapping.timeColumn!] ?? '').trim();
      const rawConc = (row[mapping.concColumn!] ?? '').trim();

      if (isMissingCell(rawTime)) {
        skippedRowCount += 1;
        warnings.push(`${rowLabel}: skipped missing time value.`);
        return;
      }

      const parsedTime = Number(rawTime);
      if (!Number.isFinite(parsedTime) || parsedTime < 0) {
        skippedRowCount += 1;
        warnings.push(`${rowLabel}: skipped invalid time "${rawTime}".`);
        return;
      }

      // Single NONMEM-style dosing record at t=0 (AMT > 0, missing DV): capture dose without flagging as corrupt
      if (
        parsedTime === 0 &&
        parsedRowDose !== null &&
        !consumedDosingRecord &&
        isMissingCell(rawConc)
      ) {
        consumedDosingRecord = true;
        return;
      }

      if (isMissingCell(rawConc)) {
        skippedRowCount += 1;
        warnings.push(`${rowLabel}: skipped missing concentration at t=${rawTime}.`);
        return;
      }

      const parsedConc = parseConcentrationInput(rawConc);
      if (parsedConc.concentration === null && !parsedConc.blq) {
        skippedRowCount += 1;
        warnings.push(`${rowLabel}: skipped unparseable concentration "${rawConc}".`);
        return;
      }

      observations.push(
        createObservation({
          id: `obs-${observations.length + 1}`,
          time: parsedTime,
          concentration: parsedConc.concentration,
          rawConcentration: parsedConc.rawConcentration,
          blq: parsedConc.blq,
        }),
      );
    });
  }

  const resolvedUnits = resolveUnitsForMapping(
    table,
    mapping,
    options.fallbackUnits ?? DEFAULT_FALLBACK_UNITS,
  );

  const finalDose = detectedDose ?? options.fallbackDose ?? null;
  const subjectId = selectedSubjectId ?? options.fallbackSubjectId ?? 'SUBJ-01';

  const profile = createBlankProfile({
    subjectId,
    ...(options.label !== undefined
      ? { label: options.label }
      : table.sourceName !== undefined
        ? { label: table.sourceName }
        : {}),
    units: resolvedUnits,
    blqPolicy: options.blqPolicy ?? DEFAULT_BLQ_POLICY,
    trapezoidalRule: options.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE,
    dosingEvents: [{ id: 'dose-1', time: 0, amount: finalDose }],
    observations,
  });

  return {
    table,
    profile,
    availableSubjects,
    selectedSubjectId,
    importedRowCount: observations.length,
    skippedRowCount,
    warnings,
  };
}

export function importProfile(
  rawText: string,
  options?: ImportProfileOptions,
): TabularImportResult {
  const { sourceName, mapping: mappingOverrides, ...restOptions } = options ?? {};
  const table = parseDelimitedTable(rawText, sourceName);
  const mapping: TabularColumnMapping = {
    timeColumn: mappingOverrides?.timeColumn ?? table.suggestedMapping.timeColumn,
    concColumn: mappingOverrides?.concColumn ?? table.suggestedMapping.concColumn,
    idColumn:
      mappingOverrides?.idColumn !== undefined
        ? mappingOverrides.idColumn
        : table.suggestedMapping.idColumn,
    doseColumn:
      mappingOverrides?.doseColumn !== undefined
        ? mappingOverrides.doseColumn
        : table.suggestedMapping.doseColumn,
  };

  return buildProfileFromTable(table, {
    ...restOptions,
    mapping,
  });
}

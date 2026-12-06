import { createBlankProfile, createObservation, parseConcentrationInput } from './profile';
import {
  DEFAULT_BLQ_POLICY,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type ConcentrationUnit,
  type DoseUnit,
  type Observation,
  type ProfileUnits,
  type TimeUnit,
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
  readonly detectedUnits: Partial<ProfileUnits>;
}

export interface SubjectOption {
  readonly id: string;
  readonly rowCount: number;
}

export interface BuildProfileFromTableOptions {
  readonly mapping: TabularColumnMapping;
  readonly selectedSubjectId?: string | null;
  readonly fallbackUnits?: ProfileUnits;
  readonly fallbackSubjectId?: string;
  readonly fallbackDose?: number | null;
  readonly blqPolicy?: BlqPolicy;
  readonly label?: string;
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

export interface ImportProfileOptions {
  readonly sourceName?: string;
  readonly mapping?: Partial<TabularColumnMapping>;
  readonly selectedSubjectId?: string | null;
  readonly fallbackUnits?: ProfileUnits;
  readonly fallbackSubjectId?: string;
  readonly fallbackDose?: number | null;
  readonly blqPolicy?: BlqPolicy;
  readonly label?: string;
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

function countUnquotedDelimiters(line: string, delimiter: TabularDelimiter): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === delimiter && !inQuotes) {
      count += 1;
    }
  }
  return count;
}

function detectDelimiter(lines: readonly string[]): TabularDelimiter {
  const sample = lines.slice(0, 10);
  const candidates: readonly TabularDelimiter[] = ['\t', ',', ';'];

  let bestDelimiter: TabularDelimiter = ',';
  let bestScore = -1;

  for (const candidate of candidates) {
    const counts = sample.map((line) => countUnquotedDelimiters(line, candidate));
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

function isDataLikeCell(cell: string): boolean {
  const trimmed = cell.trim();
  if (trimmed === '') {
    return true;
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
  // If every non-empty cell looks numeric or BLQ, treat row 0 as data (headerless paste)
  const allDataLike = nonEmpty.every(isDataLikeCell);
  if (allDataLike) {
    return false;
  }
  // If there is at least one text label, treat row 0 as header when data follows (or single-row header)
  return hasMoreRows || !allDataLike;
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
  if (normalized.includes('nmol/l') || normalized.includes('nmol_l') || normalized.includes('nm')) {
    if (normalized.includes('nmol/l') || normalized.includes('nmol_l')) {
      return 'nmol/L';
    }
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
  if (
    /\((?:µg|μg|ug|mcg)\)/.test(normalized) ||
    /_(?:µg|μg|ug|mcg)$/.test(normalized)
  ) {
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

function columnLooksNumeric(rows: readonly (readonly string[])[], colIdx: number): boolean {
  let validCount = 0;
  let totalNonEmpty = 0;
  for (const row of rows.slice(0, 20)) {
    const cell = (row[colIdx] ?? '').trim();
    if (cell === '' || MISSING_CELL_TOKENS.has(cell.toLowerCase())) {
      continue;
    }
    totalNonEmpty += 1;
    if (isDataLikeCell(cell)) {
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
      detectedUnits: {},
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

  const detectedUnits: {
    time?: TimeUnit;
    concentration?: ConcentrationUnit;
    dose?: DoseUnit;
  } = {};

  if (hasHeader) {
    if (mapping.timeColumn !== null) {
      const unit = detectTimeUnitFromHeader(headers[mapping.timeColumn]!);
      if (unit) detectedUnits.time = unit;
    }
    if (mapping.concColumn !== null) {
      const unit = detectConcentrationUnitFromHeader(headers[mapping.concColumn]!);
      if (unit) detectedUnits.concentration = unit;
    }
    if (mapping.doseColumn !== null) {
      const unit = detectDoseUnitFromHeader(headers[mapping.doseColumn]!);
      if (unit) detectedUnits.dose = unit;
    }
  }

  return {
    ...(sourceName !== undefined ? { sourceName } : {}),
    delimiter,
    hasHeader,
    headers,
    rows,
    suggestedMapping: mapping,
    detectedUnits,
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
    if (rawId === '' || MISSING_CELL_TOKENS.has(rawId.toLowerCase())) {
      continue;
    }
    counts.set(rawId, (counts.get(rawId) ?? 0) + 1);
  }

  return Array.from(counts.entries()).map(([id, rowCount]) => ({ id, rowCount }));
}

function parseOptionalPositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '' || MISSING_CELL_TOKENS.has(trimmed.toLowerCase())) {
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

      // Classic NONMEM dosing event row (e.g. TIME=0, DV='.' or empty, AMT=320): capture dose without failing
      if (
        parsedRowDose !== null &&
        (rawConc === '' || MISSING_CELL_TOKENS.has(rawConc.toLowerCase()))
      ) {
        return;
      }

      if (rawTime === '' || MISSING_CELL_TOKENS.has(rawTime.toLowerCase())) {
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

      if (rawConc === '' || MISSING_CELL_TOKENS.has(rawConc.toLowerCase())) {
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

  const baseUnits = options.fallbackUnits ?? DEFAULT_FALLBACK_UNITS;
  const resolvedUnits: ProfileUnits = {
    time:
      mapping.timeColumn !== null && table.hasHeader
        ? (detectTimeUnitFromHeader(table.headers[mapping.timeColumn]!) ?? baseUnits.time)
        : baseUnits.time,
    concentration:
      mapping.concColumn !== null && table.hasHeader
        ? (detectConcentrationUnitFromHeader(table.headers[mapping.concColumn]!) ??
          baseUnits.concentration)
        : baseUnits.concentration,
    dose:
      mapping.doseColumn !== null && table.hasHeader
        ? (detectDoseUnitFromHeader(table.headers[mapping.doseColumn]!) ?? baseUnits.dose)
        : baseUnits.dose,
  };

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
  const table = parseDelimitedTable(rawText, options?.sourceName);
  const mapping: TabularColumnMapping = {
    timeColumn:
      options?.mapping?.timeColumn !== undefined
        ? options.mapping.timeColumn
        : table.suggestedMapping.timeColumn,
    concColumn:
      options?.mapping?.concColumn !== undefined
        ? options.mapping.concColumn
        : table.suggestedMapping.concColumn,
    idColumn:
      options?.mapping?.idColumn !== undefined
        ? options.mapping.idColumn
        : table.suggestedMapping.idColumn,
    doseColumn:
      options?.mapping?.doseColumn !== undefined
        ? options.mapping.doseColumn
        : table.suggestedMapping.doseColumn,
  };

  return buildProfileFromTable(table, {
    mapping,
    ...(options?.selectedSubjectId !== undefined
      ? { selectedSubjectId: options.selectedSubjectId }
      : {}),
    ...(options?.fallbackUnits !== undefined ? { fallbackUnits: options.fallbackUnits } : {}),
    ...(options?.fallbackSubjectId !== undefined
      ? { fallbackSubjectId: options.fallbackSubjectId }
      : {}),
    ...(options?.fallbackDose !== undefined ? { fallbackDose: options.fallbackDose } : {}),
    ...(options?.blqPolicy !== undefined ? { blqPolicy: options.blqPolicy } : {}),
    ...(options?.label !== undefined ? { label: options.label } : {}),
  });
}

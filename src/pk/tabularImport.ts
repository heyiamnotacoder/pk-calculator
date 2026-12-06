import {
  resolveUnitsForMapping,
  suggestColumnMapping,
  type TabularColumnMapping,
} from './columnMapping';
import {
  detectDelimiter,
  detectHasHeader,
  isMissingCell,
  parseDelimitedRecords,
  stripBomAndNormalizeNewlines,
  type TabularDelimiter,
} from './delimitedParser';
import { DEFAULT_UNITS, createObservation, parseConcentrationInput } from './observation';
import { createBlankProfile } from './profile';
import {
  DEFAULT_BLQ_POLICY,
  DEFAULT_TRAPEZOIDAL_RULE,
  DEFAULT_WEIGHTING_SCHEME,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type Observation,
  type ProfileUnits,
  type TrapezoidalRule,
  type WeightingScheme,
} from './types';

export type { TabularColumnMapping, TabularDelimiter };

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
  readonly weightingScheme?: WeightingScheme;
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

export function parseDelimitedTable(rawText: string, sourceName?: string): ParsedTabularData {
  const cleaned = stripBomAndNormalizeNewlines(rawText);
  const delimiter = detectDelimiter(cleaned);
  const parsedLines = parseDelimitedRecords(cleaned, delimiter);

  if (parsedLines.length === 0) {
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

  const maxCols = parsedLines.reduce((max, row) => Math.max(max, row.length), 0);
  const padded = parsedLines.map((row) =>
    row.length < maxCols ? [...row, ...Array<string>(maxCols - row.length).fill('')] : row,
  );

  const hasHeader = detectHasHeader(padded[0]!, padded.length > 1);
  const headers = hasHeader
    ? padded[0]!.map((cell, idx) => (cell.trim() !== '' ? cell.trim() : `Column ${idx + 1}`))
    : Array.from({ length: maxCols }, (_, idx) => `Column ${idx + 1}`);
  const rows = hasHeader ? padded.slice(1) : padded;
  const mapping = suggestColumnMapping(headers, rows, hasHeader);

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

  let selectedSubjectId: string | null = null;
  if (availableSubjects.length > 0) {
    const requested = options.selectedSubjectId ?? null;
    const matched = requested
      ? availableSubjects.find((subj) => subj.id === requested)
      : undefined;
    selectedSubjectId = matched ? matched.id : availableSubjects[0]!.id;
  }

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

  const fallbackUnits = options.fallbackUnits ?? DEFAULT_UNITS;
  const resolvedUnits = resolveUnitsForMapping(
    table.headers,
    table.hasHeader,
    mapping,
    fallbackUnits,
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
    weightingScheme: options.weightingScheme ?? DEFAULT_WEIGHTING_SCHEME,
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
  return buildProfileFromTable(table, { ...restOptions, mapping });
}

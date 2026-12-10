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
import { roundCleanTime } from '../profile/dosingHistory';
import { DEFAULT_UNITS, createObservation, parseConcentrationInput } from '../profile/observation';
import { createBlankProfile } from '../profile/profile';
import {
  isConstantMetadataDoseColumn,
  parseEvidCode,
  parseOptionalNonNegativeInteger,
  parseOptionalPositiveNumber,
  parseSteadyStateFlag,
  readTabularCell,
  resolveTabularDosingSchedule,
  type RawTabularDosingRecord,
} from './tabularDosingSchedule';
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
} from '../core/types';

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
  const rawDosingRecords: RawTabularDosingRecord[] = [];
  const constantMetadataDose = isConstantMetadataDoseColumn(filteredRows, mapping);
  let constantSingleDose: number | null = null;
  let skippedRowCount = 0;

  if (mapping.timeColumn === null || mapping.concColumn === null) {
    warnings.push('Map both a Time column and a Concentration column to import Observations.');
  } else {
    filteredRows.forEach((row, idx) => {
      const rowLabel = `Row ${idx + 1}`;
      const rawDose = readTabularCell(row, mapping.doseColumn);
      const parsedRowDose = parseOptionalPositiveNumber(rawDose);
      const evid = parseEvidCode(readTabularCell(row, mapping.evidColumn));

      if (constantMetadataDose && parsedRowDose !== null && constantSingleDose === null) {
        constantSingleDose = parsedRowDose;
      }

      // Skip NONMEM other/reset event rows (EVID = 2 or 3) silently
      if (evid === 2 || evid === 3) {
        return;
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

      const isExplicitDosingEvent = !constantMetadataDose && parsedRowDose !== null && evid !== 0;

      if (isExplicitDosingEvent) {
        rawDosingRecords.push({
          time: parsedTime,
          amount: parsedRowDose,
          ii: parseOptionalPositiveNumber(readTabularCell(row, mapping.iiColumn)),
          addl: parseOptionalNonNegativeInteger(readTabularCell(row, mapping.addlColumn)),
          ss: parseSteadyStateFlag(readTabularCell(row, mapping.ssColumn)),
          infusionDuration: parseOptionalPositiveNumber(
            readTabularCell(row, mapping.infusionDurationColumn),
          ),
          rowLabel,
        });

        // NONMEM dosing record (AMT > 0 with missing DV, or EVID = 1/4): capture dose without flagging as corrupt
        if (isMissingCell(rawConc) || evid === 1 || evid === 4) {
          return;
        }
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

  const schedule = constantMetadataDose
    ? {
        dosingMode: 'single' as const,
        steadyStateInterval: null,
        steadyStateOffset: 0,
        dosingEvents: [{ id: 'dose-1', time: 0, amount: constantSingleDose ?? options.fallbackDose ?? null }],
        warnings: [] as readonly string[],
      }
    : resolveTabularDosingSchedule(rawDosingRecords, options.fallbackDose ?? null);

  warnings.push(...schedule.warnings);

  const finalObservations =
    schedule.dosingMode === 'steady-state-interval' && schedule.steadyStateOffset > 0
      ? observations.map((obs) => ({
          ...obs,
          time: roundCleanTime(obs.time - schedule.steadyStateOffset),
        }))
      : observations;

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
    dosingMode: schedule.dosingMode,
    ...(schedule.steadyStateInterval !== null
      ? { steadyStateInterval: schedule.steadyStateInterval }
      : {}),
    dosingEvents: schedule.dosingEvents,
    observations: finalObservations,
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
  const pickOptional = (
    override: number | null | undefined,
    suggested: number | null | undefined,
  ): number | null | undefined => (override !== undefined ? override : suggested);

  const iiColumn = pickOptional(mappingOverrides?.iiColumn, table.suggestedMapping.iiColumn);
  const addlColumn = pickOptional(mappingOverrides?.addlColumn, table.suggestedMapping.addlColumn);
  const ssColumn = pickOptional(mappingOverrides?.ssColumn, table.suggestedMapping.ssColumn);
  const infusionDurationColumn = pickOptional(
    mappingOverrides?.infusionDurationColumn,
    table.suggestedMapping.infusionDurationColumn,
  );
  const evidColumn = pickOptional(mappingOverrides?.evidColumn, table.suggestedMapping.evidColumn);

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
    ...(iiColumn !== undefined ? { iiColumn } : {}),
    ...(addlColumn !== undefined ? { addlColumn } : {}),
    ...(ssColumn !== undefined ? { ssColumn } : {}),
    ...(infusionDurationColumn !== undefined ? { infusionDurationColumn } : {}),
    ...(evidColumn !== undefined ? { evidColumn } : {}),
  };
  return buildProfileFromTable(table, { ...restOptions, mapping });
}

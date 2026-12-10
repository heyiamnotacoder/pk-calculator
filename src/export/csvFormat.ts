/** RFC 4180 helpers shared by the CSV Parameter Export row builders. */

export const CSV_HEADERS = [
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
] as const;

type MapToStrings<T extends readonly unknown[]> = { readonly [K in keyof T]: string };

/** One CSV record: a string per column of {@link CSV_HEADERS}. */
export type CsvRow = MapToStrings<typeof CSV_HEADERS>;

export function escapeCsvField(value: string): string {
  if (
    value.includes(',') ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function formatCsvNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '';
  }
  return Number(value.toPrecision(8)).toString();
}

/** A row with an estimate but no uncertainty columns (metadata, NCA, regimen rows). */
export function csvValueRow(
  category: string,
  model: string,
  parameter: string,
  symbol: string,
  estimate: string,
  unit: string,
  notes: string,
): CsvRow {
  return [category, model, parameter, symbol, estimate, unit, '', '', '', '', notes];
}

export function serializeCsv(rows: readonly CsvRow[]): string {
  const lines = [
    CSV_HEADERS.map(escapeCsvField).join(','),
    ...rows.map((row) => row.map(escapeCsvField).join(',')),
  ];
  return `${lines.join('\n')}\n`;
}

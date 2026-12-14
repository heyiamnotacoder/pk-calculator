import { parseConcentrationInput } from '../profile/observation';

export type TabularDelimiter = ',' | '\t' | ';';

const DELIMITER_CANDIDATES: readonly TabularDelimiter[] = ['\t', ',', ';'];
const MISSING_CELL_TOKENS = new Set(['', '.', 'na', 'n/a', 'nan', 'null', '-', '--']);

export function stripBomAndNormalizeNewlines(text: string): string {
  const withoutBom = text.startsWith('\uFEFF') ? text.slice(1) : text;
  return withoutBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function isMissingCell(cell: string): boolean {
  return MISSING_CELL_TOKENS.has(cell.trim().toLowerCase());
}

export function isNumericOrBlqCell(cell: string): boolean {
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

/**
 * Splits normalized text (LF line endings) into logical CSV/TSV records using RFC-4180
 * quote-aware scanning so quoted cells containing delimiters, escaped quotes (""),
 * or embedded newlines remain a single record.
 * Comment lines (# or //) and blank lines outside quoted fields are skipped.
 */
export function parseDelimitedRecords(
  normalizedText: string,
  delimiter: TabularDelimiter,
  maxRecords?: number,
): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let atRecordStart = true;

  const len = normalizedText.length;
  let i = 0;

  while (i < len) {
    if (atRecordStart && !inQuotes) {
      // Skip blank lines and comment lines outside quotes
      let lineStart = i;
      while (
        lineStart < len &&
        (normalizedText[lineStart] === ' ' ||
          (delimiter !== '\t' && normalizedText[lineStart] === '\t'))
      ) {
        lineStart += 1;
      }

      if (lineStart >= len) {
        break;
      }
      if (normalizedText[lineStart] === '\n') {
        i = lineStart + 1;
        continue;
      }
      if (
        normalizedText[lineStart] === '#' ||
        (normalizedText[lineStart] === '/' && normalizedText[lineStart + 1] === '/')
      ) {
        const nextNewline = normalizedText.indexOf('\n', lineStart);
        if (nextNewline === -1) {
          break;
        }
        i = nextNewline + 1;
        continue;
      }
      atRecordStart = false;
    }

    const ch = normalizedText[i]!;

    if (ch === '"') {
      if (inQuotes) {
        if (normalizedText[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      if (cell.trim() === '') {
        cell = '';
        inQuotes = true;
        i += 1;
        continue;
      }
      cell += '"';
      i += 1;
      continue;
    }

    if (!inQuotes && ch === delimiter) {
      row.push(cell.trim());
      cell = '';
      i += 1;
      continue;
    }

    if (!inQuotes && ch === '\n') {
      row.push(cell.trim());
      if (row.some((value) => value !== '')) {
        records.push(row);
        if (maxRecords !== undefined && records.length >= maxRecords) {
          return records;
        }
      }
      row = [];
      cell = '';
      atRecordStart = true;
      i += 1;
      continue;
    }

    cell += ch;
    i += 1;
  }

  if (!atRecordStart || row.length > 0 || cell.trim() !== '') {
    row.push(cell.trim());
    if (row.some((value) => value !== '')) {
      records.push(row);
    }
  }

  return records;
}

export function detectDelimiter(normalizedText: string): TabularDelimiter {
  let bestDelimiter: TabularDelimiter = ',';
  let bestScore = -1;

  for (const candidate of DELIMITER_CANDIDATES) {
    const sample = parseDelimitedRecords(normalizedText, candidate, 10);
    const counts = sample.map((record) => record.length - 1);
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

export function detectHasHeader(firstRow: readonly string[], hasMoreRows: boolean): boolean {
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

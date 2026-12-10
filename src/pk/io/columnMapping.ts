import { isMissingCell, isNumericOrBlqCell } from './delimitedParser';
import {
  type ConcentrationUnit,
  type DoseUnit,
  type ProfileUnits,
  type TimeUnit,
} from '../core/types';

export interface TabularColumnMapping {
  readonly timeColumn: number | null;
  readonly concColumn: number | null;
  readonly idColumn: number | null;
  readonly doseColumn: number | null;
  readonly iiColumn?: number | null;
  readonly addlColumn?: number | null;
  readonly ssColumn?: number | null;
  readonly infusionDurationColumn?: number | null;
  readonly evidColumn?: number | null;
}

interface HeaderScoreSpec {
  readonly exact: ReadonlyMap<string, number>;
  readonly patterns?: readonly { readonly match: (norm: string) => boolean; readonly score: number }[];
}

const TIME_HEADER_SPEC: HeaderScoreSpec = {
  exact: new Map([
    ['time', 100],
    ['t', 100],
    ['time_h', 95],
    ['time_hr', 95],
    ['time_hrs', 95],
    ['time_min', 95],
    ['time_day', 95],
    ['tad', 95],
    ['ntim', 95],
    ['atim', 95],
    ['actual_time', 95],
    ['nominal_time', 95],
    ['elapsed_time', 95],
    ['hr', 70],
    ['hrs', 70],
    ['hour', 70],
    ['hours', 70],
    ['min', 70],
  ]),
  patterns: [
    { match: (norm) => norm.startsWith('time_') || norm.endsWith('_time'), score: 85 },
  ],
};

const CONC_HEADER_SPEC: HeaderScoreSpec = {
  exact: new Map([
    ['conc', 100],
    ['concentration', 100],
    ['dv', 100],
    ['cp', 100],
    ['c', 100],
    ['plasma_level', 90],
    ['drug_level', 90],
    ['measured', 90],
    ['assay', 90],
    ['obs', 65],
    ['result', 65],
    ['level', 65],
    ['value', 65],
  ]),
  patterns: [{ match: (norm) => norm.includes('conc'), score: 90 }],
};

const ID_HEADER_SPEC: HeaderScoreSpec = {
  exact: new Map([
    ['id', 100],
    ['subject_id', 100],
    ['subjid', 100],
    ['usubjid', 100],
    ['subject', 100],
    ['patient_id', 100],
    ['patient', 100],
    ['ptid', 100],
    ['subj', 80],
    ['participant', 80],
    ['animal', 80],
  ]),
  patterns: [{ match: (norm) => norm.endsWith('_id'), score: 80 }],
};

const DOSE_HEADER_SPEC: HeaderScoreSpec = {
  exact: new Map([
    ['dose', 100],
    ['amt', 100],
    ['amount', 100],
    ['administered_dose', 90],
  ]),
  patterns: [
    { match: (norm) => norm.startsWith('dose_') || norm.endsWith('_dose'), score: 90 },
  ],
};

const II_HEADER_SPEC: HeaderScoreSpec = {
  exact: new Map([
    ['ii', 100],
    ['tau', 100],
    ['dosing_interval', 100],
    ['dose_interval', 95],
    ['interval', 85],
  ]),
};

const ADDL_HEADER_SPEC: HeaderScoreSpec = {
  exact: new Map([
    ['addl', 100],
    ['additional_doses', 100],
    ['extra_doses', 90],
  ]),
};

const SS_HEADER_SPEC: HeaderScoreSpec = {
  exact: new Map([
    ['ss', 100],
    ['steady_state', 100],
    ['steadystate', 95],
  ]),
};

const INFUSION_DURATION_HEADER_SPEC: HeaderScoreSpec = {
  exact: new Map([
    ['tinf', 100],
    ['t_inf', 100],
    ['infusion_duration', 100],
    ['inf_dur', 95],
    ['infusion_time', 90],
    ['dur', 85],
  ]),
};

const EVID_HEADER_SPEC: HeaderScoreSpec = {
  exact: new Map([
    ['evid', 100],
    ['event_id', 90],
  ]),
};

const TIME_UNIT_PATTERNS: readonly { readonly unit: TimeUnit; readonly pattern: RegExp }[] = [
  { unit: 'min', pattern: /\b(min|mins|minute|minutes)\b|_min$/ },
  { unit: 'day', pattern: /\b(day|days|d)\b|_day$/ },
  { unit: 'h', pattern: /\b(h|hr|hrs|hour|hours)\b|_(h|hr|hrs)$/ },
];

const CONC_UNIT_TOKENS: readonly { readonly unit: ConcentrationUnit; readonly tokens: readonly string[] }[] = [
  { unit: 'ng/mL', tokens: ['ng/ml', 'ng_ml'] },
  { unit: 'µg/mL', tokens: ['µg/ml', 'μg/ml', 'ug/ml', 'mcg/ml', 'ug_ml', 'mcg_ml'] },
  { unit: 'µg/L', tokens: ['µg/l', 'μg/l', 'ug/l', 'mcg/l', 'ug_l'] },
  { unit: 'mg/L', tokens: ['mg/l', 'mg_l'] },
  { unit: 'nmol/L', tokens: ['nmol/l', 'nmol_l'] },
];

const DOSE_UNIT_RULES: readonly { readonly unit: DoseUnit; readonly match: (norm: string) => boolean }[] = [
  { unit: 'mg/kg', match: (n) => n.includes('mg/kg') || n.includes('mg_kg') },
  {
    unit: 'µg/kg',
    match: (n) =>
      ['µg/kg', 'μg/kg', 'ug/kg', 'mcg/kg', 'ug_kg'].some((token) => n.includes(token)),
  },
  { unit: 'µg', match: (n) => /\((?:µg|μg|ug|mcg)\)|_(?:µg|μg|ug|mcg)$/.test(n) },
  { unit: 'mg', match: (n) => /\(mg\)|_mg$/.test(n) },
  { unit: 'g', match: (n) => /\(g\)|_g$/.test(n) },
];

function normalizeHeaderToken(header: string): string {
  return header
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function scoreHeader(rawHeader: string, spec: HeaderScoreSpec): number {
  const norm = normalizeHeaderToken(rawHeader);
  const exactScore = spec.exact.get(norm);
  if (exactScore !== undefined) {
    return exactScore;
  }
  if (spec.patterns) {
    for (const rule of spec.patterns) {
      if (rule.match(norm)) {
        return rule.score;
      }
    }
  }
  return 0;
}

function detectTimeUnitFromHeader(header: string): TimeUnit | undefined {
  const lower = header.toLowerCase();
  return TIME_UNIT_PATTERNS.find(({ pattern }) => pattern.test(lower))?.unit;
}

function detectConcentrationUnitFromHeader(header: string): ConcentrationUnit | undefined {
  const normalized = header.toLowerCase().replace(/\s+/g, '');
  return CONC_UNIT_TOKENS.find(({ tokens }) =>
    tokens.some((token) => normalized.includes(token)),
  )?.unit;
}

function detectDoseUnitFromHeader(header: string): DoseUnit | undefined {
  const normalized = header.toLowerCase().replace(/\s+/g, '');
  return DOSE_UNIT_RULES.find(({ match }) => match(normalized))?.unit;
}

export function resolveUnitsForMapping(
  headers: readonly string[],
  hasHeader: boolean,
  mapping: TabularColumnMapping,
  fallbackUnits: ProfileUnits,
): ProfileUnits {
  if (!hasHeader) {
    return fallbackUnits;
  }
  const timeFromTimeHeader =
    mapping.timeColumn !== null ? detectTimeUnitFromHeader(headers[mapping.timeColumn]!) : undefined;
  const timeFromIiHeader =
    mapping.iiColumn !== undefined && mapping.iiColumn !== null
      ? detectTimeUnitFromHeader(headers[mapping.iiColumn]!)
      : undefined;
  return {
    time: timeFromTimeHeader ?? timeFromIiHeader ?? fallbackUnits.time,
    concentration:
      mapping.concColumn !== null
        ? (detectConcentrationUnitFromHeader(headers[mapping.concColumn]!) ??
          fallbackUnits.concentration)
        : fallbackUnits.concentration,
    dose:
      mapping.doseColumn !== null
        ? (detectDoseUnitFromHeader(headers[mapping.doseColumn]!) ?? fallbackUnits.dose)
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
  spec: HeaderScoreSpec,
  used: ReadonlySet<number>,
): number | null {
  let bestIdx: number | null = null;
  let bestScore = 0;
  for (let i = 0; i < headers.length; i += 1) {
    if (used.has(i)) continue;
    const score = scoreHeader(headers[i]!, spec);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function suggestColumnMapping(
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
  let timeColumn = pickBestColumn(headers, TIME_HEADER_SPEC, used);
  if (timeColumn !== null) used.add(timeColumn);

  let concColumn = pickBestColumn(headers, CONC_HEADER_SPEC, used);
  if (concColumn !== null) used.add(concColumn);

  const idColumn = pickBestColumn(headers, ID_HEADER_SPEC, used);
  if (idColumn !== null) used.add(idColumn);

  const doseColumn = pickBestColumn(headers, DOSE_HEADER_SPEC, used);
  if (doseColumn !== null) used.add(doseColumn);

  const iiColumn = pickBestColumn(headers, II_HEADER_SPEC, used);
  if (iiColumn !== null) used.add(iiColumn);

  const addlColumn = pickBestColumn(headers, ADDL_HEADER_SPEC, used);
  if (addlColumn !== null) used.add(addlColumn);

  const ssColumn = pickBestColumn(headers, SS_HEADER_SPEC, used);
  if (ssColumn !== null) used.add(ssColumn);

  const infusionDurationColumn = pickBestColumn(headers, INFUSION_DURATION_HEADER_SPEC, used);
  if (infusionDurationColumn !== null) used.add(infusionDurationColumn);

  const evidColumn = pickBestColumn(headers, EVID_HEADER_SPEC, used);
  if (evidColumn !== null) used.add(evidColumn);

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
    ...(iiColumn !== null ? { iiColumn } : {}),
    ...(addlColumn !== null ? { addlColumn } : {}),
    ...(ssColumn !== null ? { ssColumn } : {}),
    ...(infusionDurationColumn !== null ? { infusionDurationColumn } : {}),
    ...(evidColumn !== null ? { evidColumn } : {}),
  };
}

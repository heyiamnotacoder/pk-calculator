import { type TabularColumnMapping } from './columnMapping';
import { isMissingCell } from './delimitedParser';
import {
  MAX_QUICK_REPEAT_DOSES,
  areTimesEqual,
  roundCleanTime,
  sortDosingEventsByTime,
} from '../profile/dosingHistory';
import { type DosingEvent, type DosingMode } from '../core/types';

export interface RawTabularDosingRecord {
  readonly time: number;
  readonly amount: number;
  readonly ii: number | null;
  readonly addl: number | null;
  readonly ss: boolean;
  readonly infusionDuration: number | null;
  readonly rowLabel: string;
}

export interface ResolvedTabularDosingSchedule {
  readonly dosingMode: DosingMode;
  readonly steadyStateInterval: number | null;
  /** Non-zero start time of a Steady-State (SS=1) dosing record to shift observations onto [0, tau]. */
  readonly steadyStateOffset: number;
  readonly dosingEvents: readonly DosingEvent[];
  readonly warnings: readonly string[];
}

export function parseOptionalPositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (isMissingCell(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function parseOptionalNonNegativeInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (isMissingCell(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isInteger(num) && num >= 0 ? num : null;
}

export function parseSteadyStateFlag(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  if (isMissingCell(trimmed) || trimmed === '0' || trimmed === 'false' || trimmed === 'no') {
    return false;
  }
  if (trimmed === 'true' || trimmed === 'yes' || trimmed === 'ss') {
    return true;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0;
}

export function parseEvidCode(raw: string): number | null {
  const trimmed = raw.trim();
  if (isMissingCell(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : null;
}

export function readTabularCell(
  row: readonly string[],
  columnIndex: number | null | undefined,
): string {
  if (columnIndex === null || columnIndex === undefined || columnIndex < 0) {
    return '';
  }
  return row[columnIndex] ?? '';
}

/**
 * Detect whether a mapped Dose/AMT column is simply a repeated single-dose metadata column
 * (the exact same positive dose copied onto every observation row with no II/ADDL/SS/EVID),
 * rather than NONMEM-style per-event dosing records.
 */
export function isConstantMetadataDoseColumn(
  rows: readonly (readonly string[])[],
  mapping: TabularColumnMapping,
): boolean {
  if (mapping.doseColumn === null || rows.length <= 1) {
    return false;
  }

  const distinctPositiveDoses = new Set<number>();
  let rowsWithPositiveDose = 0;
  let rowsWithConc = 0;

  for (const row of rows) {
    if (parseSteadyStateFlag(readTabularCell(row, mapping.ssColumn))) {
      return false;
    }
    if (parseOptionalPositiveNumber(readTabularCell(row, mapping.iiColumn)) !== null) {
      return false;
    }
    const addl = parseOptionalNonNegativeInteger(readTabularCell(row, mapping.addlColumn));
    if (addl !== null && addl > 0) {
      return false;
    }
    const evid = parseEvidCode(readTabularCell(row, mapping.evidColumn));
    if (evid === 1 || evid === 4) {
      return false;
    }

    const dose = parseOptionalPositiveNumber(readTabularCell(row, mapping.doseColumn));
    if (dose !== null) {
      rowsWithPositiveDose += 1;
      distinctPositiveDoses.add(dose);
    }

    if (mapping.concColumn !== null && !isMissingCell(readTabularCell(row, mapping.concColumn))) {
      rowsWithConc += 1;
    }
  }

  return (
    rowsWithPositiveDose === rows.length &&
    distinctPositiveDoses.size === 1 &&
    rowsWithConc >= 2
  );
}

/**
 * Resolve captured NONMEM-style raw dosing records (AMT/DOSE + optional II/ADDL/SS/T_inf)
 * into a deterministic DosingMode, optional steadyStateInterval, and sorted DosingEvents.
 */
export function resolveTabularDosingSchedule(
  records: readonly RawTabularDosingRecord[],
  fallbackDose: number | null,
): ResolvedTabularDosingSchedule {
  const warnings: string[] = [];

  if (records.length === 0) {
    return {
      dosingMode: 'single',
      steadyStateInterval: null,
      steadyStateOffset: 0,
      dosingEvents: [{ id: 'dose-1', time: 0, amount: fallbackDose }],
      warnings,
    };
  }

  const ssRecords = records.filter((rec) => rec.ss);
  const hasMultipleOrAddl =
    records.length > 1 || records.some((rec) => rec.addl !== null && rec.addl > 0);

  if (ssRecords.length > 0 && !hasMultipleOrAddl) {
    const primarySs = ssRecords[0]!;
    if (primarySs.ii === null) {
      warnings.push(
        `${primarySs.rowLabel}: Steady-State (SS) record is missing a positive Dosing Interval (II).`,
      );
    }
    const steadyStateOffset = primarySs.time > 0 ? roundCleanTime(primarySs.time) : 0;
    if (steadyStateOffset > 0) {
      warnings.push(
        `Normalized Steady-State (SS) timestamps by subtracting dose time t=${steadyStateOffset} to anchor the interval to [0, τ].`,
      );
    }
    return {
      dosingMode: 'steady-state-interval',
      steadyStateInterval: primarySs.ii,
      steadyStateOffset,
      dosingEvents: [
        {
          id: 'dose-1',
          time: 0,
          amount: primarySs.amount,
          ...(primarySs.infusionDuration !== null
            ? { infusionDuration: primarySs.infusionDuration }
            : {}),
        },
      ],
      warnings,
    };
  }

  if (ssRecords.length > 0 && hasMultipleOrAddl) {
    warnings.push(
      'Steady-State (SS) combined with additional/multiple dosing rows was imported as an explicit Dosing History (prior steady-state burn-in doses are not auto-synthesized).',
    );
  }

  // Expand explicit dosing rows and any ADDL + II repeating schedules
  interface CandidateEvent {
    readonly time: number;
    readonly amount: number;
    readonly infusionDuration?: number;
    readonly explicit: boolean;
  }

  const expanded: CandidateEvent[] = [];
  for (const rec of records) {
    expanded.push({
      time: roundCleanTime(rec.time),
      amount: rec.amount,
      ...(rec.infusionDuration !== null ? { infusionDuration: rec.infusionDuration } : {}),
      explicit: true,
    });

    if (rec.addl !== null && rec.addl > 0) {
      if (rec.ii === null) {
        warnings.push(
          `${rec.rowLabel}: ADDL=${rec.addl} requires a positive II (Dosing Interval) to expand additional doses.`,
        );
      } else {
        const maxExtra = MAX_QUICK_REPEAT_DOSES - 1;
        const count = Math.min(rec.addl, maxExtra);
        if (rec.addl > maxExtra) {
          warnings.push(
            `${rec.rowLabel}: ADDL=${rec.addl} capped at ${maxExtra} additional doses.`,
          );
        }
        for (let k = 1; k <= count; k += 1) {
          expanded.push({
            time: roundCleanTime(rec.time + k * rec.ii),
            amount: rec.amount,
            ...(rec.infusionDuration !== null ? { infusionDuration: rec.infusionDuration } : {}),
            explicit: false,
          });
        }
      }
    }
  }

  // Sort chronologically, preferring explicit rows over ADDL-expanded rows on exact ties
  expanded.sort((a, b) => {
    if (!areTimesEqual(a.time, b.time)) {
      return a.time - b.time;
    }
    if (a.explicit !== b.explicit) {
      return a.explicit ? -1 : 1;
    }
    return 0;
  });

  // Deduplicate exact-timestamp collisions cleanly
  const deduped: DosingEvent[] = [];
  for (const item of expanded) {
    const prev = deduped[deduped.length - 1];
    if (prev && areTimesEqual(prev.time, item.time)) {
      if (prev.amount !== item.amount) {
        warnings.push(
          `Duplicate dosing timestamp at t=${item.time}; kept first amount (${prev.amount}) and ignored colliding amount (${item.amount}).`,
        );
      }
      continue;
    }
    deduped.push({
      id: `dose-${deduped.length + 1}`,
      time: item.time,
      amount: item.amount,
      ...(item.infusionDuration !== undefined ? { infusionDuration: item.infusionDuration } : {}),
    });
  }

  const sortedEvents = sortDosingEventsByTime(deduped);

  if (sortedEvents.length >= 2) {
    return {
      dosingMode: 'dosing-history',
      steadyStateInterval: null,
      steadyStateOffset: 0,
      dosingEvents: sortedEvents,
      warnings,
    };
  }

  const singleEvent = sortedEvents[0]!;
  return {
    dosingMode: 'single',
    steadyStateInterval: null,
    steadyStateOffset: 0,
    dosingEvents: [{ ...singleEvent, id: 'dose-1' }],
    warnings,
  };
}

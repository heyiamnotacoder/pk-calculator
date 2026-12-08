import {
  MAX_QUICK_REPEAT_DOSES,
  MIN_DOSING_HISTORY_EVENTS,
  sortDosingEventsByTime,
  type AdministrationRoute,
  type DosingEvent,
  type QuickRepeatScheduleSpec,
} from '../../pk';

export interface DosingEventDraft {
  readonly id: string;
  readonly timeInput: string;
  readonly amountInput: string;
  readonly infusionDurationInput: string;
}

export interface QuickRepeatDraft {
  readonly loadingDoseInput: string;
  readonly maintenanceDoseInput: string;
  readonly intervalInput: string;
  readonly doseCountInput: string;
  readonly infusionDurationInput: string;
}

export function createEmptyDosingDraft(
  id: string,
  timeInput = '',
  amountInput = '',
  infusionDurationInput = '',
): DosingEventDraft {
  return {
    id,
    timeInput,
    amountInput,
    infusionDurationInput,
  };
}

export function createStarterDosingDrafts(
  primaryDoseInput = '',
  intervalInput = '',
): readonly DosingEventDraft[] {
  return [
    createEmptyDosingDraft('dose-1', '0', primaryDoseInput),
    createEmptyDosingDraft('dose-2', intervalInput, primaryDoseInput),
  ];
}

export function createDefaultQuickRepeatDraft(
  maintenanceDoseInput = '',
  intervalInput = '',
): QuickRepeatDraft {
  return {
    loadingDoseInput: '',
    maintenanceDoseInput,
    intervalInput,
    doseCountInput: '4',
    infusionDurationInput: '',
  };
}

export function dosingEventsToDrafts(
  events: readonly DosingEvent[],
): readonly DosingEventDraft[] {
  if (events.length === 0) {
    return [createEmptyDosingDraft('dose-1', '0', '')];
  }
  return events.map((event) => ({
    id: event.id,
    timeInput: Number.isFinite(event.time) ? String(event.time) : '',
    amountInput: event.amount !== null && Number.isFinite(event.amount) ? String(event.amount) : '',
    infusionDurationInput:
      event.infusionDuration !== undefined && Number.isFinite(event.infusionDuration)
        ? String(event.infusionDuration)
        : '',
  }));
}

export function isDosingDraftEmpty(draft: DosingEventDraft): boolean {
  return (
    draft.timeInput.trim() === '' &&
    draft.amountInput.trim() === '' &&
    draft.infusionDurationInput.trim() === ''
  );
}

export function hasPopulatedDosingDrafts(drafts: readonly DosingEventDraft[]): boolean {
  return drafts.some(
    (draft) => draft.amountInput.trim() !== '' || draft.infusionDurationInput.trim() !== '',
  );
}

function parseFiniteOrNaN(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return Number.NaN;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function parseOptionalAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function parseOptionalInfusion(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return undefined;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

/**
 * Convert editable Dosing History drafts into sorted DosingEvents under one shared
 * Administration Route and optional bioavailability F.
 */
export function dosingDraftsToEvents(
  drafts: readonly DosingEventDraft[],
  sharedRoute: AdministrationRoute | undefined,
  sharedBioavailability: number | null,
  fallbackInfusionDuration: number | null,
): readonly DosingEvent[] {
  const events: DosingEvent[] = [];

  for (const draft of drafts) {
    if (isDosingDraftEmpty(draft)) {
      continue;
    }
    const time = parseFiniteOrNaN(draft.timeInput);
    const amount = parseOptionalAmount(draft.amountInput);
    const rowInfusion = parseOptionalInfusion(draft.infusionDurationInput);
    const effectiveInfusion =
      rowInfusion !== undefined
        ? rowInfusion
        : fallbackInfusionDuration !== null
          ? fallbackInfusionDuration
          : undefined;

    events.push({
      id: draft.id,
      time,
      amount,
      ...(sharedRoute !== undefined ? { route: sharedRoute } : {}),
      ...(effectiveInfusion !== undefined ? { infusionDuration: effectiveInfusion } : {}),
      ...(sharedBioavailability !== null ? { bioavailability: sharedBioavailability } : {}),
    });
  }

  return sortDosingEventsByTime(events);
}

export function getNextDosingEventId(drafts: readonly DosingEventDraft[]): string {
  let maxNum = 0;
  for (const draft of drafts) {
    const match = /^dose-(\d+)$/.exec(draft.id);
    if (match?.[1]) {
      const parsed = Number(match[1]);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `dose-${maxNum + 1}`;
}

export function parseQuickRepeatDraft(
  draft: QuickRepeatDraft,
  shared?: {
    readonly route?: AdministrationRoute;
    readonly bioavailability?: number | null;
  },
): QuickRepeatScheduleSpec | null {
  const maintenanceDose = Number(draft.maintenanceDoseInput.trim());
  const interval = Number(draft.intervalInput.trim());
  const doseCount = Number(draft.doseCountInput.trim());

  if (!Number.isFinite(maintenanceDose) || maintenanceDose <= 0) {
    return null;
  }
  if (!Number.isFinite(interval) || interval <= 0) {
    return null;
  }
  if (
    !Number.isInteger(doseCount) ||
    doseCount < MIN_DOSING_HISTORY_EVENTS ||
    doseCount > MAX_QUICK_REPEAT_DOSES
  ) {
    return null;
  }

  let loadingDose: number | null = null;
  if (draft.loadingDoseInput.trim() !== '') {
    const parsedLoading = Number(draft.loadingDoseInput.trim());
    if (!Number.isFinite(parsedLoading) || parsedLoading <= 0) {
      return null;
    }
    loadingDose = parsedLoading;
  }

  let infusionDuration: number | null = null;
  if (draft.infusionDurationInput.trim() !== '') {
    const parsedInf = Number(draft.infusionDurationInput.trim());
    if (!Number.isFinite(parsedInf) || parsedInf <= 0) {
      return null;
    }
    infusionDuration = parsedInf;
  }

  return {
    startTime: 0,
    loadingDose,
    maintenanceDose,
    interval,
    doseCount,
    ...(infusionDuration !== null ? { infusionDuration } : {}),
    ...(shared?.route !== undefined ? { route: shared.route } : {}),
    ...(shared?.bioavailability !== undefined && shared.bioavailability !== null
      ? { bioavailability: shared.bioavailability }
      : {}),
  };
}

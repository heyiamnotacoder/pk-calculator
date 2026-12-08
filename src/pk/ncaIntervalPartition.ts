import { areTimesEqual } from './dosingHistory';
import {
  WELL_SAMPLED_INTERVAL_MIN_OBS,
  type NcaIntervalSummary,
} from './ncaTypes';
import { type QuantifiablePoint } from './observation';
import {
  type NormalizedDosingEvent,
  type NormalizedObservation,
  type NormalizedProfile,
} from './types';

export interface RawIntervalSpec {
  readonly index: number;
  readonly doseNumber: number;
  readonly label: string;
  readonly event: NormalizedDosingEvent;
  readonly startTimeBase: number;
  readonly endTimeBase: number;
  readonly tauBase: number;
  readonly isFinalInterval: boolean;
}

export interface IntervalObservationPartition {
  readonly startTroughObs: NormalizedObservation | null;
  readonly postDoseInWindowObs: readonly NormalizedObservation[];
  readonly endTroughObs: NormalizedObservation | null;
  readonly washoutActiveObs: readonly NormalizedObservation[];
  readonly windowBlqAndActiveObs: readonly NormalizedObservation[];
}

export function isActiveNormalizedObservation(obs: NormalizedObservation): boolean {
  return (
    obs.blqDisposition === 'active' &&
    obs.concentrationBase !== null &&
    Number.isFinite(obs.concentrationBase) &&
    obs.concentrationBase > 0
  );
}

export function toQuantifiablePoint(obs: NormalizedObservation): QuantifiablePoint {
  const conc = obs.concentrationBase as number;
  return {
    id: obs.id,
    timeHours: obs.timeHours,
    concentrationBase: conc,
    lnConcBase: Math.log(conc),
    terminalOverride: obs.flags.terminalOverride,
  };
}

export function buildRawIntervalSpecs(normalized: NormalizedProfile): readonly RawIntervalSpec[] {
  const { dosingMode, dosingEvents, steadyStateIntervalHours } = normalized;
  if (dosingMode === 'steady-state-interval') {
    const primary = dosingEvents[0]!;
    const tau = steadyStateIntervalHours!;
    return [
      {
        index: 0,
        doseNumber: 1,
        label: 'SS',
        event: primary,
        startTimeBase: 0,
        endTimeBase: tau,
        tauBase: tau,
        isFinalInterval: true,
      },
    ];
  }

  return dosingEvents.map((event, index) => {
    const isFinalInterval = index === dosingEvents.length - 1;
    const tauBase = !isFinalInterval
      ? dosingEvents[index + 1]!.timeHours - event.timeHours
      : event.timeHours - dosingEvents[index - 1]!.timeHours;
    return {
      index,
      doseNumber: index + 1,
      label: `D${index + 1}`,
      event,
      startTimeBase: event.timeHours,
      endTimeBase: event.timeHours + tauBase,
      tauBase,
      isFinalInterval,
    };
  });
}

export function collectIntervalObservations(
  normalized: NormalizedProfile,
  spec: RawIntervalSpec,
): IntervalObservationPartition {
  const { dosingMode, observations } = normalized;
  const startTroughObs =
    dosingMode === 'steady-state-interval'
      ? (observations.find(
          (obs) => isActiveNormalizedObservation(obs) && areTimesEqual(obs.timeHours, 0),
        ) ?? null)
      : spec.index > 0
        ? (observations.find(
            (obs) =>
              isActiveNormalizedObservation(obs) &&
              obs.dosingIntervalIndex === spec.index - 1 &&
              obs.preDoseTrough &&
              areTimesEqual(obs.timeHours, spec.startTimeBase),
          ) ?? null)
        : null;

  const inIntervalObs = observations.filter((obs) => obs.dosingIntervalIndex === spec.index);
  const windowBlqAndActiveObs = inIntervalObs.filter(
    (obs) =>
      (obs.timeHours < spec.endTimeBase || areTimesEqual(obs.timeHours, spec.endTimeBase)) &&
      (isActiveNormalizedObservation(obs) || obs.blqDisposition === 'blq-zero-for-auc'),
  );
  const postDoseInWindowObs = inIntervalObs.filter(
    (obs) =>
      isActiveNormalizedObservation(obs) &&
      (obs.timeHours < spec.endTimeBase || areTimesEqual(obs.timeHours, spec.endTimeBase)),
  );
  const endTroughObs =
    postDoseInWindowObs.find((obs) => areTimesEqual(obs.timeHours, spec.endTimeBase)) ?? null;

  const washoutActiveObs = spec.isFinalInterval
    ? inIntervalObs.filter(
        (obs) =>
          isActiveNormalizedObservation(obs) &&
          obs.timeHours > spec.endTimeBase &&
          !areTimesEqual(obs.timeHours, spec.endTimeBase),
      )
    : [];

  return {
    startTroughObs,
    postDoseInWindowObs,
    endTroughObs,
    washoutActiveObs,
    windowBlqAndActiveObs,
  };
}

export function summarizeIntervals(
  normalized: NormalizedProfile,
  specs: readonly RawIntervalSpec[],
): { readonly intervals: readonly NcaIntervalSummary[]; readonly defaultIntervalIndex: number } {
  const collected = specs.map((spec) => ({
    spec,
    obs: collectIntervalObservations(normalized, spec),
  }));

  const hasInteriorByIndex = collected.map(({ spec, obs }) =>
    obs.postDoseInWindowObs.some(
      (item) =>
        !areTimesEqual(item.timeHours, spec.endTimeBase) &&
        (spec.index === 0 || !areTimesEqual(item.timeHours, spec.startTimeBase)),
    ) || obs.washoutActiveObs.length > 0,
  );

  const rawSummaries = collected.map(({ spec, obs }, idx) => {
    const hasInterior = hasInteriorByIndex[idx] ?? false;
    const nextHasInterior = hasInteriorByIndex[idx + 1] ?? false;
    const endTroughIsOnlyNextPreDose =
      normalized.dosingMode === 'dosing-history' &&
      !spec.isFinalInterval &&
      !hasInterior &&
      obs.endTroughObs !== null &&
      nextHasInterior;

    let activeCount = 0;
    if (!endTroughIsOnlyNextPreDose) {
      const ids = new Set<string>();
      for (const item of obs.postDoseInWindowObs) {
        ids.add(item.id);
      }
      if (obs.startTroughObs !== null && (hasInterior || obs.postDoseInWindowObs.length > 0)) {
        ids.add(obs.startTroughObs.id);
      }
      activeCount = ids.size;
    }

    return {
      index: spec.index,
      doseNumber: spec.doseNumber,
      label: spec.label,
      doseEventId: spec.event.id,
      doseAmountMg: spec.event.amountMg,
      doseAmountDisplay: normalized.displayUnits.dose.fromBase(spec.event.amountMg),
      startTimeBase: spec.startTimeBase,
      endTimeBase: spec.endTimeBase,
      tauBase: spec.tauBase,
      startTimeDisplay: normalized.displayUnits.time.fromBase(spec.startTimeBase),
      endTimeDisplay: normalized.displayUnits.time.fromBase(spec.endTimeBase),
      tauDisplay: normalized.displayUnits.time.fromBase(spec.tauBase),
      activeObservationCount: activeCount,
      wellSampled: activeCount >= WELL_SAMPLED_INTERVAL_MIN_OBS,
      sampled: activeCount > 0,
    };
  });

  // Default: last well-sampled interval (>= 3 active Observations); fallback to most-sampled (latest tie-break)
  let defaultIntervalIndex = 0;
  const lastWellSampled = [...rawSummaries].reverse().find((s) => s.wellSampled);
  if (lastWellSampled) {
    defaultIntervalIndex = lastWellSampled.index;
  } else {
    let bestCount = -1;
    for (const summary of rawSummaries) {
      if (summary.activeObservationCount >= bestCount && summary.activeObservationCount > 0) {
        bestCount = summary.activeObservationCount;
        defaultIntervalIndex = summary.index;
      }
    }
  }

  return {
    intervals: rawSummaries.map((s) => ({
      ...s,
      isDefault: s.index === defaultIntervalIndex,
    })),
    defaultIntervalIndex,
  };
}

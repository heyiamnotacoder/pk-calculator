import { areTimesEqual } from '../profile/dosingHistory';
import {
  WELL_SAMPLED_INTERVAL_MIN_OBS,
  type NcaIntervalSummary,
  type NcaTauBoundaryMethod,
  type NcaTroughSource,
} from './ncaTypes';
import {
  isActiveNormalizedObservation,
  toQuantifiablePoint,
  type QuantifiablePoint,
} from '../profile/observation';
import {
  type AdministrationRoute,
  type NormalizedDosingEvent,
  type NormalizedObservation,
  type NormalizedProfile,
} from '../core/types';

export { isActiveNormalizedObservation, toQuantifiablePoint };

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
  readonly startTroughBlqZero: boolean;
  readonly previousIntervalLastActive: NormalizedObservation | null;
  readonly postDoseInWindowObs: readonly NormalizedObservation[];
  readonly endTroughObs: NormalizedObservation | null;
  readonly washoutActiveObs: readonly NormalizedObservation[];
  readonly windowBlqAndActiveObs: readonly NormalizedObservation[];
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
  const { dosingMode, observations, blqPolicy } = normalized;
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

  const startTroughBlqZero =
    startTroughObs === null &&
    dosingMode === 'dosing-history' &&
    spec.index > 0 &&
    blqPolicy === 'regulatory' &&
    observations.some(
      (obs) =>
        obs.dosingIntervalIndex === spec.index - 1 &&
        obs.preDoseTrough &&
        areTimesEqual(obs.timeHours, spec.startTimeBase) &&
        obs.flags.blq &&
        !obs.flags.excluded,
    );

  const prevIntervalActive =
    dosingMode === 'dosing-history' && spec.index > 0
      ? observations.filter(
          (obs) =>
            isActiveNormalizedObservation(obs) &&
            obs.dosingIntervalIndex === spec.index - 1 &&
            obs.timeHours < spec.startTimeBase &&
            !areTimesEqual(obs.timeHours, spec.startTimeBase),
        )
      : [];
  const previousIntervalLastActive =
    prevIntervalActive.length > 0 ? prevIntervalActive[prevIntervalActive.length - 1]! : null;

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
    startTroughBlqZero,
    previousIntervalLastActive,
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

export interface IntervalExtrema {
  readonly activeWindowPoints: readonly QuantifiablePoint[];
  readonly strictlyPostDoseActive: readonly QuantifiablePoint[];
  readonly isStartPreDoseTrough: boolean;
  readonly cMaxBase: number | null;
  readonly tMaxAbsBase: number | null;
  readonly tMaxRelBase: number | null;
  readonly cMinBase: number | null;
  readonly cLastBase: number | null;
  readonly tLastRelBase: number | null;
}

export function computeIntervalExtrema(
  partition: IntervalObservationPartition,
  spec: RawIntervalSpec,
  dosingMode: NormalizedProfile['dosingMode'],
  effectiveRoute: AdministrationRoute | undefined,
): IntervalExtrema {
  const windowPointMap = new Map<string, QuantifiablePoint>();
  if (partition.startTroughObs) {
    windowPointMap.set(partition.startTroughObs.id, toQuantifiablePoint(partition.startTroughObs));
  }
  for (const obs of partition.postDoseInWindowObs) {
    windowPointMap.set(obs.id, toQuantifiablePoint(obs));
  }
  const activeWindowPoints = [...windowPointMap.values()].sort(
    (a, b) => a.timeHours - b.timeHours,
  );

  const strictlyPostDoseActive = activeWindowPoints.filter(
    (pt) => pt.timeHours > spec.startTimeBase && !areTimesEqual(pt.timeHours, spec.startTimeBase),
  );
  const startPointActive =
    activeWindowPoints.find((pt) => areTimesEqual(pt.timeHours, spec.startTimeBase)) ?? null;
  const isStartPreDoseTrough =
    startPointActive !== null &&
    (dosingMode === 'steady-state-interval' || spec.index > 0) &&
    strictlyPostDoseActive.length > 0 &&
    (effectiveRoute === 'iv-bolus' ||
      strictlyPostDoseActive.some(
        (pt) => pt.concentrationBase > startPointActive.concentrationBase,
      ));

  const cMaxCandidates =
    isStartPreDoseTrough && strictlyPostDoseActive.length > 0
      ? strictlyPostDoseActive
      : activeWindowPoints;

  let cMaxBase: number | null = null;
  let tMaxAbsBase: number | null = null;
  for (const pt of cMaxCandidates) {
    if (cMaxBase === null || pt.concentrationBase > cMaxBase) {
      cMaxBase = pt.concentrationBase;
      tMaxAbsBase = pt.timeHours;
    }
  }
  const tMaxRelBase = tMaxAbsBase !== null ? tMaxAbsBase - spec.startTimeBase : null;

  let cMinBase: number | null = null;
  for (const pt of activeWindowPoints) {
    if (cMinBase === null || pt.concentrationBase < cMinBase) {
      cMinBase = pt.concentrationBase;
    }
  }

  const lastWindowPoint =
    activeWindowPoints.length > 0 ? activeWindowPoints[activeWindowPoints.length - 1]! : null;
  const cLastBase = lastWindowPoint?.concentrationBase ?? null;
  const tLastAbsBase = lastWindowPoint?.timeHours ?? null;
  const tLastRelBase = tLastAbsBase !== null ? tLastAbsBase - spec.startTimeBase : null;

  return {
    activeWindowPoints,
    strictlyPostDoseActive,
    isStartPreDoseTrough,
    cMaxBase,
    tMaxAbsBase,
    tMaxRelBase,
    cMinBase,
    cLastBase,
    tLastRelBase,
  };
}

export function resolveIntervalTrough(
  partition: IntervalObservationPartition,
  tauBoundaryMethod: NcaTauBoundaryMethod,
  cTauBase: number | null,
): { readonly cTroughBase: number | null; readonly troughSource: NcaTroughSource } {
  if (partition.endTroughObs && partition.endTroughObs.concentrationBase !== null) {
    return { cTroughBase: partition.endTroughObs.concentrationBase, troughSource: 'observed-end' };
  }
  if (partition.startTroughObs && partition.startTroughObs.concentrationBase !== null) {
    return {
      cTroughBase: partition.startTroughObs.concentrationBase,
      troughSource: 'observed-start',
    };
  }
  if (tauBoundaryMethod === 'interpolated' && cTauBase !== null) {
    return { cTroughBase: cTauBase, troughSource: 'interpolated-end' };
  }
  if (tauBoundaryMethod === 'extrapolated' && cTauBase !== null) {
    return { cTroughBase: cTauBase, troughSource: 'extrapolated-end' };
  }
  return { cTroughBase: null, troughSource: 'unavailable' };
}

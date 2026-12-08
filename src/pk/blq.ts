import { classifyObservationDosingContext, sortDosingEventsByTime } from './dosingHistory';
import { isQuantifiableObservation, sortObservationsByTime } from './observation';
import {
  BLQ_POLICIES,
  DEFAULT_BLQ_POLICY,
  DEFAULT_DOSING_MODE,
  type BlqDisposition,
  type BlqObservationPosition,
  type BlqPolicy,
  type DosingEvent,
  type DosingMode,
  type Observation,
} from './types';

export { BLQ_POLICIES, DEFAULT_BLQ_POLICY };

export function isBlqPolicy(value: unknown): value is BlqPolicy {
  return typeof value === 'string' && (BLQ_POLICIES as readonly string[]).includes(value);
}

export interface ResolveBlqPolicyOptions {
  readonly dosingMode?: DosingMode;
  readonly dosingEvents?: readonly DosingEvent[];
}

export interface ResolvedBlqObservation {
  readonly observation: Observation;
  readonly position: BlqObservationPosition;
  readonly disposition: BlqDisposition;
  readonly trapezoidalConcentration: number | null;
  readonly logLinearConcentration: number | null;
  readonly reason: string;
  readonly dosingIntervalIndex: number;
  readonly preDoseTrough: boolean;
}

export interface BlqPolicySummary {
  readonly totalBlq: number;
  readonly zeroForAucCount: number;
  readonly omittedBlqCount: number;
  readonly leadingBlqCount: number;
  readonly embeddedBlqCount: number;
  readonly trailingBlqCount: number;
}

export interface TrapezoidalPoint {
  readonly id: string;
  readonly time: number;
  readonly concentration: number;
  readonly fromBlq: boolean;
}

export interface LogLinearPoint {
  readonly id: string;
  readonly time: number;
  readonly concentration: number;
  readonly lnConcentration: number;
}

export interface BlqResolutionResult {
  readonly policy: BlqPolicy;
  readonly tMax: number | null;
  readonly cMax: number | null;
  readonly entries: readonly ResolvedBlqObservation[];
  readonly summary: BlqPolicySummary;
  readonly trapezoidalPoints: readonly TrapezoidalPoint[];
  readonly logLinearPoints: readonly LogLinearPoint[];
}

interface IntervalBlqBounds {
  readonly tMax: number | null;
  readonly firstPositiveTime: number | null;
  readonly lastPositiveTime: number | null;
}

function computeBounds(quantifiable: readonly Observation[]): IntervalBlqBounds {
  let cMax: number | null = null;
  let tMax: number | null = null;
  for (const obs of quantifiable) {
    const conc = obs.concentration as number;
    if (cMax === null || conc > cMax) {
      cMax = conc;
      tMax = obs.time;
    }
  }
  return {
    tMax,
    firstPositiveTime: quantifiable.length > 0 ? quantifiable[0]!.time : null,
    lastPositiveTime: quantifiable.length > 0 ? quantifiable[quantifiable.length - 1]!.time : null,
  };
}

export function resolveBlqPolicy(
  observations: readonly Observation[],
  policy: BlqPolicy = DEFAULT_BLQ_POLICY,
  options?: ResolveBlqPolicyOptions,
): BlqResolutionResult {
  const ordered = sortObservationsByTime(observations);
  const dosingMode: DosingMode = options?.dosingMode ?? DEFAULT_DOSING_MODE;
  const sortedDoses = options?.dosingEvents ? sortDosingEventsByTime(options.dosingEvents) : [];
  const resolvePerInterval = dosingMode === 'dosing-history' && sortedDoses.length >= 2;

  const contextById = new Map(
    ordered.map((obs) => [
      obs.id,
      classifyObservationDosingContext(obs.time, dosingMode, sortedDoses),
    ]),
  );

  const quantifiable = ordered.filter(isQuantifiableObservation);

  let cMax: number | null = null;
  let tMax: number | null = null;
  for (const obs of quantifiable) {
    const conc = obs.concentration as number;
    if (cMax === null || conc > cMax) {
      cMax = conc;
      tMax = obs.time;
    }
  }

  const globalBounds: IntervalBlqBounds = {
    tMax,
    firstPositiveTime: quantifiable.length > 0 ? quantifiable[0]!.time : null,
    lastPositiveTime: quantifiable.length > 0 ? quantifiable[quantifiable.length - 1]!.time : null,
  };

  const boundsByInterval = new Map<number, IntervalBlqBounds>();
  if (resolvePerInterval) {
    const grouped = new Map<number, Observation[]>();
    for (const obs of quantifiable) {
      const intervalIdx = contextById.get(obs.id)?.dosingIntervalIndex ?? 0;
      const bucket = grouped.get(intervalIdx);
      if (bucket) {
        bucket.push(obs);
      } else {
        grouped.set(intervalIdx, [obs]);
      }
    }
    for (const [intervalIdx, bucket] of grouped.entries()) {
      boundsByInterval.set(intervalIdx, computeBounds(bucket));
    }
  }

  const getBoundsForInterval = (intervalIdx: number): IntervalBlqBounds => {
    if (!resolvePerInterval) {
      return globalBounds;
    }
    if (intervalIdx < 0) {
      // Pre-first-dose BLQ is evaluated against Interval 0's Tmax
      return boundsByInterval.get(0) ?? { tMax: null, firstPositiveTime: null, lastPositiveTime: null };
    }
    return (
      boundsByInterval.get(intervalIdx) ?? {
        tMax: null,
        firstPositiveTime: null,
        lastPositiveTime: null,
      }
    );
  };

  const entries: ResolvedBlqObservation[] = [];
  const trapezoidalPoints: TrapezoidalPoint[] = [];
  const logLinearPoints: LogLinearPoint[] = [];

  let totalBlq = 0;
  let zeroForAucCount = 0;
  let omittedBlqCount = 0;
  let leadingBlqCount = 0;
  let embeddedBlqCount = 0;
  let trailingBlqCount = 0;

  for (const obs of ordered) {
    const ctx = contextById.get(obs.id) ?? { dosingIntervalIndex: 0, preDoseTrough: false };

    if (obs.flags.excluded) {
      entries.push({
        observation: obs,
        position: 'excluded',
        disposition: 'excluded',
        trapezoidalConcentration: null,
        logLinearConcentration: null,
        reason: 'Manually excluded from analysis.',
        dosingIntervalIndex: ctx.dosingIntervalIndex,
        preDoseTrough: ctx.preDoseTrough,
      });
      continue;
    }

    if (obs.flags.blq) {
      totalBlq += 1;
      const bounds = getBoundsForInterval(ctx.dosingIntervalIndex);
      let position: Extract<
        BlqObservationPosition,
        'leading' | 'embedded-pre-tmax' | 'embedded-post-tmax' | 'trailing'
      >;

      if (bounds.firstPositiveTime === null || obs.time < bounds.firstPositiveTime) {
        position = 'leading';
        leadingBlqCount += 1;
      } else if (bounds.lastPositiveTime !== null && obs.time > bounds.lastPositiveTime) {
        position = 'trailing';
        trailingBlqCount += 1;
      } else if (bounds.tMax !== null && obs.time < bounds.tMax) {
        position = 'embedded-pre-tmax';
        embeddedBlqCount += 1;
      } else {
        position = 'embedded-post-tmax';
        embeddedBlqCount += 1;
      }

      const isPreTmax = bounds.tMax !== null && obs.time < bounds.tMax;
      if (policy === 'regulatory' && isPreTmax) {
        zeroForAucCount += 1;
        entries.push({
          observation: obs,
          position,
          disposition: 'blq-zero-for-auc',
          trapezoidalConcentration: 0,
          logLinearConcentration: null,
          reason: resolvePerInterval
            ? 'Pre-Tmax BLQ in this dosing interval treated as 0 for trapezoidal AUC and omitted from log-linear regression (regulatory BLQ Policy).'
            : 'Pre-Tmax BLQ treated as 0 for trapezoidal AUC and omitted from log-linear regression (regulatory BLQ Policy).',
          dosingIntervalIndex: ctx.dosingIntervalIndex,
          preDoseTrough: ctx.preDoseTrough,
        });
        if (Number.isFinite(obs.time) && obs.time >= 0) {
          trapezoidalPoints.push({
            id: obs.id,
            time: obs.time,
            concentration: 0,
            fromBlq: true,
          });
        }
      } else {
        omittedBlqCount += 1;
        const reason =
          policy === 'omit-all'
            ? 'BLQ omitted from trapezoidal AUC and log-linear regression (omit-all BLQ Policy).'
            : bounds.tMax === null
              ? 'BLQ omitted (no quantifiable peak Tmax available in this dosing interval).'
              : resolvePerInterval
                ? 'Post-Tmax BLQ in this dosing interval omitted from trapezoidal AUC and log-linear regression (regulatory BLQ Policy).'
                : 'Post-Tmax BLQ omitted from trapezoidal AUC and log-linear regression (regulatory BLQ Policy).';
        entries.push({
          observation: obs,
          position,
          disposition: 'blq-omitted',
          trapezoidalConcentration: null,
          logLinearConcentration: null,
          reason,
          dosingIntervalIndex: ctx.dosingIntervalIndex,
          preDoseTrough: ctx.preDoseTrough,
        });
      }
      continue;
    }

    if (isQuantifiableObservation(obs)) {
      const conc = obs.concentration as number;
      entries.push({
        observation: obs,
        position: 'quantifiable',
        disposition: 'active',
        trapezoidalConcentration: conc,
        logLinearConcentration: conc,
        reason: 'Quantifiable positive Observation.',
        dosingIntervalIndex: ctx.dosingIntervalIndex,
        preDoseTrough: ctx.preDoseTrough,
      });
      trapezoidalPoints.push({
        id: obs.id,
        time: obs.time,
        concentration: conc,
        fromBlq: false,
      });
      logLinearPoints.push({
        id: obs.id,
        time: obs.time,
        concentration: conc,
        lnConcentration: Math.log(conc),
      });
      continue;
    }

    entries.push({
      observation: obs,
      position: 'incomplete',
      disposition: 'incomplete',
      trapezoidalConcentration: null,
      logLinearConcentration: null,
      reason: 'Incomplete or non-numeric Observation.',
      dosingIntervalIndex: ctx.dosingIntervalIndex,
      preDoseTrough: ctx.preDoseTrough,
    });
  }

  return {
    policy,
    tMax,
    cMax,
    entries,
    summary: {
      totalBlq,
      zeroForAucCount,
      omittedBlqCount,
      leadingBlqCount,
      embeddedBlqCount,
      trailingBlqCount,
    },
    trapezoidalPoints,
    logLinearPoints,
  };
}

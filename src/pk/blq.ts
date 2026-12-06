import {
  BLQ_POLICIES,
  DEFAULT_BLQ_POLICY,
  type BlqDisposition,
  type BlqObservationPosition,
  type BlqPolicy,
  type Observation,
} from './types';

export { BLQ_POLICIES, DEFAULT_BLQ_POLICY };

export function isBlqPolicy(value: unknown): value is BlqPolicy {
  return typeof value === 'string' && (BLQ_POLICIES as readonly string[]).includes(value);
}

export function sortObservationsByTime(observations: readonly Observation[]): readonly Observation[] {
  return observations
    .map((obs, index) => ({ obs, index }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.obs.time);
      const bValid = Number.isFinite(b.obs.time);
      if (aValid && bValid && a.obs.time !== b.obs.time) {
        return a.obs.time - b.obs.time;
      }
      if (aValid !== bValid) {
        return aValid ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map(({ obs }) => obs);
}

export interface ResolvedBlqObservation {
  readonly observation: Observation;
  readonly position: BlqObservationPosition;
  readonly disposition: BlqDisposition;
  readonly trapezoidalConcentration: number | null;
  readonly logLinearConcentration: number | null;
  readonly reason: string;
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

function isQuantifiableObservation(obs: Observation): boolean {
  return (
    !obs.flags.excluded &&
    !obs.flags.blq &&
    obs.concentration !== null &&
    Number.isFinite(obs.concentration) &&
    obs.concentration > 0 &&
    Number.isFinite(obs.time) &&
    obs.time >= 0
  );
}

export function resolveBlqPolicy(
  observations: readonly Observation[],
  policy: BlqPolicy = DEFAULT_BLQ_POLICY,
): BlqResolutionResult {
  const ordered = sortObservationsByTime(observations);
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

  const firstPositiveTime = quantifiable.length > 0 ? quantifiable[0]!.time : null;
  const lastPositiveTime =
    quantifiable.length > 0 ? quantifiable[quantifiable.length - 1]!.time : null;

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
    if (obs.flags.excluded) {
      entries.push({
        observation: obs,
        position: 'excluded',
        disposition: 'excluded',
        trapezoidalConcentration: null,
        logLinearConcentration: null,
        reason: 'Manually excluded from analysis.',
      });
      continue;
    }

    if (obs.flags.blq) {
      totalBlq += 1;
      let position: Extract<
        BlqObservationPosition,
        'leading' | 'embedded-pre-tmax' | 'embedded-post-tmax' | 'trailing'
      >;

      if (firstPositiveTime === null || obs.time < firstPositiveTime) {
        position = 'leading';
        leadingBlqCount += 1;
      } else if (lastPositiveTime !== null && obs.time > lastPositiveTime) {
        position = 'trailing';
        trailingBlqCount += 1;
      } else if (tMax !== null && obs.time < tMax) {
        position = 'embedded-pre-tmax';
        embeddedBlqCount += 1;
      } else {
        position = 'embedded-post-tmax';
        embeddedBlqCount += 1;
      }

      const isPreTmax = tMax !== null && obs.time < tMax;
      if (policy === 'regulatory' && isPreTmax) {
        zeroForAucCount += 1;
        entries.push({
          observation: obs,
          position,
          disposition: 'blq-zero-for-auc',
          trapezoidalConcentration: 0,
          logLinearConcentration: null,
          reason:
            'Pre-Tmax BLQ treated as 0 for trapezoidal AUC and omitted from log-linear regression (regulatory BLQ Policy).',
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
            : tMax === null
              ? 'BLQ omitted (no quantifiable peak Tmax available yet).'
              : 'Post-Tmax BLQ omitted from trapezoidal AUC and log-linear regression (regulatory BLQ Policy).';
        entries.push({
          observation: obs,
          position,
          disposition: 'blq-omitted',
          trapezoidalConcentration: null,
          logLinearConcentration: null,
          reason,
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

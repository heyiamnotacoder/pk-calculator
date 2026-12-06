import { type BlqPolicy, type BlqPolicySummary } from '../../pk';

export interface BlqPolicyControlProps {
  readonly policy: BlqPolicy;
  readonly summary: BlqPolicySummary;
  readonly onChangePolicy: (policy: BlqPolicy) => void;
}

export function BlqPolicyControl({
  policy,
  summary,
  onChangePolicy,
}: BlqPolicyControlProps) {
  const obsLabel = `${summary.totalBlq} BLQ Observation${summary.totalBlq === 1 ? '' : 's'}`;

  return (
    <div className="pk-blq-bar">
      <div className="pk-blq-control-row">
        <span className="md-field-label">BLQ Policy</span>
        <div className="md-segmented" role="group" aria-label="BLQ Policy">
          <button
            type="button"
            aria-pressed={policy === 'regulatory'}
            className={
              policy === 'regulatory'
                ? 'md-segmented-btn md-segmented-btn-active'
                : 'md-segmented-btn'
            }
            onClick={() => onChangePolicy('regulatory')}
          >
            Regulatory (Pre-Tmax = 0)
          </button>
          <button
            type="button"
            aria-pressed={policy === 'omit-all'}
            className={
              policy === 'omit-all'
                ? 'md-segmented-btn md-segmented-btn-active'
                : 'md-segmented-btn'
            }
            onClick={() => onChangePolicy('omit-all')}
          >
            Omit all BLQ
          </button>
        </div>
      </div>

      {summary.totalBlq > 0 && (
        <p className="pk-blq-summary" data-testid="blq-policy-summary">
          {policy === 'omit-all'
            ? `${obsLabel}: all ${summary.totalBlq} omitted from trapezoidal AUC & log-linear regression`
            : `${obsLabel}: ${summary.zeroForAucCount} pre-Tmax as 0 for AUC · ${summary.omittedBlqCount} post-Tmax omitted from AUC · all ${summary.totalBlq} omitted from log-linear regression`}
        </p>
      )}
    </div>
  );
}

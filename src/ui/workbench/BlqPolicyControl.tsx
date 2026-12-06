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
          {summary.totalBlq} BLQ Observation{summary.totalBlq === 1 ? '' : 's'}:{' '}
          {summary.zeroForAucCount > 0
            ? `${summary.zeroForAucCount} pre-Tmax as 0 (AUC)`
            : '0 as 0 (AUC)'}
          {' · '}
          {summary.omittedBlqCount} omitted from regression
        </p>
      )}
    </div>
  );
}

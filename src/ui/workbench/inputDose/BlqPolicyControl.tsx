import { type BlqPolicy, type BlqPolicySummary } from '../../../pk';
import { ConnectedButtonGroup, type ConnectedButtonGroupOption } from '../../components/ConnectedButtonGroup';

const BLQ_POLICY_OPTIONS: readonly ConnectedButtonGroupOption<BlqPolicy>[] = [
  { value: 'regulatory', label: 'Regulatory (Pre-Tmax = 0)' },
  { value: 'omit-all', label: 'Omit all BLQ' },
];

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
        <ConnectedButtonGroup
          label="BLQ Policy"
          options={BLQ_POLICY_OPTIONS}
          value={policy}
          onChange={onChangePolicy}
        />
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

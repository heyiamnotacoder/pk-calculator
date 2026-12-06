import { useMemo, useState } from 'react';
import {
  resolveBlqPolicy,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type ProfileGateResult,
} from '../../pk';
import { ConcentrationTimePlot } from '../charts/ConcentrationTimePlot';
import { BlqPolicyControl } from './BlqPolicyControl';

type PlotViewLayout = 'dual' | 'linear' | 'semi-log';

export interface PlotModelIdStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly onChangeBlqPolicy: (policy: BlqPolicy) => void;
  readonly onReturnToInput: () => void;
}

export function PlotModelIdStage({
  profile,
  gate,
  onChangeBlqPolicy,
  onReturnToInput,
}: PlotModelIdStageProps) {
  const [layout, setLayout] = useState<PlotViewLayout>('dual');
  const blqResolution = useMemo(
    () => resolveBlqPolicy(profile.observations, profile.blqPolicy),
    [profile.observations, profile.blqPolicy],
  );

  if (!gate.ready) {
    return (
      <section className="md-surface-card" aria-label="Plot and Model Identification">
        <h2 className="pk-card-title">Plot &amp; Model Identification Locked</h2>
        <p className="pk-card-description">
          Complete the minimal upfront inputs before plotting the Concentration–Time Profile:
        </p>
        <ul className="pk-gate-list">
          {gate.issues.map((issue) => (
            <li key={issue.code}>{issue.message}</li>
          ))}
        </ul>
        <div style={{ marginTop: 16 }}>
          <button type="button" className="md-btn md-btn-filled" onClick={onReturnToInput}>
            Return to Input &amp; Dose
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Plot and Model Identification">
      <div className="pk-stage-toolbar">
        <div>
          <h2 className="pk-card-title">Interactive Concentration–Time Plots</h2>
          <p className="pk-card-description">
            Inspect Linear and Semi-Log curvature across {gate.activeObservationCount} active
            Observations ({profile.subjectId}). Hover or focus any point for exact coordinates.
          </p>
        </div>

        <div className="md-segmented" role="group" aria-label="Plot scale layout">
          <button
            type="button"
            aria-pressed={layout === 'dual'}
            className={
              layout === 'dual'
                ? 'md-segmented-btn md-segmented-btn-active'
                : 'md-segmented-btn'
            }
            onClick={() => setLayout('dual')}
          >
            Dual View
          </button>
          <button
            type="button"
            aria-pressed={layout === 'linear'}
            className={
              layout === 'linear'
                ? 'md-segmented-btn md-segmented-btn-active'
                : 'md-segmented-btn'
            }
            onClick={() => setLayout('linear')}
          >
            Linear
          </button>
          <button
            type="button"
            aria-pressed={layout === 'semi-log'}
            className={
              layout === 'semi-log'
                ? 'md-segmented-btn md-segmented-btn-active'
                : 'md-segmented-btn'
            }
            onClick={() => setLayout('semi-log')}
          >
            Semi-Log
          </button>
        </div>
      </div>

      {blqResolution.summary.totalBlq > 0 && (
        <div className="pk-stage-blq-strip">
          <BlqPolicyControl
            policy={profile.blqPolicy}
            summary={blqResolution.summary}
            onChangePolicy={onChangeBlqPolicy}
          />
        </div>
      )}

      <div className={layout === 'dual' ? 'pk-plots-dual-wide' : 'pk-plots-pair'}>
        {(layout === 'dual' || layout === 'linear') && (
          <ConcentrationTimePlot profile={profile} scale="linear" />
        )}
        {(layout === 'dual' || layout === 'semi-log') && (
          <ConcentrationTimePlot profile={profile} scale="semi-log" />
        )}
      </div>
    </section>
  );
}

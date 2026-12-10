import { Hourglass, TriangleAlert } from 'lucide-react';
import { type ModelingFitStatus } from './modelingAnalysisReducer';

/**
 * Shown in place of a stage's results while the first Structural Model fit for the current
 * profile is running, or after it failed (ADR-0008).
 */
export function ModelingFitPlaceholder({ fitStatus }: { readonly fitStatus: ModelingFitStatus }) {
  const failed = fitStatus === 'failed';
  return (
    <section
      className="md-surface-card pk-fit-status-card"
      role="status"
      aria-label="Model fitting"
      aria-live="polite"
    >
      {failed ? (
        <TriangleAlert size={18} aria-hidden="true" />
      ) : (
        <Hourglass size={18} aria-hidden="true" />
      )}
      <p className="pk-card-description">
        {failed
          ? 'Structural Model fitting failed for this profile. Check the Observations and dose, then edit any value to retry.'
          : 'Fitting Structural Models…'}
      </p>
    </section>
  );
}

/** Small inline notice while a newer fit runs and the previous results stay on screen. */
export function ModelingUpdatingNotice({ fitStatus }: { readonly fitStatus: ModelingFitStatus }) {
  if (fitStatus !== 'pending') {
    return null;
  }
  return (
    <p className="pk-fit-status-chip" role="status" aria-label="Model fitting" aria-live="polite">
      <Hourglass size={14} aria-hidden="true" />
      Updating model fit…
    </p>
  );
}

import { isRecordedObservation, type GateIssue, type Observation } from '../../../pk';

export interface ObservationStatus {
  /** Short chip text, e.g. "10/10 observations". */
  readonly label: string;
  /** Full text for hover and screen readers: how many are included, then anything blocking modelling. */
  readonly detail: string;
}

/**
 * Included over recorded Observations. "Included" means not excluded by the user; BLQ
 * Observations stay included because the BLQ Policy, not the user, decides how they are used.
 */
export function describeObservationStatus(
  observations: readonly Observation[],
  gateIssues: readonly GateIssue[],
): ObservationStatus {
  const recorded = observations.filter(isRecordedObservation);
  const included = recorded.filter((obs) => !obs.flags.excluded).length;
  const noun = recorded.length === 1 ? 'observation' : 'observations';
  const label = `${included}/${recorded.length} ${noun}`;
  const summary = `${label} included`;
  if (gateIssues.length === 0) {
    return { label, detail: summary };
  }
  return { label, detail: `${summary}. ${gateIssues.map((issue) => issue.message).join(' ')}` };
}

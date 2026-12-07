import { type ProfileGateResult } from '../../pk';

export interface ObservationStatus {
  /** Short chip text, e.g. "10/10 observations". */
  readonly label: string;
  /** Hover text: how many are included, then anything still blocking modelling. */
  readonly detail: string;
}

type GateCounts = Pick<
  ProfileGateResult,
  'ready' | 'activeObservationCount' | 'totalObservationCount' | 'issues'
>;

export function describeObservationStatus(gate: GateCounts): ObservationStatus {
  const noun = gate.totalObservationCount === 1 ? 'observation' : 'observations';
  const label = `${gate.activeObservationCount}/${gate.totalObservationCount} ${noun}`;
  const included = `${label} included`;
  if (gate.ready || gate.issues.length === 0) {
    return { label, detail: included };
  }
  const blockers = gate.issues.map((issue) => issue.message).join(' ');
  return { label, detail: `${included}. ${blockers}` };
}

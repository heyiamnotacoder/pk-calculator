import { type BlqDisposition, type TerminalPhaseOverride } from '../../../pk';
import { type DraftObservationStatus } from '../state/observationDrafts';

export interface BadgePresentation {
  readonly label: string;
  readonly className: string;
}

const DRAFT_STATUS_BADGES: Readonly<Record<DraftObservationStatus, BadgePresentation>> = {
  empty: { label: 'Empty', className: 'pk-obs-badge pk-obs-badge-empty' },
  incomplete: { label: 'Incomplete', className: 'pk-obs-badge pk-obs-badge-empty' },
  'invalid-time': { label: 'Invalid time', className: 'pk-obs-badge pk-obs-badge-excluded' },
  blq: { label: 'BLQ', className: 'pk-obs-badge pk-obs-badge-blq' },
  excluded: { label: 'Excluded', className: 'pk-obs-badge pk-obs-badge-excluded' },
  active: { label: 'Active', className: 'pk-obs-badge pk-obs-badge-active' },
};

export function getBlqStatusBadge(disposition?: BlqDisposition): BadgePresentation {
  return disposition === 'blq-zero-for-auc'
    ? { label: 'BLQ · 0 (AUC)', className: 'pk-obs-badge pk-obs-badge-blq-zero' }
    : { label: 'BLQ · Omit', className: 'pk-obs-badge pk-obs-badge-blq' };
}

export function getDraftStatusBadge(
  status: DraftObservationStatus,
  blqDisposition?: BlqDisposition,
): BadgePresentation {
  if (status === 'blq' && blqDisposition !== undefined) {
    return getBlqStatusBadge(blqDisposition);
  }
  return DRAFT_STATUS_BADGES[status];
}

export function getTerminalPhaseBadge(
  isEligibleActive: boolean,
  inTerminalPhase: boolean,
  override: TerminalPhaseOverride,
  compact = false,
): BadgePresentation {
  if (!isEligibleActive) {
    return { label: '—', className: 'pk-obs-badge pk-obs-badge-empty' };
  }
  if (inTerminalPhase) {
    const label = compact
      ? override === 'include'
        ? 'λz · Manual'
        : 'λz · Auto'
      : override === 'include'
        ? 'Terminal (Manual)'
        : 'Terminal (Auto)';
    return { label, className: 'pk-obs-badge pk-obs-badge-terminal' };
  }
  const label = compact
    ? override === 'exclude'
      ? 'Off (Manual)'
      : 'Off'
    : override === 'exclude'
      ? 'Omitted (Manual)'
      : 'Not Terminal';
  return { label, className: 'pk-obs-badge pk-obs-badge-empty' };
}

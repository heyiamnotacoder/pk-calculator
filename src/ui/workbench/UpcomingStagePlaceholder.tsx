import { normalizeProfile, type ConcentrationTimeProfile, type ProfileGateResult } from '../../pk';
import { formatNumericValue } from '../charts/plotScales';

export interface UpcomingStagePlaceholderProps {
  readonly title: string;
  readonly description: string;
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly onReturnToInput: () => void;
}

export function UpcomingStagePlaceholder({
  title,
  description,
  profile,
  gate,
  onReturnToInput,
}: UpcomingStagePlaceholderProps) {
  const normalized = gate.ready ? normalizeProfile(profile) : null;

  return (
    <section className="md-surface-card" aria-label={title}>
      <h2 className="pk-card-title">{title}</h2>
      <p className="pk-card-description">{description}</p>

      {normalized ? (
        <div className="pk-helper-note" style={{ marginTop: 16 }}>
          Active profile <strong>{normalized.subjectId}</strong> is normalized and ready (
          {formatNumericValue(normalized.dosingEvents[0]?.amountMg ?? 0)} mg administered; AUC unit:{' '}
          <code>{normalized.displayUnits.auc.label}</code>, Clearance unit:{' '}
          <code>{normalized.displayUnits.clearance.label}</code>, Volume unit:{' '}
          <code>{normalized.displayUnits.volume.label}</code>).
        </div>
      ) : (
        <div style={{ marginTop: 16 }}>
          <button type="button" className="md-btn md-btn-tonal" onClick={onReturnToInput}>
            Go to Input &amp; Dose
          </button>
        </div>
      )}
    </section>
  );
}

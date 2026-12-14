import { type NonLinearEliminationAlert } from '../../../pk';
import { formatNumericValue } from '../../format';

export interface NonLinearEliminationBannerProps {
  readonly alert: NonLinearEliminationAlert;
}

export function NonLinearEliminationBanner({ alert }: NonLinearEliminationBannerProps) {
  if (!alert.active) {
    return null;
  }

  const vmax = alert.mmCandidate?.parameters?.vmax ?? null;
  const km = alert.mmCandidate?.parameters?.km ?? null;
  const vd = alert.mmCandidate?.parameters?.vd ?? null;

  return (
    <div
      className="pk-nonlinear-banner"
      role="alert"
      data-testid="nonlinear-elimination-banner"
    >
      <div className="pk-nonlinear-banner-header">
        <span className="pk-meta-pill pk-meta-pill-warn">Non-Linear Elimination</span>
        <strong className="pk-nonlinear-banner-title">{alert.headline}</strong>
      </div>

      <p className="pk-nonlinear-banner-body">{alert.message}</p>

      {vmax?.display !== null && vmax !== null && km?.display !== null && km !== null && (
        <div className="pk-nonlinear-banner-metrics">
          <span className="pk-nonlinear-metric-chip">
            {vmax.symbol} = {formatNumericValue(vmax.display)} {vmax.unit}
          </span>
          <span className="pk-nonlinear-metric-chip">
            {km.symbol} = {formatNumericValue(km.display)} {km.unit}
          </span>
          {vd?.display !== null && vd !== null && (
            <span className="pk-nonlinear-metric-chip">
              {vd.symbol} = {formatNumericValue(vd.display)} {vd.unit}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

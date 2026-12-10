import {
  ADMINISTRATION_ROUTE_LABELS,
  DEFAULT_DOSING_MODE,
  DOSING_MODE_LABELS,
  type AdministrationRoute,
  type ConcentrationTimeProfile,
} from '../../pk';
import { formatNumericValue } from '../format';

export interface PrintProfileDosingProps {
  readonly profile: ConcentrationTimeProfile;
  /** Route resolved by Model Identification, shown for Dosing Events that carry none. */
  readonly resolvedRoute: AdministrationRoute | null;
}

function formatQuantity(value: number | null | undefined, unit: string): string {
  return value !== null && value !== undefined && Number.isFinite(value)
    ? `${formatNumericValue(value)} ${unit}`
    : '—';
}

/**
 * Printable Report section for multi-dose profiles: Dosing Mode, Steady-State Interval τ, and the
 * Dosing History table. Single-dose profiles render nothing (the report header shows the dose).
 * Named "Profile Dosing", not "Dosage Regimen", which is the Clinical Dosing plan (GLOSSARY).
 */
export function PrintProfileDosing({ profile, resolvedRoute }: PrintProfileDosingProps) {
  const dosingMode = profile.dosingMode ?? DEFAULT_DOSING_MODE;
  const { time: timeUnit, dose: doseUnit } = profile.units;
  if (dosingMode === 'single') {
    return null;
  }
  const hasInfusions = profile.dosingEvents.some((event) => event.infusionDuration !== undefined);

  return (
    <section className="md-surface-card pk-print-profile-dosing-card" aria-label="Profile Dosing">
      <h3 className="pk-card-title">Profile Dosing</h3>
      <dl className="pk-print-meta-grid">
        <div className="pk-print-meta-item">
          <dt>Dosing Mode</dt>
          <dd data-testid="print-dosing-mode">{DOSING_MODE_LABELS[dosingMode]}</dd>
        </div>
        {dosingMode === 'steady-state-interval' && (
          <div className="pk-print-meta-item">
            <dt>Steady-State Interval (τ)</dt>
            <dd data-testid="print-steady-state-interval">
              {formatQuantity(profile.steadyStateInterval, timeUnit)}
            </dd>
          </div>
        )}
      </dl>

      {dosingMode === 'dosing-history' && (
        <div className="pk-table-wrap">
          <table className="pk-obs-table" aria-label="Dosing History">
            <thead>
              <tr>
                <th scope="col">Dose</th>
                <th scope="col">Time</th>
                <th scope="col">Amount</th>
                <th scope="col">Route</th>
                {hasInfusions && <th scope="col">Tinf</th>}
              </tr>
            </thead>
            <tbody>
              {profile.dosingEvents.map((event, index) => {
                const route = event.route ?? resolvedRoute;
                return (
                  <tr key={event.id}>
                    <td>D{index + 1}</td>
                    <td>{formatQuantity(event.time, timeUnit)}</td>
                    <td>{formatQuantity(event.amount, doseUnit)}</td>
                    <td>{route ? ADMINISTRATION_ROUTE_LABELS[route] : '—'}</td>
                    {hasInfusions && <td>{formatQuantity(event.infusionDuration, timeUnit)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

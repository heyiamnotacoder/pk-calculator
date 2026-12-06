import { type Dispatch } from 'react';
import {
  DEFAULT_TRAPEZOIDAL_RULE,
  getDerivedDisplayUnits,
  type ConcentrationTimeProfile,
  type NcaResult,
  type ProfileGateResult,
} from '../../pk';
import { formatNumericValue } from '../format';
import { NcaSummaryPanel } from './NcaSummaryPanel';
import { type WorkbenchAction } from './workbenchReducer';

export interface ParametersProofStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly nca: NcaResult | null;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

export function ParametersProofStage({
  profile,
  gate,
  nca,
  dispatch,
}: ParametersProofStageProps) {
  if (!gate.ready || !nca) {
    return (
      <section className="md-surface-card" aria-label="Parameters and Proof">
        <h2 className="pk-card-title">Parameters &amp; Derivation Trace Locked</h2>
        <p className="pk-card-description">
          Complete the minimal upfront inputs before reviewing Non-Compartmental Analysis (NCA)
          parameters:
        </p>
        <ul className="pk-gate-list">
          {gate.issues.map((issue) => (
            <li key={issue.code}>{issue.message}</li>
          ))}
        </ul>
        <div style={{ marginTop: 16 }}>
          <button
            type="button"
            className="md-btn md-btn-filled"
            onClick={() => dispatch({ type: 'SELECT_STAGE', stage: 'input-dose' })}
          >
            Return to Input &amp; Dose
          </button>
        </div>
      </section>
    );
  }

  const displayUnits = getDerivedDisplayUnits(profile.units, {
    bodyWeightKg: profile.bodyWeightKg,
    molecularWeightGPerMol: profile.molecularWeightGPerMol,
  });

  return (
    <section className="pk-stack" aria-label="Parameters and Proof">
      <NcaSummaryPanel
        nca={nca}
        trapezoidalRule={profile.trapezoidalRule ?? DEFAULT_TRAPEZOIDAL_RULE}
        onChangeTrapezoidalRule={(trapezoidalRule) =>
          dispatch({ type: 'SET_TRAPEZOIDAL_RULE', trapezoidalRule })
        }
        onResetTerminalPhase={() => dispatch({ type: 'RESET_TERMINAL_PHASE' })}
      />

      <div className="md-surface-card">
        <div className="pk-card-header">
          <div>
            <h3 className="pk-card-title">Trapezoidal Integration Audit ({nca.segments.length} Segments)</h3>
            <p className="pk-card-description">
              Segment-by-segment AUC and AUMC breakdown under the active Trapezoidal Rule. Full
              compartmental parameter tables and KaTeX Derivation Trace proofs will attach here in
              upcoming V1 slices.
            </p>
          </div>
        </div>

        <div className="pk-table-wrap">
          <table className="pk-obs-table">
            <thead>
              <tr>
                <th scope="col">Interval ({profile.units.time})</th>
                <th scope="col">C₁ → C₂ ({profile.units.concentration})</th>
                <th scope="col">Method</th>
                <th scope="col">ΔAUC ({nca.metrics.aucLast.unit})</th>
                <th scope="col">ΔAUMC ({nca.metrics.aumcInf.unit})</th>
              </tr>
            </thead>
            <tbody>
              {nca.segments.map((seg, idx) => (
                <tr key={`${seg.tStartBase}-${seg.tEndBase}-${idx}`}>
                  <td className="pk-mono-cell">
                    {formatNumericValue(displayUnits.time.fromBase(seg.tStartBase))} →{' '}
                    {formatNumericValue(displayUnits.time.fromBase(seg.tEndBase))}
                  </td>
                  <td className="pk-mono-cell">
                    {formatNumericValue(displayUnits.concentration.fromBase(seg.cStartBase))} →{' '}
                    {formatNumericValue(displayUnits.concentration.fromBase(seg.cEndBase))}
                  </td>
                  <td>
                    <span
                      className={
                        seg.method === 'log-down'
                          ? 'pk-obs-badge pk-obs-badge-terminal'
                          : 'pk-obs-badge pk-obs-badge-active'
                      }
                    >
                      {seg.method === 'log-down' ? 'Log-Down' : 'Linear'}
                    </span>
                  </td>
                  <td className="pk-mono-cell">
                    {formatNumericValue(displayUnits.auc.fromBase(seg.aucBase))}
                  </td>
                  <td className="pk-mono-cell">
                    {formatNumericValue(displayUnits.aumc.fromBase(seg.aumcBase))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

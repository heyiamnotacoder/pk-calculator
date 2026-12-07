import { type Dispatch } from 'react';
import {
  isManualModelOverride,
  selectActiveFeathering,
  type ConcentrationTimeProfile,
  type DerivationTraceSection,
  type NcaResult,
  type ProfileGateResult,
} from '../../pk';
import { formatNumericValue } from '../format';
import { CompartmentalParametersPanel } from './CompartmentalParametersPanel';
import { DerivationTracePanel } from './DerivationTracePanel';
import { NcaSummaryPanel } from './NcaSummaryPanel';
import { type ModelingViewContext } from './PlotModelIdStage';
import { type WorkbenchAction } from './workbenchReducer';

export interface ParametersProofStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly nca: NcaResult | null;
  readonly modelingContext: ModelingViewContext;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

export function ParametersProofStage({
  profile,
  gate,
  nca,
  modelingContext,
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

  const { modeling, activeCandidate, modelOverride } = modelingContext;
  const isManualOverride = isManualModelOverride(modeling, activeCandidate, modelOverride);
  const activeFeathering = selectActiveFeathering(modeling, activeCandidate);

  const traceSections: DerivationTraceSection[] = [
    ...nca.derivationTrace.sections,
    ...(activeFeathering ? activeFeathering.derivationTrace.sections : []),
    ...(modeling ? modeling.derivationTrace.sections : []),
    ...(activeCandidate ? activeCandidate.derivationTrace.sections : []),
  ];

  return (
    <section className="pk-stack" aria-label="Parameters and Proof">
      {modeling && activeCandidate && (
        <CompartmentalParametersPanel
          candidate={activeCandidate}
          weightingScheme={modeling.weightingScheme}
          isManualOverride={isManualOverride}
        />
      )}

      <NcaSummaryPanel
        nca={nca}
        onChangeTrapezoidalRule={(trapezoidalRule) =>
          dispatch({ type: 'SET_TRAPEZOIDAL_RULE', trapezoidalRule })
        }
        onResetTerminalPhase={() => dispatch({ type: 'RESET_TERMINAL_PHASE' })}
      />

      <DerivationTracePanel
        title="Derivation Trace (Show Your Work)"
        description="Deterministic, hand-verifiable mathematical proof emitted directly by the PK engine across NCA, Feathering, Model Identification, and Structural Model parameter conversions."
        sections={traceSections}
        initialExpandedIds={['nca-terminal-phase']}
        testId="parameters-derivation-trace"
      />

      <div className="md-surface-card">
        <div className="pk-card-header">
          <div>
            <h3 className="pk-card-title">Trapezoidal Integration Audit ({nca.segments.length} Segments)</h3>
            <p className="pk-card-description">
              Segment-by-segment AUC and AUMC breakdown under the active Trapezoidal Rule.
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
                    {formatNumericValue(seg.tStartDisplay)} → {formatNumericValue(seg.tEndDisplay)}
                  </td>
                  <td className="pk-mono-cell">
                    {formatNumericValue(seg.cStartDisplay)} → {formatNumericValue(seg.cEndDisplay)}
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
                  <td className="pk-mono-cell">{formatNumericValue(seg.aucDisplay)}</td>
                  <td className="pk-mono-cell">{formatNumericValue(seg.aumcDisplay)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

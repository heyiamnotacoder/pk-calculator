import { type Dispatch } from 'react';
import { ArrowRight, Download, FileSpreadsheet, Printer } from 'lucide-react';
import {
  isManualModelOverride,
  selectActiveFeathering,
  type ConcentrationTimeProfile,
  type DerivationTraceSection,
  type NcaResult,
  type ProfileGateResult,
} from '../../../pk';
import { ModelingFitPlaceholder, ModelingUpdatingNotice } from '../../modeling/ModelingFitStatus';
import { CompartmentalParametersPanel } from './CompartmentalParametersPanel';
import { DerivationTracePanel } from '../derivationTrace/DerivationTracePanel';
import { NcaSummaryPanel } from './NcaSummaryPanel';
import { type ModelingViewContext } from '../plotModelId/PlotModelIdStage';
import { TrapezoidalAuditTable } from './TrapezoidalAuditTable';
import { type WorkbenchAction } from '../state/workbenchReducer';

export interface ParametersExportActions {
  readonly onExportCsv: () => void;
  readonly onExportSnapshot: () => void;
  readonly onOpenPrintReport: () => void;
}

export interface ParametersProofStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly nca: NcaResult | null;
  readonly modelingContext: ModelingViewContext;
  readonly exportActions: ParametersExportActions;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function collectProfileDerivationTraceSections(
  nca: NcaResult,
  modelingContext: Pick<ModelingViewContext, 'modeling' | 'activeCandidate'>,
): DerivationTraceSection[] {
  const { modeling, activeCandidate } = modelingContext;
  const activeFeathering = selectActiveFeathering(modeling, activeCandidate);
  return [
    ...nca.derivationTrace.sections,
    ...(activeFeathering ? activeFeathering.derivationTrace.sections : []),
    ...(modeling ? modeling.derivationTrace.sections : []),
    ...(activeCandidate ? activeCandidate.derivationTrace.sections : []),
  ];
}

export function ParametersProofStage({
  profile,
  gate,
  nca,
  modelingContext,
  exportActions,
  dispatch,
}: ParametersProofStageProps) {
  if (!gate.ready) {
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

  if (!nca) {
    return <ModelingFitPlaceholder fitStatus={modelingContext.fitStatus} />;
  }

  const { modeling, activeCandidate, modelOverride, fitStatus } = modelingContext;
  // While a newer fit runs, the visible fit belongs to the previous profile; don't export a mix.
  const exportsBlocked = fitStatus === 'pending';
  const isManualOverride = isManualModelOverride(modeling, activeCandidate, modelOverride);
  const traceSections = collectProfileDerivationTraceSections(nca, modelingContext);

  return (
    <section className="pk-stack" aria-label="Parameters and Proof">
      <div className="md-surface-card pk-export-bar pk-no-print" data-testid="parameters-export-bar">
        <div>
          <h2 className="pk-card-title">Exports &amp; Reproducibility</h2>
          <p className="pk-card-description">
            Download parameter tables (CSV), deterministic workspace snapshots (JSON), or open the
            consolidated Print / Save-as-PDF report.
          </p>
          <ModelingUpdatingNotice fitStatus={fitStatus} />
        </div>
        <div className="pk-export-actions-row">
          <div className="pk-export-btn-group" role="group" aria-label="Export actions">
            <button
              type="button"
              className="md-btn md-btn-filled"
              onClick={exportActions.onExportCsv}
              disabled={exportsBlocked}
            >
              <FileSpreadsheet size={15} aria-hidden="true" />
              Export Parameters CSV
            </button>
            <button
              type="button"
              className="md-btn md-btn-tonal"
              onClick={exportActions.onExportSnapshot}
            >
              <Download size={15} aria-hidden="true" />
              Export Snapshot (JSON)
            </button>
            <button
              type="button"
              className="md-btn md-btn-outlined"
              onClick={exportActions.onOpenPrintReport}
              disabled={exportsBlocked}
            >
              <Printer size={15} aria-hidden="true" />
              Print / Save as PDF
            </button>
          </div>
          <button
            type="button"
            className="md-btn md-btn-filled pk-export-next-btn"
            onClick={() => dispatch({ type: 'SELECT_STAGE', stage: 'clinical-dosing' })}
          >
            Continue to Clinical Dosing
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {modeling && activeCandidate && (
        <CompartmentalParametersPanel
          candidate={activeCandidate}
          weightingScheme={modeling.weightingScheme}
          isManualOverride={isManualOverride}
          timeUnit={profile.units.time}
        />
      )}

      <NcaSummaryPanel
        nca={nca}
        onChangeTrapezoidalRule={(trapezoidalRule) =>
          dispatch({ type: 'SET_TRAPEZOIDAL_RULE', trapezoidalRule })
        }
        onResetTerminalPhase={() => dispatch({ type: 'RESET_TERMINAL_PHASE' })}
        onSelectInterval={(intervalIndex) =>
          dispatch({ type: 'SET_NCA_INTERVAL_INDEX', intervalIndex })
        }
        onToggleSteadyStateConfirmation={() =>
          dispatch({ type: 'TOGGLE_NCA_STEADY_STATE_CONFIRMATION' })
        }
      />

      <DerivationTracePanel
        title="Derivation Trace (Show Your Work)"
        description="Deterministic, hand-verifiable mathematical proof emitted directly by the PK engine across NCA, Feathering, Model Identification, and Structural Model parameter conversions."
        sections={traceSections}
        extraTiles={[
          {
            id: 'trapezoidal-integration-audit',
            title: nca.multiDose
              ? `Trapezoidal Integration Audit (${nca.multiDose.activeInterval.label} · ${nca.segments.length} Segments)`
              : `Trapezoidal Integration Audit (${nca.segments.length} Segments)`,
            subtitle: nca.multiDose
              ? `Segment-by-segment AUC₀→τ and AUMC₀→τ breakdown over ${nca.multiDose.activeInterval.label}`
              : 'Segment-by-segment AUC and AUMC breakdown under the active Trapezoidal Rule',
            badges: [
              nca.trapezoidalRule === 'linear-up-log-down'
                ? 'Linear-Up / Log-Down'
                : 'Linear Trapezoidal',
              `${nca.segments.length} Segments`,
            ],
            content: <TrapezoidalAuditTable nca={nca} units={profile.units} />,
          },
        ]}
        testId="parameters-derivation-trace"
      />
    </section>
  );
}

import { useMemo } from 'react';
import {
  ADMINISTRATION_ROUTE_LABELS,
  CLINICAL_DOSING_DISCLAIMER,
  extractLinkedLinearParameters,
  extractLinkedMichaelisMentenParameters,
  isManualModelOverride,
  selectActiveFeathering,
  type ConcentrationTimeProfile,
  type DerivationTraceSection,
  type NcaResult,
} from '../../pk';
import { ConcentrationTimePlot } from '../charts/ConcentrationTimePlot';
import { RegimenPreviewPlot } from '../charts/RegimenPreviewPlot';
import { ResidualDiagnosticsPlot } from '../charts/ResidualDiagnosticsPlot';
import { type PlotModelOverlay } from '../charts/plotScales';
import { useExportAdapter } from '../export/ExportProvider';
import { formatNumericValue } from '../format';
import { CompartmentalParametersPanel } from './CompartmentalParametersPanel';
import { DerivationTracePanel } from './DerivationTracePanel';
import { NcaSummaryPanel } from './NcaSummaryPanel';
import { type ModelingViewContext } from './PlotModelIdStage';
import { selectActiveClinicalDosingView } from './clinicalDosingViewSelector';
import { selectActiveMmClinicalDosingView } from './mmClinicalDosingViewSelector';
import { WEIGHTING_SCHEME_LABELS } from './modelingLabels';
import { type ClinicalDosingState } from './clinicalDosingReducer';

export interface PrintableReportActions {
  readonly onExportCsv: () => void;
  readonly onExportSnapshot: () => void;
  readonly onClose: () => void;
}

export interface PrintableReportProps {
  readonly profile: ConcentrationTimeProfile;
  readonly nca: NcaResult;
  readonly modelingContext: ModelingViewContext;
  readonly clinicalDosing: ClinicalDosingState;
  readonly actions: PrintableReportActions;
}

const NOOP = () => undefined;

export function PrintableReport({
  profile,
  nca,
  modelingContext,
  clinicalDosing,
  actions,
}: PrintableReportProps) {
  const exportAdapter = useExportAdapter();
  const { modeling, activeCandidate, modelOverride, showFeatheringOverlay } = modelingContext;
  const isManualOverride = isManualModelOverride(modeling, activeCandidate, modelOverride);
  const activeFeathering = useMemo(
    () => selectActiveFeathering(modeling, activeCandidate),
    [modeling, activeCandidate],
  );

  const modelOverlay = useMemo<PlotModelOverlay | null>(
    () =>
      modeling
        ? {
            activeCandidate,
            feathering: activeFeathering,
            showFeathering: showFeatheringOverlay,
          }
        : null,
    [modeling, activeCandidate, activeFeathering, showFeatheringOverlay],
  );

  const linearSimulation = useMemo(() => {
    const linked = extractLinkedLinearParameters(profile, activeCandidate);
    return selectActiveClinicalDosingView(clinicalDosing, linked).simulation;
  }, [profile, activeCandidate, clinicalDosing]);

  const mmSimulation = useMemo(() => {
    const linked = extractLinkedMichaelisMentenParameters(profile, activeCandidate);
    return selectActiveMmClinicalDosingView(clinicalDosing, linked).simulation;
  }, [profile, activeCandidate, clinicalDosing]);

  const activeSimulation =
    clinicalDosing.mode === 'michaelis-menten' ? mmSimulation : linearSimulation;

  const traceSections: DerivationTraceSection[] = [
    ...nca.derivationTrace.sections,
    ...(activeFeathering ? activeFeathering.derivationTrace.sections : []),
    ...(modeling ? modeling.derivationTrace.sections : []),
    ...(activeCandidate ? activeCandidate.derivationTrace.sections : []),
  ];

  const primaryDose = profile.dosingEvents[0];
  const resolvedRoute = activeCandidate?.route ?? modeling?.routeInference.resolvedRoute ?? null;
  const activeWeighting = modeling?.weightingScheme ?? profile.weightingScheme ?? '1/c2';

  return (
    <article
      className="pk-print-report pk-stack"
      data-testid="printable-report"
      aria-label="Printable Pharmacokinetic Analysis Report"
    >
      <div className="md-surface-card pk-print-toolbar pk-no-print">
        <div>
          <h2 className="pk-card-title">Print / Save-as-PDF Report Preview</h2>
          <p className="pk-card-description">
            Consolidated audit report containing profile summary, Linear/Semi-Log/Residual plots,
            NCA and Structural Model parameters, and the complete expanded KaTeX Derivation Trace.
          </p>
        </div>

        <div className="pk-export-btn-group">
          <button
            type="button"
            className="md-btn md-btn-filled"
            onClick={() => exportAdapter.print()}
          >
            Print / Save as PDF
          </button>
          <button type="button" className="md-btn md-btn-tonal" onClick={actions.onExportCsv}>
            Export Parameters CSV
          </button>
          <button
            type="button"
            className="md-btn md-btn-outlined"
            onClick={actions.onExportSnapshot}
          >
            Export JSON Snapshot
          </button>
          <button type="button" className="md-btn md-btn-text" onClick={actions.onClose}>
            Back to Workbench
          </button>
        </div>
      </div>

      <header className="md-surface-card pk-print-summary-card">
        <div className="pk-card-header">
          <div>
            <h2 className="pk-print-report-title">
              PK Calculator — Pharmacokinetic Analysis Report
            </h2>
            <p className="pk-card-description">
              Deterministic Single-Profile Analysis · Subject {profile.subjectId}
              {profile.label ? ` (${profile.label})` : ''}
            </p>
          </div>
          {activeCandidate && (
            <span className="pk-meta-pill pk-meta-pill-auto">{activeCandidate.label}</span>
          )}
        </div>

        <dl className="pk-print-meta-grid">
          <div className="pk-print-meta-item">
            <dt>Subject ID</dt>
            <dd>{profile.subjectId}</dd>
          </div>
          <div className="pk-print-meta-item">
            <dt>Administered Dose</dt>
            <dd>
              {primaryDose?.amount !== null && primaryDose?.amount !== undefined
                ? `${formatNumericValue(primaryDose.amount)} ${profile.units.dose}`
                : '—'}
              {profile.bodyWeightKg !== null ? ` (${formatNumericValue(profile.bodyWeightKg)} kg)` : ''}
            </dd>
          </div>
          <div className="pk-print-meta-item">
            <dt>Administration Route</dt>
            <dd>{resolvedRoute ? ADMINISTRATION_ROUTE_LABELS[resolvedRoute] : '—'}</dd>
          </div>
          <div className="pk-print-meta-item">
            <dt>Units</dt>
            <dd>
              {profile.units.concentration} vs. {profile.units.time}
            </dd>
          </div>
          <div className="pk-print-meta-item">
            <dt>BLQ Policy</dt>
            <dd>{profile.blqPolicy === 'regulatory' ? 'Regulatory (0 pre-Tmax)' : 'Omit All'}</dd>
          </div>
          <div className="pk-print-meta-item">
            <dt>Trapezoidal Rule</dt>
            <dd>
              {nca.trapezoidalRule === 'linear-up-log-down'
                ? 'Linear-Up / Log-Down'
                : 'Linear Trapezoidal'}
            </dd>
          </div>
          <div className="pk-print-meta-item">
            <dt>Weighting Scheme</dt>
            <dd>{WEIGHTING_SCHEME_LABELS[activeWeighting]}</dd>
          </div>
          <div className="pk-print-meta-item">
            <dt>Observations</dt>
            <dd>
              {profile.observations.length} total (
              {profile.observations.filter((obs) => obs.flags.excluded).length} excluded)
            </dd>
          </div>
        </dl>

        <p className="pk-print-disclaimer">{CLINICAL_DOSING_DISCLAIMER}</p>
      </header>

      <section className="pk-print-plots-section" aria-label="Report Concentration-Time Plots">
        <div className="pk-plots-dual-wide">
          <ConcentrationTimePlot
            profile={profile}
            scale="linear"
            terminalPhase={nca.terminalPhase}
            modelOverlay={modelOverlay}
          />
          <ConcentrationTimePlot
            profile={profile}
            scale="semi-log"
            terminalPhase={nca.terminalPhase}
            modelOverlay={modelOverlay}
          />
        </div>
      </section>

      {modeling && activeCandidate && (
        <ResidualDiagnosticsPlot
          candidate={activeCandidate}
          weightingScheme={modeling.weightingScheme}
          units={profile.units}
        />
      )}

      {activeSimulation && <RegimenPreviewPlot simulation={activeSimulation} />}

      {modeling && activeCandidate && (
        <CompartmentalParametersPanel
          candidate={activeCandidate}
          weightingScheme={modeling.weightingScheme}
          isManualOverride={isManualOverride}
        />
      )}

      <NcaSummaryPanel
        nca={nca}
        onChangeTrapezoidalRule={NOOP}
        onResetTerminalPhase={NOOP}
      />

      <DerivationTracePanel
        title="Derivation Trace (Complete Audit Proof)"
        description="Deterministic mathematical derivations for NCA, Feathering, Model Identification, and Structural Model parameters."
        sections={traceSections}
        defaultExpandAll
        testId="print-derivation-trace"
      />
    </article>
  );
}

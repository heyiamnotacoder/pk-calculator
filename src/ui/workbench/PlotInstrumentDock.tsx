import { type Dispatch } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  isCandidateMichaelisMenten,
  type ConcentrationTimeProfile,
  type ModelCandidateResult,
  type ModelIdentificationResult,
  type NcaResult,
} from '../../pk';
import { formatNumericValue } from '../format';
import { KatexFormula } from '../math/KatexFormula';
import {
  STRUCTURAL_MODEL_EQUATIONS,
  WEIGHTING_SCHEME_LABELS,
} from './modelingLabels';
import {
  PostPlotRouteControls,
  type PostPlotControlInputs,
} from './PostPlotRouteControls';
import { type WorkbenchAction } from './workbenchReducer';

export interface PlotInstrumentDockProps {
  readonly profile: ConcentrationTimeProfile;
  readonly nca: NcaResult;
  readonly modeling: ModelIdentificationResult | null;
  readonly activeCandidate: ModelCandidateResult | null;
  readonly postPlotInputs: PostPlotControlInputs;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

interface DockMetricItem {
  readonly label: string;
  readonly value: string;
  readonly unit: string;
  readonly dotClass: string;
}

function buildDockMetrics(
  nca: NcaResult,
  activeCandidate: ModelCandidateResult | null,
): readonly DockMetricItem[] {
  const params = activeCandidate?.parameters ?? null;
  const isMm = isCandidateMichaelisMenten(activeCandidate);

  if (isMm && params) {
    return [
      {
        label: params.vmax?.symbol ?? 'Vmax',
        value: params.vmax?.display !== null && params.vmax?.display !== undefined
          ? formatNumericValue(params.vmax.display)
          : '—',
        unit: params.vmax?.unit ?? '',
        dotClass: 'pk-metric-dot',
      },
      {
        label: params.km?.symbol ?? 'Km',
        value: params.km?.display !== null && params.km?.display !== undefined
          ? formatNumericValue(params.km.display)
          : '—',
        unit: params.km?.unit ?? '',
        dotClass: 'pk-metric-dot pk-metric-dot-caution',
      },
      {
        label: params.vd?.symbol ?? 'Vd',
        value: params.vd?.display !== null && params.vd?.display !== undefined
          ? formatNumericValue(params.vd.display)
          : '—',
        unit: params.vd?.unit ?? '',
        dotClass: 'pk-metric-dot pk-metric-dot-primary',
      },
      {
        label: 'Weighted R²',
        value: activeCandidate?.metrics ? activeCandidate.metrics.weightedR2.toFixed(4) : '—',
        unit: '',
        dotClass: 'pk-metric-dot pk-metric-dot-secondary',
      },
    ];
  }

  const clParam = params?.cl;
  const volParam = params?.vss ?? params?.vd ?? params?.vc;
  const tHalfParam =
    params?.tHalfGamma?.display !== null && params?.tHalfGamma?.display !== undefined
      ? params.tHalfGamma
      : params?.tHalfBeta;

  return [
    {
      label: clParam?.symbol ?? (nca.apparentParameters ? 'CL/F' : 'CL'),
      value:
        clParam?.display !== null && clParam?.display !== undefined
          ? formatNumericValue(clParam.display)
          : nca.metrics.cl.display !== null
            ? formatNumericValue(nca.metrics.cl.display)
            : '—',
      unit: clParam?.unit ?? nca.metrics.cl.unit,
      dotClass: 'pk-metric-dot',
    },
    {
      label: volParam?.symbol ?? (nca.apparentParameters ? 'Vz/F' : 'Vss'),
      value:
        volParam?.display !== null && volParam?.display !== undefined
          ? formatNumericValue(volParam.display)
          : nca.metrics.vss.display !== null
            ? formatNumericValue(nca.metrics.vss.display)
            : nca.metrics.vz.display !== null
              ? formatNumericValue(nca.metrics.vz.display)
              : '—',
      unit: volParam?.unit ?? (nca.metrics.vss.display !== null ? nca.metrics.vss.unit : nca.metrics.vz.unit),
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      label: tHalfParam?.symbol ?? 't½',
      value:
        tHalfParam?.display !== null && tHalfParam?.display !== undefined
          ? formatNumericValue(tHalfParam.display)
          : nca.metrics.halfLife.display !== null
            ? formatNumericValue(nca.metrics.halfLife.display)
            : '—',
      unit: tHalfParam?.unit ?? nca.metrics.halfLife.unit,
      dotClass: 'pk-metric-dot pk-metric-dot-terminal',
    },
    {
      label: nca.multiDose ? 'AUC₀→τ' : 'AUC₀→∞',
      value:
        (nca.multiDose ? nca.metrics.aucTau.display : nca.metrics.aucInf.display) !== null
          ? formatNumericValue(
              (nca.multiDose ? nca.metrics.aucTau.display : nca.metrics.aucInf.display)!,
            )
          : '—',
      unit: nca.multiDose ? nca.metrics.aucTau.unit : nca.metrics.aucInf.unit,
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
  ];
}

export function PlotInstrumentDock({
  profile,
  nca,
  modeling,
  activeCandidate,
  postPlotInputs,
  dispatch,
}: PlotInstrumentDockProps) {
  const equationLatex = activeCandidate
    ? STRUCTURAL_MODEL_EQUATIONS[activeCandidate.modelId]
    : null;
  const dockMetrics = buildDockMetrics(nca, activeCandidate);

  return (
    <div className="md-surface-card pk-instrument-dock pk-sticky-pane pk-metrics-host">
      <div className="pk-dock-header">
        <span className="pk-dock-kicker">
          <span className="pk-metric-dot" aria-hidden="true" />
          {activeCandidate ? 'Active Structural Model' : 'Non-Compartmental Profile'}
        </span>
        <h2 className="pk-dock-title">
          {activeCandidate ? activeCandidate.shortLabel : profile.subjectId}
        </h2>
        <p className="pk-dock-subtitle">
          {activeCandidate
            ? `${activeCandidate.label} · ${modeling ? WEIGHTING_SCHEME_LABELS[modeling.weightingScheme] : '1/C²'} weighting`
            : `${profile.subjectId} · NCA inspection`}
        </p>
      </div>

      {equationLatex && (
        <div className="pk-equation-well" aria-label="Active model governing equation">
          <KatexFormula latex={equationLatex} displayMode />
        </div>
      )}

      <div className="pk-open-metrics-grid" data-count={dockMetrics.length}>
        {dockMetrics.map((metric) => (
          <div key={metric.label} className="pk-open-metric">
            <div className="pk-open-metric-label-row">
              <span className={metric.dotClass} aria-hidden="true" />
              <span>{metric.label}</span>
            </div>
            <div className="pk-open-metric-value-row">
              <span className="pk-open-metric-value">{metric.value}</span>
              {metric.unit && <span className="pk-open-metric-unit">{metric.unit}</span>}
            </div>
          </div>
        ))}
      </div>

      {modeling && (
        <>
          <div className="pk-dock-divider" aria-hidden="true" />
          <PostPlotRouteControls
            modeling={modeling}
            activeCandidate={activeCandidate}
            timeUnit={profile.units.time}
            inputs={postPlotInputs}
            embedded
            dispatch={dispatch}
          />
        </>
      )}

      <div className="pk-dock-divider" aria-hidden="true" />
      <button
        type="button"
        className="md-btn md-btn-filled w-full"
        onClick={() => dispatch({ type: 'SELECT_STAGE', stage: 'parameters-proof' })}
      >
        Continue to Parameters &amp; Proof
        <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
      </button>
    </div>
  );
}

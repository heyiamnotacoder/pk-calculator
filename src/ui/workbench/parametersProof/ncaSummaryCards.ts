import { type NcaMetricValue, type NcaResult } from '../../../pk';

export interface NcaMetricCardSpec {
  readonly key: string;
  readonly symbol: string;
  readonly name: string;
  readonly metric: NcaMetricValue;
  readonly dotClass?: string;
  readonly highlightWarning?: boolean;
}

export function buildSingleDoseNcaCards(nca: NcaResult): readonly NcaMetricCardSpec[] {
  const { metrics, warnings, apparentParameters, extravascularRoute, infusionMrtAdjusted } = nca;
  const highExtrap = warnings.some((warning) => warning.code === 'HIGH_AUC_EXTRAPOLATION');

  return [
    {
      key: 'cMax',
      symbol: 'Cmax',
      name: 'Peak concentration',
      metric: metrics.cMax,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      key: 'tMax',
      symbol: 'Tmax',
      name: 'Time of peak',
      metric: metrics.tMax,
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
    {
      key: 'aucLast',
      symbol: 'AUC₀→t',
      name: 'Area to Tlast',
      metric: metrics.aucLast,
      dotClass: 'pk-metric-dot',
    },
    {
      key: 'aucInf',
      symbol: 'AUC₀→∞',
      name: 'Total extrapolated AUC',
      metric: metrics.aucInf,
      dotClass: 'pk-metric-dot',
    },
    {
      key: 'percentAucExtrap',
      symbol: '%AUC_extrap',
      name: 'Extrapolated fraction',
      metric: metrics.percentAucExtrap,
      dotClass: highExtrap
        ? 'pk-metric-dot pk-metric-dot-caution'
        : 'pk-metric-dot pk-metric-dot-secondary',
      highlightWarning: highExtrap,
    },
    {
      key: 'aumcInf',
      symbol: 'AUMC₀→∞',
      name: 'First moment area',
      metric: metrics.aumcInf,
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
    {
      key: 'mrt',
      symbol: 'MRT',
      name: infusionMrtAdjusted ? 'Mean residence time (Tinf/2 adj.)' : 'Mean residence time',
      metric: metrics.mrt,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      key: 'lambdaZ',
      symbol: 'λz',
      name: 'Terminal rate constant',
      metric: metrics.lambdaZ,
      dotClass: 'pk-metric-dot pk-metric-dot-terminal',
    },
    {
      key: 'halfLife',
      symbol: 't½',
      name: 'Terminal half-life',
      metric: metrics.halfLife,
      dotClass: 'pk-metric-dot pk-metric-dot-terminal',
    },
    {
      key: 'cl',
      symbol: apparentParameters ? 'CL/F' : 'CL',
      name: apparentParameters ? 'Apparent clearance' : 'Total clearance',
      metric: metrics.cl,
      dotClass: 'pk-metric-dot',
    },
    {
      key: 'vz',
      symbol: apparentParameters ? 'Vz/F' : 'Vz',
      name: apparentParameters ? 'Apparent terminal volume' : 'Terminal volume',
      metric: metrics.vz,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      key: 'vss',
      symbol: 'Vss',
      name: extravascularRoute
        ? 'N/A for extravascular (MAT unknown)'
        : 'Steady-state volume',
      metric: metrics.vss,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
  ];
}

export function buildMultiDoseNcaCards(nca: NcaResult): readonly NcaMetricCardSpec[] {
  const { metrics, apparentParameters, multiDose } = nca;
  const isSteadyState = multiDose?.steadyStateConfirmed ?? false;
  const tauUnavailable = multiDose?.tauBoundaryMethod === 'unavailable';
  const ssSuffix = isSteadyState ? ',ss' : '';

  const tauMethodNote =
    multiDose?.tauBoundaryMethod === 'extrapolated'
      ? 'Extrapolated to τ via λz'
      : multiDose?.tauBoundaryMethod === 'interpolated'
        ? 'Interpolated at exact τ'
        : tauUnavailable
          ? 'Unavailable (λz needed for τ)'
          : 'Dosing-interval exposure';

  const troughNote =
    multiDose?.troughSource === 'observed-end'
      ? 'Observed end-of-interval trough'
      : multiDose?.troughSource === 'observed-start'
        ? 'Observed pre-dose trough'
        : multiDose?.troughSource === 'interpolated-end'
          ? 'Interpolated at exact τ'
          : multiDose?.troughSource === 'extrapolated-end'
            ? 'Extrapolated to τ via λz'
            : 'Trough concentration';

  return [
    {
      key: 'aucTau',
      symbol: 'AUC₀→τ',
      name: tauMethodNote,
      metric: metrics.aucTau,
      dotClass: tauUnavailable ? 'pk-metric-dot pk-metric-dot-caution' : 'pk-metric-dot',
      highlightWarning: tauUnavailable,
    },
    {
      key: 'cMax',
      symbol: `Cmax${ssSuffix}`,
      name: 'Interval peak concentration',
      metric: metrics.cMax,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      key: 'tMax',
      symbol: `Tmax${ssSuffix}`,
      name: 'Relative to interval dose',
      metric: metrics.tMax,
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
    {
      key: 'cMin',
      symbol: `Cmin${ssSuffix}`,
      name: 'Interval minimum observed',
      metric: metrics.cMin,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      key: 'cTrough',
      symbol: 'Ctrough',
      name: troughNote,
      metric: metrics.cTrough,
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
    {
      key: 'cAvg',
      symbol: 'Cavg',
      name: 'Average conc (AUC₀→τ / τ)',
      metric: metrics.cAvg,
      dotClass: 'pk-metric-dot',
    },
    {
      key: 'ptf',
      symbol: '%PTF',
      name: 'Peak-to-trough fluctuation',
      metric: metrics.ptf,
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
    {
      key: 'swing',
      symbol: 'Swing',
      name: 'Relative excursion above Cmin',
      metric: metrics.swing,
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
    {
      key: 'lambdaZ',
      symbol: 'λz',
      name: 'Interval terminal rate',
      metric: metrics.lambdaZ,
      dotClass: 'pk-metric-dot pk-metric-dot-terminal',
    },
    {
      key: 'halfLife',
      symbol: 't½',
      name: 'Interval terminal half-life',
      metric: metrics.halfLife,
      dotClass: 'pk-metric-dot pk-metric-dot-terminal',
    },
    {
      key: 'clSs',
      symbol: apparentParameters ? 'CLss/F' : 'CLss',
      name: isSteadyState
        ? apparentParameters
          ? 'Apparent steady-state clearance'
          : 'Steady-state clearance'
        : 'Withheld (steady state unconfirmed)',
      metric: metrics.clSs,
      dotClass: isSteadyState ? 'pk-metric-dot' : 'pk-metric-dot pk-metric-dot-caution',
      highlightWarning: !isSteadyState,
    },
    {
      key: 'vzSs',
      symbol: apparentParameters ? 'Vz,ss/F' : 'Vz,ss',
      name: isSteadyState
        ? apparentParameters
          ? 'Apparent steady-state volume'
          : 'Steady-state terminal volume'
        : 'Requires confirmed CLss & λz',
      metric: metrics.vzSs,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
  ];
}

export function buildAccumulationNcaCards(nca: NcaResult): readonly NcaMetricCardSpec[] {
  const acc = nca.multiDose?.accumulation;
  if (!acc) {
    return [];
  }
  const activeLabel = nca.multiDose?.activeInterval.label ?? 'Target';
  return [
    {
      key: 'racAuc',
      symbol: 'Rac (AUC)',
      name: `${activeLabel} / D1 AUC₀→τ ratio`,
      metric: acc.racAuc,
      dotClass: 'pk-metric-dot',
    },
    {
      key: 'racCMax',
      symbol: 'Rac (Cmax)',
      name: `${activeLabel} / D1 Cmax ratio`,
      metric: acc.racCMax,
      dotClass: 'pk-metric-dot pk-metric-dot-primary',
    },
    {
      key: 'refAucTau',
      symbol: 'D1 AUC₀→τ',
      name: 'Dose 1 reference exposure',
      metric: {
        base: acc.referenceAucTauBase,
        display: acc.referenceAucTauDisplay,
        unit: nca.metrics.aucTau.unit,
      },
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
    {
      key: 'refCMax',
      symbol: 'D1 Cmax',
      name: 'Dose 1 reference peak',
      metric: {
        base: acc.referenceCMaxBase,
        display: acc.referenceCMaxDisplay,
        unit: nca.metrics.cMax.unit,
      },
      dotClass: 'pk-metric-dot pk-metric-dot-secondary',
    },
  ];
}

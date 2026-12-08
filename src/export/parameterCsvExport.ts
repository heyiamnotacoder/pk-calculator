import {
  ADMINISTRATION_ROUTE_LABELS,
  DEFAULT_LAG_TIME_MODE,
  getFlipFlopInequalityLabel,
  getOrderedParameters,
  isCandidateFlipFlop,
  isCandidateMichaelisMenten,
  isHighUncertaintyParameter,
  type ConcentrationTimeProfile,
  type ModelCandidateResult,
  type ModelIdentificationResult,
  type NcaMetricValue,
  type NcaResult,
} from '../pk';

export interface ParameterCsvExportInput {
  readonly profile: ConcentrationTimeProfile;
  readonly nca: NcaResult;
  readonly modeling: ModelIdentificationResult | null;
  readonly activeCandidate: ModelCandidateResult | null;
}

const CSV_HEADERS = [
  'Category',
  'Model',
  'Parameter',
  'Symbol',
  'Estimate',
  'Unit',
  'SE',
  'CV_Percent',
  'CI95_Lower',
  'CI95_Upper',
  'Notes',
] as const;

type CsvRow = readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

function escapeCsvField(value: string): string {
  if (
    value.includes(',') ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatCsvNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '';
  }
  return Number(value.toPrecision(8)).toString();
}

function buildNcaRows(nca: NcaResult): readonly CsvRow[] {
  const {
    metrics,
    apparentParameters,
    extravascularRoute,
    infusionMrtAdjusted,
    terminalPhase,
    multiDose,
  } = nca;
  const terminalNote =
    terminalPhase.status === 'valid' && terminalPhase.rSquared !== null
      ? `${terminalPhase.mode} (${terminalPhase.pointCount} pts, R2=${terminalPhase.rSquared.toFixed(4)})`
      : 'Terminal phase unavailable';

  if (multiDose) {
    const ivLabel = `${multiDose.activeInterval.label} [${multiDose.activeInterval.startTimeDisplay}-${multiDose.activeInterval.endTimeDisplay}]`;
    const ssNote = multiDose.steadyStateConfirmed
      ? `Steady state confirmed (${multiDose.steadyStateStatus})`
      : 'Withheld: steady state unconfirmed';
    const specs: {
      readonly name: string;
      readonly symbol: string;
      readonly metric: NcaMetricValue;
      readonly note: string;
    }[] = [
      {
        name: 'Dosing-interval area under curve',
        symbol: 'AUC0-tau',
        metric: metrics.aucTau,
        note: `${ivLabel}; Trapezoidal Rule: ${nca.trapezoidalRule}; tau boundary: ${multiDose.tauBoundaryMethod}`,
      },
      { name: 'Interval peak concentration', symbol: 'Cmax', metric: metrics.cMax, note: ivLabel },
      { name: 'Relative time of peak', symbol: 'Tmax', metric: metrics.tMax, note: `${ivLabel} (relative to dose time)` },
      { name: 'Interval minimum observed concentration', symbol: 'Cmin', metric: metrics.cMin, note: ivLabel },
      { name: 'Trough concentration', symbol: 'Ctrough', metric: metrics.cTrough, note: `Source: ${multiDose.troughSource}` },
      { name: 'Average interval concentration', symbol: 'Cavg', metric: metrics.cAvg, note: 'AUC0-tau / tau' },
      { name: 'Peak-to-trough fluctuation', symbol: '%PTF', metric: metrics.ptf, note: '100 * (Cmax - Cmin) / Cavg' },
      { name: 'Peak-to-trough swing', symbol: 'Swing', metric: metrics.swing, note: '100 * (Cmax - Cmin) / Cmin' },
      { name: 'Terminal elimination rate constant', symbol: 'lambda_z', metric: metrics.lambdaZ, note: terminalNote },
      { name: 'Terminal elimination half-life', symbol: 't1/2', metric: metrics.halfLife, note: terminalNote },
      {
        name: apparentParameters ? 'Apparent steady-state clearance' : 'Steady-state clearance',
        symbol: apparentParameters ? 'CLss/F' : 'CLss',
        metric: metrics.clSs,
        note: ssNote,
      },
      {
        name: apparentParameters ? 'Apparent steady-state terminal volume' : 'Steady-state terminal volume',
        symbol: apparentParameters ? 'Vz,ss/F' : 'Vz,ss',
        metric: metrics.vzSs,
        note: ssNote,
      },
    ];
    if (multiDose.accumulation) {
      const accNote = multiDose.accumulation.doseMismatch
        ? `${multiDose.activeInterval.label} vs D1 (dose mismatch)`
        : `${multiDose.activeInterval.label} vs D1`;
      specs.push(
        { name: 'Observed accumulation ratio (AUC)', symbol: 'Rac_AUC', metric: metrics.racAuc, note: accNote },
        { name: 'Observed accumulation ratio (Cmax)', symbol: 'Rac_Cmax', metric: metrics.racCMax, note: accNote },
      );
    }

    return specs.map((spec) => [
      'NCA',
      `NCA Multi-Dose (${nca.trapezoidalRule})`,
      spec.name,
      spec.symbol,
      formatCsvNumber(spec.metric.display),
      spec.metric.unit,
      '',
      '',
      '',
      '',
      spec.note,
    ]);
  }

  const specs: readonly {
    readonly name: string;
    readonly symbol: string;
    readonly metric: NcaMetricValue;
    readonly note: string;
  }[] = [
    { name: 'Peak concentration', symbol: 'Cmax', metric: metrics.cMax, note: '' },
    { name: 'Time of peak', symbol: 'Tmax', metric: metrics.tMax, note: '' },
    { name: 'Last quantifiable concentration', symbol: 'Clast', metric: metrics.cLast, note: '' },
    { name: 'Time of last quantifiable concentration', symbol: 'Tlast', metric: metrics.tLast, note: '' },
    {
      name: 'Area under curve to Tlast',
      symbol: 'AUC0-t',
      metric: metrics.aucLast,
      note: `Trapezoidal Rule: ${nca.trapezoidalRule}`,
    },
    {
      name: 'Total extrapolated area under curve',
      symbol: 'AUC0-inf',
      metric: metrics.aucInf,
      note: terminalNote,
    },
    {
      name: 'Extrapolated AUC percentage',
      symbol: '%AUC_extrap',
      metric: metrics.percentAucExtrap,
      note: '',
    },
    {
      name: 'First moment area to Tlast',
      symbol: 'AUMC0-t',
      metric: metrics.aumcLast,
      note: `Trapezoidal Rule: ${nca.trapezoidalRule}`,
    },
    {
      name: 'Total first moment area',
      symbol: 'AUMC0-inf',
      metric: metrics.aumcInf,
      note: terminalNote,
    },
    {
      name: 'Mean residence time',
      symbol: 'MRT',
      metric: metrics.mrt,
      note: infusionMrtAdjusted ? 'Adjusted for Tinf/2' : '',
    },
    {
      name: 'Terminal elimination rate constant',
      symbol: 'lambda_z',
      metric: metrics.lambdaZ,
      note: terminalNote,
    },
    {
      name: 'Terminal elimination half-life',
      symbol: 't1/2',
      metric: metrics.halfLife,
      note: terminalNote,
    },
    {
      name: apparentParameters ? 'Apparent total clearance' : 'Total clearance',
      symbol: apparentParameters ? 'CL/F' : 'CL',
      metric: metrics.cl,
      note: apparentParameters ? 'Apparent parameter (bioavailability F unknown)' : '',
    },
    {
      name: apparentParameters ? 'Apparent terminal volume' : 'Terminal volume of distribution',
      symbol: apparentParameters ? 'Vz/F' : 'Vz',
      metric: metrics.vz,
      note: apparentParameters ? 'Apparent parameter (bioavailability F unknown)' : '',
    },
    {
      name: 'Steady-state volume of distribution',
      symbol: 'Vss',
      metric: metrics.vss,
      note: extravascularRoute ? 'N/A for extravascular route (MAT unknown)' : '',
    },
  ];

  return specs.map((spec) => [
    'NCA',
    `NCA (${nca.trapezoidalRule})`,
    spec.name,
    spec.symbol,
    formatCsvNumber(spec.metric.display),
    spec.metric.unit,
    '',
    '',
    '',
    '',
    spec.note,
  ]);
}

function buildStructuralModelRows(candidate: ModelCandidateResult | null): readonly CsvRow[] {
  if (!candidate || candidate.status !== 'fitted') {
    return [];
  }
  const ordered = getOrderedParameters(candidate).filter((param) => param.display !== null);
  const isMm = isCandidateMichaelisMenten(candidate);
  const isFlipFlop = isCandidateFlipFlop(candidate);

  return ordered.map((param) => {
    const notes: string[] = [];
    if (candidate.apparentParameters) {
      notes.push('Apparent parameter (F unknown)');
    }
    if (isHighUncertaintyParameter(param)) {
      notes.push('High uncertainty (%CV > 100%)');
    }
    if (isMm) {
      notes.push('Capacity-limited Michaelis-Menten');
    }
    if (isFlipFlop) {
      notes.push(`Flip-flop kinetics (${getFlipFlopInequalityLabel(candidate.modelId)})`);
    }
    return [
      'Structural Model',
      candidate.label,
      param.name,
      param.symbol,
      formatCsvNumber(param.display),
      param.unit,
      formatCsvNumber(param.seDisplay),
      formatCsvNumber(param.cvPercent),
      formatCsvNumber(param.ci95Display?.[0]),
      formatCsvNumber(param.ci95Display?.[1]),
      notes.join('; '),
    ];
  });
}

function buildModelComparisonRows(modeling: ModelIdentificationResult | null): readonly CsvRow[] {
  if (!modeling) {
    return [];
  }
  const rows: CsvRow[] = [];
  for (const candidate of modeling.candidates) {
    if (candidate.status !== 'fitted' || !candidate.metrics) {
      continue;
    }
    rows.push([
      'Model Identification',
      candidate.label,
      'AICc',
      'AICc',
      formatCsvNumber(candidate.metrics.aicc),
      '',
      '',
      '',
      '',
      '',
      `Rank ${candidate.rank ?? '—'}; R2=${candidate.metrics.weightedR2.toFixed(4)}; WRSS=${formatCsvNumber(candidate.metrics.weightedSse)}; Identifiable=${candidate.identifiable ? 'yes' : 'no'}`,
    ]);
  }
  return rows;
}

export function buildParametersCsv({
  profile,
  nca,
  modeling,
  activeCandidate,
}: ParameterCsvExportInput): string {
  const primaryDose = profile.dosingEvents[0];
  const resolvedRoute = activeCandidate?.route ?? modeling?.routeInference.resolvedRoute ?? null;

  const metadataRows: readonly CsvRow[] = [
    ['Profile', 'Metadata', 'Subject ID', 'ID', profile.subjectId, '', '', '', '', '', ''],
    [
      'Profile',
      'Metadata',
      'Administered Dose',
      'Dose',
      formatCsvNumber(primaryDose?.amount),
      profile.units.dose,
      '',
      '',
      '',
      '',
      profile.bodyWeightKg !== null ? `Body Weight=${profile.bodyWeightKg} kg` : '',
    ],
    [
      'Profile',
      'Metadata',
      'Administration Route',
      'Route',
      resolvedRoute ? ADMINISTRATION_ROUTE_LABELS[resolvedRoute] : '',
      '',
      '',
      '',
      '',
      '',
      primaryDose?.bioavailability !== undefined ? `F=${primaryDose.bioavailability}` : '',
    ],
    [
      'Profile',
      'Metadata',
      'Analysis Policies',
      'Policy',
      `BLQ=${profile.blqPolicy}; Trapezoidal=${nca.trapezoidalRule}; Weighting=${modeling?.weightingScheme ?? profile.weightingScheme ?? '1/c2'}; LagTime=${profile.lagTimeMode ?? DEFAULT_LAG_TIME_MODE}`,
      '',
      '',
      '',
      '',
      '',
      activeCandidate ? `Active Model=${activeCandidate.label}` : '',
    ],
  ];

  const allRows: readonly CsvRow[] = [
    ...metadataRows,
    ...buildNcaRows(nca),
    ...buildStructuralModelRows(activeCandidate),
    ...buildModelComparisonRows(modeling),
  ];

  const lines = [
    CSV_HEADERS.map(escapeCsvField).join(','),
    ...allRows.map((row) => row.map(escapeCsvField).join(',')),
  ];
  return `${lines.join('\n')}\n`;
}

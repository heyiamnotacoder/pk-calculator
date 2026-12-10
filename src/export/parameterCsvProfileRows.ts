import {
  ADMINISTRATION_ROUTE_LABELS,
  DEFAULT_DOSING_MODE,
  DEFAULT_LAG_TIME_MODE,
  DEFAULT_WEIGHTING_SCHEME,
  DOSING_MODE_LABELS,
  selectResolvedRoute,
  type AdministrationRoute,
  type ConcentrationTimeProfile,
  type ModelCandidateResult,
  type ModelIdentificationResult,
  type NcaResult,
} from '../pk';
import { csvValueRow, formatCsvNumber, type CsvRow } from './csvFormat';

export interface ParameterCsvExportInput {
  readonly profile: ConcentrationTimeProfile;
  readonly nca: NcaResult;
  readonly modeling: ModelIdentificationResult | null;
  readonly activeCandidate: ModelCandidateResult | null;
}

function metadataRow(parameter: string, symbol: string, value: string, unit = '', notes = ''): CsvRow {
  return csvValueRow('Profile', 'Metadata', parameter, symbol, value, unit, notes);
}

/** Dosing Mode plus, for a Steady-State Interval, its τ. */
function buildDosingModeRows(profile: ConcentrationTimeProfile): readonly CsvRow[] {
  const dosingMode = profile.dosingMode ?? DEFAULT_DOSING_MODE;
  const rows: CsvRow[] = [
    metadataRow(
      'Dosing Mode',
      'dosingMode',
      dosingMode,
      '',
      dosingMode === 'dosing-history'
        ? `${DOSING_MODE_LABELS[dosingMode]} (Dosing History, ${profile.dosingEvents.length} Dosing Events)`
        : DOSING_MODE_LABELS[dosingMode],
    ),
  ];
  if (dosingMode === 'steady-state-interval') {
    rows.push(
      metadataRow(
        'Steady-State Interval',
        'tau',
        formatCsvNumber(profile.steadyStateInterval),
        profile.units.time,
        'Repeating [0, tau] dosing interval at steady state',
      ),
    );
  }
  return rows;
}

function buildActiveNcaIntervalRows(nca: NcaResult, timeUnit: string): readonly CsvRow[] {
  const { multiDose } = nca;
  if (!multiDose) {
    return [];
  }
  const { activeInterval } = multiDose;
  return [
    metadataRow(
      'Active NCA Interval',
      'Interval',
      activeInterval.label,
      '',
      `${formatCsvNumber(activeInterval.startTimeDisplay)}-${formatCsvNumber(activeInterval.endTimeDisplay)} ${timeUnit}; tau=${formatCsvNumber(activeInterval.tauDisplay)} ${timeUnit}; ${activeInterval.isDefault ? 'automatic default' : 'user-selected'}; Steady state ${multiDose.steadyStateConfirmed ? 'confirmed' : 'unconfirmed'} (${multiDose.steadyStateStatus})`,
    ),
  ];
}

/** One row per Dosing Event (D1, D2, …) of a Dosing History; empty for other Dosing Modes. */
function buildDosingHistoryRows(
  profile: ConcentrationTimeProfile,
  fallbackRoute: AdministrationRoute | null,
): readonly CsvRow[] {
  if (profile.dosingMode !== 'dosing-history') {
    return [];
  }
  const { time: timeUnit, dose: doseUnit } = profile.units;
  return profile.dosingEvents.map((event, index) => {
    const route = event.route ?? fallbackRoute;
    const notes = [
      `t=${formatCsvNumber(event.time)} ${timeUnit}`,
      ...(route ? [`Route=${ADMINISTRATION_ROUTE_LABELS[route]}`] : []),
      ...(event.infusionDuration !== undefined
        ? [`Tinf=${formatCsvNumber(event.infusionDuration)} ${timeUnit}`]
        : []),
      ...(event.bioavailability !== undefined ? [`F=${event.bioavailability}`] : []),
    ];
    return csvValueRow(
      'Dosing History',
      'Dosing Event',
      `Dose ${index + 1}`,
      `D${index + 1}`,
      formatCsvNumber(event.amount),
      doseUnit,
      notes.join('; '),
    );
  });
}

/** Profile metadata rows followed by the Dosing History rows. */
export function buildProfileRows({
  profile,
  nca,
  modeling,
  activeCandidate,
}: ParameterCsvExportInput): readonly CsvRow[] {
  const primaryDose = profile.dosingEvents[0];
  const resolvedRoute = selectResolvedRoute(modeling, activeCandidate);

  return [
    metadataRow('Subject ID', 'ID', profile.subjectId),
    metadataRow(
      'Administered Dose',
      'Dose',
      formatCsvNumber(primaryDose?.amount),
      profile.units.dose,
      [
        ...(profile.dosingMode === 'dosing-history'
          ? [`First dose of ${profile.dosingEvents.length}; see Dosing History rows`]
          : []),
        ...(profile.bodyWeightKg !== null ? [`Body Weight=${profile.bodyWeightKg} kg`] : []),
      ].join('; '),
    ),
    metadataRow(
      'Administration Route',
      'Route',
      resolvedRoute ? ADMINISTRATION_ROUTE_LABELS[resolvedRoute] : '',
      '',
      primaryDose?.bioavailability !== undefined ? `F=${primaryDose.bioavailability}` : '',
    ),
    ...buildDosingModeRows(profile),
    ...buildActiveNcaIntervalRows(nca, profile.units.time),
    metadataRow(
      'Analysis Policies',
      'Policy',
      `BLQ=${profile.blqPolicy}; Trapezoidal=${nca.trapezoidalRule}; Weighting=${modeling?.weightingScheme ?? profile.weightingScheme ?? DEFAULT_WEIGHTING_SCHEME}; LagTime=${profile.lagTimeMode ?? DEFAULT_LAG_TIME_MODE}`,
      '',
      activeCandidate ? `Active Model=${activeCandidate.label}` : '',
    ),
    ...buildDosingHistoryRows(profile, resolvedRoute),
  ];
}

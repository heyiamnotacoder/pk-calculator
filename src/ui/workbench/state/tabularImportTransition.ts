import {
  buildProfileFromTable,
  resolveValidPositiveDose,
  type TabularColumnMapping,
} from '../../../pk';
import { type ActiveTabularImport } from '../inputDose/TabularImportPanel';
import {
  DEFAULT_NCA_UI_STATE,
  hydrateInputsFromProfile,
  type WorkbenchState,
} from './workbenchState';

export function applyTabularBuild(
  state: WorkbenchState,
  table: ActiveTabularImport['table'],
  mapping: TabularColumnMapping,
  selectedSubjectId: string | null,
): WorkbenchState {
  // Never carry prior profile's dose or subjectId across an import, subject switch, or unmapping
  const built = buildProfileFromTable(table, {
    mapping,
    selectedSubjectId,
    fallbackUnits: state.meta.units,
    fallbackSubjectId: 'SUBJ-01',
    fallbackDose: null,
    blqPolicy: state.meta.blqPolicy,
    trapezoidalRule: state.meta.trapezoidalRule,
    weightingScheme: state.meta.weightingScheme,
  });

  const hydrated = hydrateInputsFromProfile(built.profile);
  // When importing an observations-only table (no Dose/AMT column) into a fresh workspace,
  // preserve any manually configured Dosing Mode, Dose, Steady-State tau, or Dosing History.
  // Never carry over doses across subject switches, column unmappings, or tables with a Dose column.
  const preserveManualDosing = mapping.doseColumn === null && state.activeImport === null;

  return {
    ...state,
    ...hydrated,
    meta: preserveManualDosing
      ? {
          ...hydrated.meta,
          dosingMode: state.meta.dosingMode,
          ...(state.meta.sharedRoute !== undefined ? { sharedRoute: state.meta.sharedRoute } : {}),
          primaryDoseTime: state.meta.primaryDoseTime,
        }
      : hydrated.meta,
    doseInput: preserveManualDosing ? state.doseInput : hydrated.doseInput,
    steadyStateIntervalInput: preserveManualDosing
      ? state.steadyStateIntervalInput
      : hydrated.steadyStateIntervalInput,
    dosingDrafts: preserveManualDosing ? state.dosingDrafts : hydrated.dosingDrafts,
    quickRepeat: preserveManualDosing ? state.quickRepeat : hydrated.quickRepeat,
    flipFlopMode: false,
    selectedModelOverride: null,
    ...DEFAULT_NCA_UI_STATE,
    activeImport: {
      table: built.table,
      mapping,
      availableSubjects: built.availableSubjects,
      selectedSubjectId: built.selectedSubjectId,
      importedRowCount: built.importedRowCount,
      skippedRowCount: built.skippedRowCount,
      warnings: built.warnings,
      ...(preserveManualDosing
        ? {}
        : {
            detectedDosingMode: built.profile.dosingMode,
            importedDoseCount: built.profile.dosingEvents.filter(
              (event) => resolveValidPositiveDose(event.amount) !== null,
            ).length,
            steadyStateInterval: built.profile.steadyStateInterval ?? null,
          }),
    },
  };
}

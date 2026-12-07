import { buildProfileFromTable, type TabularColumnMapping } from '../../pk';
import { type ActiveTabularImport } from './TabularImportPanel';
import { observationsToDrafts } from './observationDrafts';
import { profileToMeta, type WorkbenchState } from './workbenchState';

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

  const primaryAmount = built.profile.dosingEvents[0]?.amount ?? null;
  return {
    ...state,
    meta: profileToMeta(built.profile),
    doseInput: primaryAmount !== null ? String(primaryAmount) : '',
    bodyWeightInput:
      built.profile.bodyWeightKg !== null ? String(built.profile.bodyWeightKg) : '',
    infusionDurationInput: '',
    bioavailabilityInput: '',
    flipFlopMode: false,
    drafts: observationsToDrafts(built.profile.observations),
    selectedModelOverride: null,
    activeImport: {
      table: built.table,
      mapping,
      availableSubjects: built.availableSubjects,
      selectedSubjectId: built.selectedSubjectId,
      importedRowCount: built.importedRowCount,
      skippedRowCount: built.skippedRowCount,
      warnings: built.warnings,
    },
  };
}

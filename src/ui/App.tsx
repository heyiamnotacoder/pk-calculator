import { useMemo, useState } from 'react';
import {
  buildProfileFromTable,
  createBlankProfile,
  evaluateProfileGate,
  loadPresetProfile,
  parseDelimitedTable,
  setPrimaryDose,
  type BlqPolicy,
  type ConcentrationTimeProfile,
  type PresetId,
  type ProfileUnits,
  type TabularColumnMapping,
} from '../pk';
import {
  clearPersistedProfile,
  createBrowserStorageAdapter,
  loadPersistedProfile,
  savePersistedProfile,
  type StorageAdapter,
} from '../storage/profileStorage';
import { ThemeProvider } from './theme/ThemeProvider';
import { InputDoseStage } from './workbench/InputDoseStage';
import { PlotModelIdStage } from './workbench/PlotModelIdStage';
import { type ActiveTabularImport } from './workbench/TabularImportPanel';
import { UpcomingStagePlaceholder } from './workbench/UpcomingStagePlaceholder';
import { WorkbenchShell, type WorkbenchStageId } from './workbench/WorkbenchShell';
import {
  createEmptyDraft,
  createStarterDrafts,
  draftsToObservations,
  getNextObservationId,
  observationsToDrafts,
  type ObservationDraft,
} from './workbench/observationDrafts';

export interface AppProps {
  readonly storage?: StorageAdapter;
}

function parseOptionalFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

interface WorkbenchState {
  readonly profile: ConcentrationTimeProfile;
  readonly drafts: readonly ObservationDraft[];
  readonly doseInput: string;
  readonly bodyWeightInput: string;
}

function profileToWorkbenchState(profile: ConcentrationTimeProfile): WorkbenchState {
  const primaryAmount = profile.dosingEvents[0]?.amount ?? null;
  return {
    profile,
    drafts: observationsToDrafts(profile.observations),
    doseInput: primaryAmount !== null ? String(primaryAmount) : '',
    bodyWeightInput: profile.bodyWeightKg !== null ? String(profile.bodyWeightKg) : '',
  };
}

function buildInitialState(storage: StorageAdapter): WorkbenchState {
  const persisted = loadPersistedProfile(storage);
  if (persisted) {
    return profileToWorkbenchState(persisted);
  }

  return {
    profile: createBlankProfile(),
    drafts: createStarterDrafts(1),
    doseInput: '',
    bodyWeightInput: '',
  };
}

export function App({ storage }: AppProps) {
  const activeStorage = useMemo(() => storage ?? createBrowserStorageAdapter(), [storage]);
  const [activeStage, setActiveStage] = useState<WorkbenchStageId>('input-dose');
  const [state, setState] = useState<WorkbenchState>(() => buildInitialState(activeStorage));
  const [activePresetId, setActivePresetId] = useState<PresetId | null>(null);
  const [activeImport, setActiveImport] = useState<ActiveTabularImport | null>(null);

  const gate = useMemo(() => evaluateProfileGate(state.profile), [state.profile]);

  const commitState = (next: WorkbenchState) => {
    setState(next);
    savePersistedProfile(activeStorage, next.profile);
  };

  const applyTabularBuild = (
    table: ActiveTabularImport['table'],
    mapping: TabularColumnMapping,
    selectedSubjectId?: string | null,
  ) => {
    // Never carry prior profile's dose or subjectId across an import, subject switch, or unmapping
    const built = buildProfileFromTable(table, {
      mapping,
      selectedSubjectId: selectedSubjectId ?? null,
      fallbackUnits: state.profile.units,
      fallbackSubjectId: 'SUBJ-01',
      fallbackDose: null,
      blqPolicy: state.profile.blqPolicy,
    });

    setActivePresetId(null);
    setActiveImport({
      table: built.table,
      mapping,
      availableSubjects: built.availableSubjects,
      selectedSubjectId: built.selectedSubjectId,
      importedRowCount: built.importedRowCount,
      skippedRowCount: built.skippedRowCount,
      warnings: built.warnings,
    });
    commitState(profileToWorkbenchState(built.profile));
  };

  const handleImportRawText = (rawText: string, sourceName?: string) => {
    const parsed = parseDelimitedTable(rawText, sourceName);
    applyTabularBuild(parsed, parsed.suggestedMapping, null);
  };

  const handleUpdateImportMapping = (patch: Partial<TabularColumnMapping>) => {
    if (!activeImport) {
      return;
    }
    const nextMapping: TabularColumnMapping = { ...activeImport.mapping, ...patch };
    applyTabularBuild(activeImport.table, nextMapping, activeImport.selectedSubjectId);
  };

  const handleSelectImportSubjectId = (subjectId: string) => {
    if (!activeImport) {
      return;
    }
    applyTabularBuild(activeImport.table, activeImport.mapping, subjectId);
  };

  const handleSelectPreset = (presetId: PresetId) => {
    const presetProfile = loadPresetProfile(presetId);
    setActiveImport(null);
    setActivePresetId(presetId);
    commitState(profileToWorkbenchState(presetProfile));
  };

  const handleChangeBlqPolicy = (blqPolicy: BlqPolicy) => {
    commitState({
      ...state,
      profile: { ...state.profile, blqPolicy },
    });
  };

  const handleChangeSubjectId = (subjectId: string) => {
    setActivePresetId(null);
    commitState({
      ...state,
      profile: { ...state.profile, subjectId },
    });
  };

  const handleChangeDoseInput = (raw: string) => {
    setActivePresetId(null);
    const parsedDose = parseOptionalFiniteNumber(raw);
    commitState({
      ...state,
      doseInput: raw,
      profile: setPrimaryDose(state.profile, parsedDose),
    });
  };

  const handleChangeBodyWeightInput = (raw: string) => {
    setActivePresetId(null);
    const parsedWeight = parseOptionalFiniteNumber(raw);
    commitState({
      ...state,
      bodyWeightInput: raw,
      profile: { ...state.profile, bodyWeightKg: parsedWeight },
    });
  };

  const handleChangeUnits = (patch: Partial<ProfileUnits>) => {
    setActivePresetId(null);
    commitState({
      ...state,
      profile: {
        ...state.profile,
        units: { ...state.profile.units, ...patch },
      },
    });
  };

  const handleUpdateDraft = (
    id: string,
    patch: Partial<Pick<ObservationDraft, 'timeInput' | 'concentrationInput' | 'excluded'>>,
  ) => {
    setActivePresetId(null);
    const nextDrafts = state.drafts.map((draft) =>
      draft.id === id ? { ...draft, ...patch } : draft,
    );
    commitState({
      ...state,
      drafts: nextDrafts,
      profile: {
        ...state.profile,
        observations: draftsToObservations(nextDrafts),
      },
    });
  };

  const handleAddObservation = (afterId?: string) => {
    setActivePresetId(null);
    const newDraft = createEmptyDraft(getNextObservationId(state.drafts));
    const nextDrafts = [...state.drafts];
    if (afterId === undefined) {
      nextDrafts.push(newDraft);
    } else {
      const idx = nextDrafts.findIndex((draft) => draft.id === afterId);
      if (idx === -1) {
        nextDrafts.push(newDraft);
      } else {
        nextDrafts.splice(idx + 1, 0, newDraft);
      }
    }
    commitState({
      ...state,
      drafts: nextDrafts,
    });
  };

  const handleDeleteObservation = (id: string) => {
    setActivePresetId(null);
    const remaining = state.drafts.filter((draft) => draft.id !== id);
    const nextDrafts = remaining.length > 0 ? remaining : [createEmptyDraft('obs-1')];
    commitState({
      ...state,
      drafts: nextDrafts,
      profile: {
        ...state.profile,
        observations: draftsToObservations(nextDrafts),
      },
    });
  };

  const handleSortObservations = () => {
    const sorted = [...state.drafts].sort((a, b) => {
      const aNum = parseOptionalFiniteNumber(a.timeInput);
      const bNum = parseOptionalFiniteNumber(b.timeInput);
      if (aNum === null && bNum === null) return 0;
      if (aNum === null) return 1;
      if (bNum === null) return -1;
      return aNum - bNum;
    });
    commitState({
      ...state,
      drafts: sorted,
    });
  };

  const handleResetProfile = () => {
    clearPersistedProfile(activeStorage);
    setActivePresetId(null);
    setActiveImport(null);
    setState({
      profile: createBlankProfile(),
      drafts: createStarterDrafts(1),
      doseInput: '',
      bodyWeightInput: '',
    });
    setActiveStage('input-dose');
  };

  return (
    <ThemeProvider storage={activeStorage}>
      <WorkbenchShell
        activeStage={activeStage}
        onSelectStage={setActiveStage}
        profile={state.profile}
        gate={gate}
        onResetProfile={handleResetProfile}
      >
        {activeStage === 'input-dose' && (
          <InputDoseStage
            profile={state.profile}
            drafts={state.drafts}
            doseInput={state.doseInput}
            bodyWeightInput={state.bodyWeightInput}
            gate={gate}
            activePresetId={activePresetId}
            tabularImport={{
              activeImport,
              onImportRawText: handleImportRawText,
              onUpdateMapping: handleUpdateImportMapping,
              onSelectSubjectId: handleSelectImportSubjectId,
              onDismissImport: () => setActiveImport(null),
            }}
            onChangeSubjectId={handleChangeSubjectId}
            onChangeDoseInput={handleChangeDoseInput}
            onChangeBodyWeightInput={handleChangeBodyWeightInput}
            onChangeUnits={handleChangeUnits}
            onChangeBlqPolicy={handleChangeBlqPolicy}
            onSelectPreset={handleSelectPreset}
            onUpdateDraft={handleUpdateDraft}
            onAddObservation={handleAddObservation}
            onDeleteObservation={handleDeleteObservation}
            onSortObservations={handleSortObservations}
            onOpenPlotsStage={() => setActiveStage('plot-model-id')}
          />
        )}

        {activeStage === 'plot-model-id' && (
          <PlotModelIdStage
            profile={state.profile}
            gate={gate}
            onReturnToInput={() => setActiveStage('input-dose')}
          />
        )}

        {activeStage === 'parameters-proof' && (
          <UpcomingStagePlaceholder
            title="Parameters & Derivation Trace"
            description="Non-Compartmental Analysis (NCA), compartmental parameter tables with standard errors and 95% CIs, and KaTeX Derivation Trace proofs will populate here in upcoming V1 slices."
            profile={state.profile}
            gate={gate}
            onReturnToInput={() => setActiveStage('input-dose')}
          />
        )}

        {activeStage === 'clinical-dosing' && (
          <UpcomingStagePlaceholder
            title="Clinical Dosing (Target-to-Dose Queries)"
            description="Linked and standalone linear and Michaelis–Menten Target-to-Dose calculators and multi-dose regimen simulations will populate here in upcoming V1 slices."
            profile={state.profile}
            gate={gate}
            onReturnToInput={() => setActiveStage('input-dose')}
          />
        )}
      </WorkbenchShell>
    </ThemeProvider>
  );
}

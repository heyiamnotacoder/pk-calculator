import { useMemo, useState } from 'react';
import {
  createBlankProfile,
  evaluateProfileGate,
  setPrimaryDose,
  type ConcentrationTimeProfile,
  type ProfileUnits,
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

function buildInitialState(storage: StorageAdapter): WorkbenchState {
  const persisted = loadPersistedProfile(storage);
  if (persisted) {
    const primaryAmount = persisted.dosingEvents[0]?.amount ?? null;
    return {
      profile: persisted,
      drafts: observationsToDrafts(persisted.observations),
      doseInput: primaryAmount !== null ? String(primaryAmount) : '',
      bodyWeightInput: persisted.bodyWeightKg !== null ? String(persisted.bodyWeightKg) : '',
    };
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

  const gate = useMemo(() => evaluateProfileGate(state.profile), [state.profile]);

  const commitState = (next: WorkbenchState) => {
    setState(next);
    savePersistedProfile(activeStorage, next.profile);
  };

  const handleChangeSubjectId = (subjectId: string) => {
    commitState({
      ...state,
      profile: { ...state.profile, subjectId },
    });
  };

  const handleChangeDoseInput = (raw: string) => {
    const parsedDose = parseOptionalFiniteNumber(raw);
    commitState({
      ...state,
      doseInput: raw,
      profile: setPrimaryDose(state.profile, parsedDose),
    });
  };

  const handleChangeBodyWeightInput = (raw: string) => {
    const parsedWeight = parseOptionalFiniteNumber(raw);
    commitState({
      ...state,
      bodyWeightInput: raw,
      profile: { ...state.profile, bodyWeightKg: parsedWeight },
    });
  };

  const handleChangeUnits = (patch: Partial<ProfileUnits>) => {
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
            onChangeSubjectId={handleChangeSubjectId}
            onChangeDoseInput={handleChangeDoseInput}
            onChangeBodyWeightInput={handleChangeBodyWeightInput}
            onChangeUnits={handleChangeUnits}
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

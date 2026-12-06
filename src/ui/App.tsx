import { useMemo, useState } from 'react';
import {
  createBlankProfile,
  evaluateProfileGate,
  setPrimaryDose,
  type ConcentrationTimeProfile,
  type ConcentrationUnit,
  type DoseUnit,
  type TimeUnit,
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
  createEmptyDraftRow,
  createStarterDraftRows,
  draftRowsToObservations,
  getNextObservationId,
  observationsToDraftRows,
  type ObservationDraftRow,
} from './workbench/observationDrafts';

export interface AppProps {
  readonly storage?: StorageAdapter;
}

function parseOptionalPositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

interface WorkbenchState {
  readonly profile: ConcentrationTimeProfile;
  readonly draftRows: readonly ObservationDraftRow[];
  readonly doseInput: string;
  readonly bodyWeightInput: string;
}

function buildInitialState(storage: StorageAdapter): WorkbenchState {
  const persisted = loadPersistedProfile(storage);
  if (persisted) {
    const primaryAmount = persisted.dosingEvents[0]?.amount ?? null;
    return {
      profile: persisted,
      draftRows: observationsToDraftRows(persisted.observations),
      doseInput: primaryAmount !== null ? String(primaryAmount) : '',
      bodyWeightInput: persisted.bodyWeightKg !== null ? String(persisted.bodyWeightKg) : '',
    };
  }

  return {
    profile: createBlankProfile(),
    draftRows: createStarterDraftRows(1),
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
    const parsedDose = parseOptionalPositiveNumber(raw);
    commitState({
      ...state,
      doseInput: raw,
      profile: setPrimaryDose(state.profile, parsedDose),
    });
  };

  const handleChangeBodyWeightInput = (raw: string) => {
    const parsedWeight = parseOptionalPositiveNumber(raw);
    commitState({
      ...state,
      bodyWeightInput: raw,
      profile: { ...state.profile, bodyWeightKg: parsedWeight },
    });
  };

  const handleChangeTimeUnit = (time: TimeUnit) => {
    commitState({
      ...state,
      profile: {
        ...state.profile,
        units: { ...state.profile.units, time },
      },
    });
  };

  const handleChangeConcentrationUnit = (concentration: ConcentrationUnit) => {
    commitState({
      ...state,
      profile: {
        ...state.profile,
        units: { ...state.profile.units, concentration },
      },
    });
  };

  const handleChangeDoseUnit = (dose: DoseUnit) => {
    commitState({
      ...state,
      profile: {
        ...state.profile,
        units: { ...state.profile.units, dose },
      },
    });
  };

  const handleUpdateDraftRow = (
    id: string,
    patch: Partial<Pick<ObservationDraftRow, 'timeInput' | 'concentrationInput' | 'excluded'>>,
  ) => {
    const nextRows = state.draftRows.map((row) => (row.id === id ? { ...row, ...patch } : row));
    commitState({
      ...state,
      draftRows: nextRows,
      profile: {
        ...state.profile,
        observations: draftRowsToObservations(nextRows),
      },
    });
  };

  const handleAddRow = (afterRowId?: string) => {
    const newRow = createEmptyDraftRow(getNextObservationId(state.draftRows));
    const nextRows = [...state.draftRows];
    if (afterRowId === undefined) {
      nextRows.push(newRow);
    } else {
      const idx = nextRows.findIndex((row) => row.id === afterRowId);
      if (idx === -1) {
        nextRows.push(newRow);
      } else {
        nextRows.splice(idx + 1, 0, newRow);
      }
    }
    commitState({
      ...state,
      draftRows: nextRows,
    });
  };

  const handleDeleteRow = (id: string) => {
    const remaining = state.draftRows.filter((row) => row.id !== id);
    const nextRows = remaining.length > 0 ? remaining : [createEmptyDraftRow('obs-1')];
    commitState({
      ...state,
      draftRows: nextRows,
      profile: {
        ...state.profile,
        observations: draftRowsToObservations(nextRows),
      },
    });
  };

  const handleSortRowsByTime = () => {
    const sorted = [...state.draftRows].sort((a, b) => {
      const aEmpty = a.timeInput.trim() === '';
      const bEmpty = b.timeInput.trim() === '';
      if (aEmpty && bEmpty) return 0;
      if (aEmpty) return 1;
      if (bEmpty) return -1;
      const aNum = Number(a.timeInput);
      const bNum = Number(b.timeInput);
      if (!Number.isFinite(aNum) && !Number.isFinite(bNum)) return 0;
      if (!Number.isFinite(aNum)) return 1;
      if (!Number.isFinite(bNum)) return -1;
      return aNum - bNum;
    });
    commitState({
      ...state,
      draftRows: sorted,
    });
  };

  const handleResetProfile = () => {
    clearPersistedProfile(activeStorage);
    setState({
      profile: createBlankProfile(),
      draftRows: createStarterDraftRows(1),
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
            draftRows={state.draftRows}
            doseInput={state.doseInput}
            bodyWeightInput={state.bodyWeightInput}
            gate={gate}
            onChangeSubjectId={handleChangeSubjectId}
            onChangeDoseInput={handleChangeDoseInput}
            onChangeBodyWeightInput={handleChangeBodyWeightInput}
            onChangeTimeUnit={handleChangeTimeUnit}
            onChangeConcentrationUnit={handleChangeConcentrationUnit}
            onChangeDoseUnit={handleChangeDoseUnit}
            onUpdateDraftRow={handleUpdateDraftRow}
            onAddRow={handleAddRow}
            onDeleteRow={handleDeleteRow}
            onSortRowsByTime={handleSortRowsByTime}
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

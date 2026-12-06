import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import {
  computeNca,
  evaluateProfileGate,
  identifyLinearIvModels,
  selectActiveModelCandidate,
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
import { ParametersProofStage } from './workbench/ParametersProofStage';
import { PlotModelIdStage, type ModelingViewContext } from './workbench/PlotModelIdStage';
import { type TabularImportController } from './workbench/TabularImportPanel';
import { UpcomingStagePlaceholder } from './workbench/UpcomingStagePlaceholder';
import { WorkbenchShell } from './workbench/WorkbenchShell';
import {
  createInitialWorkbenchState,
  selectActiveProfile,
  workbenchReducer,
  type WorkbenchAction,
} from './workbench/workbenchReducer';

export interface AppProps {
  readonly storage?: StorageAdapter;
}

export function App({ storage }: AppProps) {
  const activeStorage = useMemo(() => storage ?? createBrowserStorageAdapter(), [storage]);
  const [state, rawDispatch] = useReducer(
    workbenchReducer,
    activeStorage,
    (adapter) => createInitialWorkbenchState(loadPersistedProfile(adapter)),
  );

  // Track whether profile has been mutated since mount/reset so initial blank mount or Reset does not write back to storage
  const shouldPersistRef = useRef(false);

  const dispatch = useCallback(
    (action: WorkbenchAction) => {
      if (action.type === 'RESET_PROFILE') {
        shouldPersistRef.current = false;
        clearPersistedProfile(activeStorage);
      } else if (
        action.type !== 'SELECT_STAGE' &&
        action.type !== 'DISMISS_IMPORT' &&
        action.type !== 'SET_MODEL_OVERRIDE' &&
        action.type !== 'TOGGLE_FEATHERING_OVERLAY'
      ) {
        shouldPersistRef.current = true;
      }
      rawDispatch(action);
    },
    [activeStorage],
  );

  const profile = useMemo(() => selectActiveProfile(state), [state]);
  const gate = useMemo(() => evaluateProfileGate(profile), [profile]);
  const nca = useMemo(() => (gate.ready ? computeNca(profile) : null), [gate.ready, profile]);
  const modeling = useMemo(
    () =>
      gate.ready && nca
        ? identifyLinearIvModels(profile, { terminalPhase: nca.terminalPhase })
        : null,
    [gate.ready, nca, profile],
  );
  const activeCandidate = useMemo(
    () => selectActiveModelCandidate(modeling, state.selectedModelOverride),
    [modeling, state.selectedModelOverride],
  );
  const modelingContext: ModelingViewContext = useMemo(
    () => ({
      modeling,
      activeCandidate,
      modelOverride: state.selectedModelOverride,
      showFeatheringOverlay: state.showFeatheringOverlay,
    }),
    [modeling, activeCandidate, state.selectedModelOverride, state.showFeatheringOverlay],
  );

  useEffect(() => {
    if (shouldPersistRef.current) {
      savePersistedProfile(activeStorage, profile);
    }
  }, [activeStorage, profile]);

  const tabularImport: TabularImportController = useMemo(
    () => ({
      activeImport: state.activeImport,
      onImportRawText: (rawText, sourceName) =>
        dispatch({ type: 'IMPORT_RAW_TEXT', rawText, sourceName }),
      onUpdateMapping: (patch) => dispatch({ type: 'UPDATE_IMPORT_MAPPING', patch }),
      onSelectSubjectId: (subjectId) => dispatch({ type: 'SELECT_IMPORT_SUBJECT_ID', subjectId }),
      onDismissImport: () => dispatch({ type: 'DISMISS_IMPORT' }),
    }),
    [state.activeImport, dispatch],
  );

  return (
    <ThemeProvider storage={activeStorage}>
      <WorkbenchShell
        activeStage={state.activeStage}
        onSelectStage={(stage) => dispatch({ type: 'SELECT_STAGE', stage })}
        profile={profile}
        gate={gate}
        onResetProfile={() => dispatch({ type: 'RESET_PROFILE' })}
      >
        {state.activeStage === 'input-dose' && (
          <InputDoseStage
            state={state}
            profile={profile}
            gate={gate}
            nca={nca}
            tabularImport={tabularImport}
            dispatch={dispatch}
          />
        )}

        {state.activeStage === 'plot-model-id' && (
          <PlotModelIdStage
            profile={profile}
            gate={gate}
            nca={nca}
            modelingContext={modelingContext}
            dispatch={dispatch}
          />
        )}

        {state.activeStage === 'parameters-proof' && (
          <ParametersProofStage
            profile={profile}
            gate={gate}
            nca={nca}
            modelingContext={modelingContext}
            dispatch={dispatch}
          />
        )}

        {state.activeStage === 'clinical-dosing' && (
          <UpcomingStagePlaceholder
            title="Clinical Dosing (Target-to-Dose Queries)"
            description="Linked and standalone linear and Michaelis–Menten Target-to-Dose calculators and multi-dose regimen simulations will populate here in upcoming V1 slices."
            profile={profile}
            gate={gate}
            onReturnToInput={() => dispatch({ type: 'SELECT_STAGE', stage: 'input-dose' })}
          />
        )}
      </WorkbenchShell>
    </ThemeProvider>
  );
}

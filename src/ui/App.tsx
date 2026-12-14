import { Suspense, useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { createBrowserPkEngine, type ModelingRequest, type PkEngine } from '../engine';
import {
  buildParametersCsv,
  createBrowserExportAdapter,
  parseWorkspaceSnapshot,
  sanitizeFilenamePart,
  serializeWorkspaceSnapshot,
  type ExportAdapter,
} from '../export';
import {
  computeNca,
  DEFAULT_LAG_TIME_MODE,
  evaluateProfileGate,
  getCandidateInfusionDurationBase,
  selectActiveModelCandidate,
} from '../pk';
import {
  clearPersistedProfile,
  createBrowserStorageAdapter,
  loadPersistedProfile,
  savePersistedProfile,
  type StorageAdapter,
} from '../storage/profileStorage';
import { ExportProvider } from './export/ExportProvider';
import { usePkModeling } from './modeling/usePkModeling';
import {
  ClinicalDosingStage,
  ParametersProofStage,
  PrintableReport,
  StageLoadErrorFallback,
  StageLoadingFallback,
} from './lazyStages';
import { LoadErrorBoundary } from './LoadErrorBoundary';
import { ThemeProvider } from './theme/ThemeProvider';
import { selectProfilePersistence } from './workbench/state/actionPersistence';
import { InputDoseStage } from './workbench/inputDose/InputDoseStage';
import { LandingStage } from './workbench/LandingStage';
import { type ParametersExportActions } from './workbench/parametersProof/ParametersProofStage';
import { PlotModelIdStage, type ModelingViewContext } from './workbench/plotModelId/PlotModelIdStage';
import { type PrintableReportActions } from './workbench/PrintableReport';
import { type TabularImportController } from './workbench/inputDose/TabularImportPanel';
import { WorkbenchShell, type WorkbenchExportControls } from './workbench/WorkbenchShell';
import {
  createInitialWorkbenchState,
  selectActiveProfile,
  selectHasWorkspaceData,
  workbenchReducer,
  type WorkbenchAction,
} from './workbench/state/workbenchReducer';

export interface AppProps {
  readonly storage?: StorageAdapter;
  readonly exportAdapter?: ExportAdapter;
  readonly engine?: PkEngine;
  readonly initialView?: 'landing' | 'workbench';
}

export function App({ storage, exportAdapter, engine, initialView = 'landing' }: AppProps) {
  const activeStorage = useMemo(() => storage ?? createBrowserStorageAdapter(), [storage]);
  const activeExportAdapter = useMemo(
    () => exportAdapter ?? createBrowserExportAdapter(),
    [exportAdapter],
  );
  // The worker starts lazily on the first request, so a discarded StrictMode instance costs nothing.
  const activeEngine = useMemo(() => engine ?? createBrowserPkEngine(), [engine]);
  useEffect(
    () => (engine ? undefined : () => activeEngine.dispose()),
    [engine, activeEngine],
  );
  const [state, rawDispatch] = useReducer(
    workbenchReducer,
    { adapter: activeStorage, showLanding: initialView === 'landing' },
    ({ adapter, showLanding }) =>
      createInitialWorkbenchState(loadPersistedProfile(adapter), { showLanding }),
  );

  // Track whether profile has been mutated since mount/reset so initial blank mount or Reset does not write back to storage
  const shouldPersistRef = useRef(false);

  const dispatch = useCallback(
    (action: WorkbenchAction) => {
      const persistence = selectProfilePersistence(action);
      if (persistence === 'clear') {
        shouldPersistRef.current = false;
        clearPersistedProfile(activeStorage);
      } else if (persistence === 'persist') {
        shouldPersistRef.current = true;
      }
      rawDispatch(action);
    },
    [activeStorage],
  );

  const profile = useMemo(
    () =>
      selectActiveProfile({
        meta: state.meta,
        doseInput: state.doseInput,
        steadyStateIntervalInput: state.steadyStateIntervalInput,
        dosingDrafts: state.dosingDrafts,
        bodyWeightInput: state.bodyWeightInput,
        infusionDurationInput: state.infusionDurationInput,
        bioavailabilityInput: state.bioavailabilityInput,
        drafts: state.drafts,
      }),
    [
      state.meta,
      state.doseInput,
      state.steadyStateIntervalInput,
      state.dosingDrafts,
      state.bodyWeightInput,
      state.infusionDurationInput,
      state.bioavailabilityInput,
      state.drafts,
    ],
  );
  const gate = useMemo(() => evaluateProfileGate(profile), [profile]);
  const modelingRequest = useMemo<ModelingRequest | null>(
    () => (gate.ready ? { profile, flipFlop: state.flipFlopMode } : null),
    [gate.ready, profile, state.flipFlopMode],
  );
  const { modeling: latestModeling, fitStatus } = usePkModeling(activeEngine, modelingRequest);
  const modeling = gate.ready ? latestModeling : null;
  const activeCandidate = useMemo(
    () => selectActiveModelCandidate(modeling, state.selectedModelOverride),
    [modeling, state.selectedModelOverride],
  );
  const nca = useMemo(() => {
    if (!gate.ready || !modeling) {
      return null;
    }
    const effectiveRoute = activeCandidate?.route ?? modeling.routeInference.resolvedRoute;
    const effectiveInfusionDurationHours =
      effectiveRoute === 'iv-infusion'
        ? (getCandidateInfusionDurationBase(activeCandidate) ??
          modeling.routeInference.effectiveInfusionDurationBase ??
          undefined)
        : undefined;
    return computeNca(profile, {
      inferredRoute: effectiveRoute,
      inferredInfusionDurationHours: effectiveInfusionDurationHours,
      intervalIndex: state.selectedNcaIntervalIndex,
      confirmSteadyState: state.confirmNcaSteadyState,
    });
  }, [
    gate.ready,
    modeling,
    activeCandidate,
    profile,
    state.selectedNcaIntervalIndex,
    state.confirmNcaSteadyState,
  ]);

  const modelingContext: ModelingViewContext = useMemo(
    () => ({
      modeling,
      fitStatus,
      activeCandidate,
      modelOverride: state.selectedModelOverride,
      showFeatheringOverlay: state.showFeatheringOverlay,
      postPlotInputs: {
        manualRoute: profile.dosingEvents[0]?.route ?? null,
        infusionDurationInput: state.infusionDurationInput,
        bioavailabilityInput: state.bioavailabilityInput,
        flipFlopMode: state.flipFlopMode,
        lagTimeMode: profile.lagTimeMode ?? DEFAULT_LAG_TIME_MODE,
      },
    }),
    [
      modeling,
      fitStatus,
      activeCandidate,
      state.selectedModelOverride,
      state.showFeatheringOverlay,
      profile.dosingEvents,
      profile.lagTimeMode,
      state.infusionDurationInput,
      state.bioavailabilityInput,
      state.flipFlopMode,
    ],
  );

  useEffect(() => {
    if (shouldPersistRef.current) {
      savePersistedProfile(activeStorage, profile);
    }
  }, [activeStorage, profile]);

  const handleExportCsv = useCallback(() => {
    if (!nca) {
      return;
    }
    const csv = buildParametersCsv({ profile, nca, modeling, activeCandidate });
    activeExportAdapter.download({
      filename: `pk-parameters-${sanitizeFilenamePart(profile.subjectId)}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      content: csv,
    });
  }, [activeExportAdapter, profile, nca, modeling, activeCandidate]);

  const handleExportSnapshot = useCallback(() => {
    const json = serializeWorkspaceSnapshot(state);
    activeExportAdapter.download({
      filename: `pk-snapshot-${sanitizeFilenamePart(profile.subjectId)}.json`,
      mimeType: 'application/json;charset=utf-8',
      content: json,
    });
  }, [activeExportAdapter, state, profile.subjectId]);

  const handleImportSnapshotText = useCallback(
    (rawJson: string) => {
      const parsed = parseWorkspaceSnapshot(rawJson);
      if (parsed.ok) {
        dispatch({ type: 'RESTORE_SNAPSHOT', snapshot: parsed.snapshot });
      } else {
        dispatch({
          type: 'SET_SNAPSHOT_FEEDBACK',
          feedback: { kind: 'error', message: parsed.error },
        });
      }
    },
    [dispatch],
  );

  const handleImportSnapshotError = useCallback(
    (message: string) => {
      dispatch({
        type: 'SET_SNAPSHOT_FEEDBACK',
        feedback: { kind: 'error', message },
      });
    },
    [dispatch],
  );

  const hasWorkspaceData = useMemo(() => selectHasWorkspaceData(state), [state]);

  const exportControls: WorkbenchExportControls = useMemo(
    () => ({
      hasWorkspaceData,
      canPrintReport: Boolean(gate.ready && nca) && fitStatus !== 'pending',
      printReportOpen: state.printReportOpen,
      snapshotFeedback: state.snapshotFeedback,
      onExportSnapshot: handleExportSnapshot,
      onImportSnapshotText: handleImportSnapshotText,
      onImportSnapshotError: handleImportSnapshotError,
      onTogglePrintReport: () => dispatch({ type: 'TOGGLE_PRINT_REPORT' }),
      onDismissSnapshotFeedback: () =>
        dispatch({ type: 'SET_SNAPSHOT_FEEDBACK', feedback: null }),
    }),
    [
      hasWorkspaceData,
      gate.ready,
      nca,
      fitStatus,
      state.printReportOpen,
      state.snapshotFeedback,
      handleExportSnapshot,
      handleImportSnapshotText,
      handleImportSnapshotError,
      dispatch,
    ],
  );

  const parametersExportActions: ParametersExportActions = useMemo(
    () => ({
      onExportCsv: handleExportCsv,
      onExportSnapshot: handleExportSnapshot,
      onOpenPrintReport: () => dispatch({ type: 'SET_PRINT_REPORT_OPEN', open: true }),
    }),
    [handleExportCsv, handleExportSnapshot, dispatch],
  );

  const printableReportActions: PrintableReportActions = useMemo(
    () => ({
      onExportCsv: handleExportCsv,
      onExportSnapshot: handleExportSnapshot,
      onClose: () => dispatch({ type: 'SET_PRINT_REPORT_OPEN', open: false }),
    }),
    [handleExportCsv, handleExportSnapshot, dispatch],
  );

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

  const showPrintReport = state.printReportOpen && gate.ready && nca !== null;
  const viewKey = showPrintReport ? 'print-report' : state.showLanding ? 'landing' : state.activeStage;

  return (
    <ExportProvider adapter={activeExportAdapter}>
      <ThemeProvider storage={activeStorage}>
        <WorkbenchShell
          showLanding={state.showLanding && !showPrintReport}
          activeStage={state.activeStage}
          onOpenLanding={() => dispatch({ type: 'OPEN_LANDING' })}
          onSelectStage={(stage) => dispatch({ type: 'SELECT_STAGE', stage })}
          profile={profile}
          gate={gate}
          onResetProfile={() => dispatch({ type: 'RESET_PROFILE' })}
          exportControls={exportControls}
        >
          <LoadErrorBoundary resetKey={viewKey} fallback={<StageLoadErrorFallback />}>
            <Suspense fallback={<StageLoadingFallback />}>
              {showPrintReport ? (
                <PrintableReport
                  profile={profile}
                  nca={nca}
                  modelingContext={modelingContext}
                  clinicalDosing={state.clinicalDosing}
                  actions={printableReportActions}
                />
              ) : state.showLanding ? (
                <LandingStage
                  onStartProfileFlow={() => dispatch({ type: 'SELECT_STAGE', stage: 'input-dose' })}
                  onStartDirectDosing={() =>
                    dispatch({ type: 'SELECT_STAGE', stage: 'clinical-dosing' })
                  }
                />
              ) : (
                <>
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
                      exportActions={parametersExportActions}
                      dispatch={dispatch}
                    />
                  )}

                  {state.activeStage === 'clinical-dosing' && (
                    <ClinicalDosingStage
                      profile={profile}
                      hasReadyProfile={gate.ready}
                      activeCandidate={activeCandidate}
                      clinicalDosing={state.clinicalDosing}
                      dispatch={dispatch}
                    />
                  )}
                </>
              )}
            </Suspense>
          </LoadErrorBoundary>
        </WorkbenchShell>
      </ThemeProvider>
    </ExportProvider>
  );
}

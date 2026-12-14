import { type ChangeEvent, type ReactNode } from 'react';
import {
  Activity,
  Download,
  FolderOpen,
  Moon,
  Pill,
  Printer,
  RotateCcw,
  Sigma,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { type ConcentrationTimeProfile, type ProfileGateResult } from '../../pk';
import { useExportAdapter } from '../export/ExportProvider';
import { useTheme } from '../theme/ThemeProvider';
import { describeObservationStatus } from './state/observationStatus';
import { type SnapshotFeedback } from './state/workbenchState';

export const WORKBENCH_STAGE_IDS = [
  'input-dose',
  'plot-model-id',
  'parameters-proof',
  'clinical-dosing',
] as const;

export type WorkbenchStageId = (typeof WORKBENCH_STAGE_IDS)[number];

export interface WorkbenchStageMeta {
  readonly id: WorkbenchStageId;
  readonly step: number;
  readonly label: string;
}

const WORKBENCH_STAGES: readonly WorkbenchStageMeta[] = [
  { id: 'input-dose', step: 1, label: 'Input & Dose' },
  { id: 'plot-model-id', step: 2, label: 'Plot & Model ID' },
  { id: 'parameters-proof', step: 3, label: 'Parameters & Proof' },
  { id: 'clinical-dosing', step: 4, label: 'Clinical Dosing' },
];

function StageIcon({ stageId }: { readonly stageId: WorkbenchStageId }) {
  switch (stageId) {
    case 'input-dose':
      return <SlidersHorizontal size={14} strokeWidth={2.2} aria-hidden="true" />;
    case 'plot-model-id':
      return <Activity size={14} strokeWidth={2.2} aria-hidden="true" />;
    case 'parameters-proof':
      return <Sigma size={14} strokeWidth={2.2} aria-hidden="true" />;
    case 'clinical-dosing':
      return <Pill size={14} strokeWidth={2.2} aria-hidden="true" />;
  }
}

export interface WorkbenchExportControls {
  readonly hasWorkspaceData: boolean;
  readonly canPrintReport: boolean;
  readonly printReportOpen: boolean;
  readonly snapshotFeedback: SnapshotFeedback | null;
  readonly onExportSnapshot: () => void;
  readonly onImportSnapshotText: (rawJson: string) => void;
  readonly onImportSnapshotError: (message: string) => void;
  readonly onTogglePrintReport: () => void;
  readonly onDismissSnapshotFeedback: () => void;
}

export interface WorkbenchShellProps {
  readonly showLanding: boolean;
  readonly activeStage: WorkbenchStageId;
  readonly onOpenLanding: () => void;
  readonly onSelectStage: (stage: WorkbenchStageId) => void;
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly onResetProfile: () => void;
  readonly exportControls: WorkbenchExportControls;
  readonly children: ReactNode;
}

export function WorkbenchShell({
  showLanding,
  activeStage,
  onOpenLanding,
  onSelectStage,
  profile,
  gate,
  onResetProfile,
  exportControls,
  children,
}: WorkbenchShellProps) {
  const { mode, toggleTheme } = useTheme();
  const exportAdapter = useExportAdapter();
  const nextThemeLabel = mode === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
  const observationStatus = describeObservationStatus(profile.observations, gate.issues);

  const handleSnapshotFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    void exportAdapter
      .readFileAsText(file)
      .then((rawJson) => {
        exportControls.onImportSnapshotText(rawJson);
      })
      .catch(() => {
        exportControls.onImportSnapshotError(
          `Could not read snapshot file "${file.name}". Please check the file and try again.`,
        );
      });
  };

  return (
    <div className="pk-workbench" data-testid="workbench-root" data-theme={mode}>
      <header className="pk-topbar">
        <div className="pk-topbar-brand">
          <button
            type="button"
            className="pk-brand-home-btn"
            onClick={onOpenLanding}
            title="Return to PK Calculator Home"
          >
            <div className="pk-brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path
                  d="M3 19C5.5 19 6.5 5 9 5C11.5 5 12.2 13.5 15.5 16.2C17.6 17.9 19.6 18.6 21.5 18.9"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="9" cy="5" r="2.2" fill="currentColor" />
              </svg>
            </div>
            <span className="pk-brand-title">PK Calculator</span>
          </button>

          {!showLanding && (
            <span className="pk-brand-subject-pill" title={`Subject: ${profile.subjectId}`}>
              {profile.subjectId}
            </span>
          )}
        </div>

        {!showLanding && (
          <nav className="pk-nav-rail" aria-label="Workbench stages">
            {WORKBENCH_STAGES.map((stage) => {
              const isActive = !exportControls.printReportOpen && stage.id === activeStage;
              return (
                <button
                  key={stage.id}
                  type="button"
                  className={isActive ? 'md-nav-item md-nav-item-active' : 'md-nav-item'}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onSelectStage(stage.id)}
                >
                  <StageIcon stageId={stage.id} />
                  <span>{stage.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        <div className="pk-topbar-actions">
          {!showLanding && (
            <>
              <span
                className={
                  gate.ready
                    ? 'pk-status-chip pk-status-chip-ready'
                    : 'pk-status-chip pk-status-chip-blocked'
                }
                title={observationStatus.detail}
              >
                <span className="pk-status-dot" aria-hidden="true" />
                <span aria-hidden="true">{observationStatus.label}</span>
                <span className="pk-sr-only">{observationStatus.detail}</span>
              </span>
              <span className="pk-topbar-divider" aria-hidden="true" />
            </>
          )}

          {!showLanding && exportControls.hasWorkspaceData && (
            <button
              type="button"
              className="md-btn md-btn-tonal md-btn-sm"
              aria-label="Export JSON"
              title="Save workspace snapshot (.json)"
              onClick={exportControls.onExportSnapshot}
            >
              <Download size={14} strokeWidth={2.1} aria-hidden="true" />
              <span className="pk-topbar-label-hide-sm">Export JSON</span>
            </button>
          )}

          <label
            className="md-btn md-btn-outlined md-btn-sm pk-import-json-label"
            title="Restore saved workspace snapshot (.json)"
          >
            <FolderOpen size={14} strokeWidth={2.1} aria-hidden="true" />
            <span className="pk-topbar-label-hide-sm">Import JSON</span>
            <input
              type="file"
              accept=".json,application/json"
              className="pk-sr-file-input"
              aria-label="Import JSON Snapshot"
              onChange={handleSnapshotFileChange}
            />
          </label>

          {!showLanding && exportControls.canPrintReport && (
            <button
              type="button"
              className={
                exportControls.printReportOpen
                  ? 'md-btn md-btn-filled md-btn-sm'
                  : 'md-btn md-btn-tonal md-btn-sm'
              }
              aria-label={exportControls.printReportOpen ? 'Exit Print Report' : 'Print / PDF Report'}
              title={exportControls.printReportOpen ? 'Exit Print Report' : 'Print / PDF Report'}
              onClick={exportControls.onTogglePrintReport}
            >
              <Printer size={14} strokeWidth={2.1} aria-hidden="true" />
              <span className="pk-topbar-label-hide-sm">
                {exportControls.printReportOpen ? 'Exit PDF' : 'PDF'}
              </span>
            </button>
          )}

          <button
            type="button"
            className="md-icon-btn md-icon-btn-surface"
            onClick={toggleTheme}
            aria-label={nextThemeLabel}
            title={nextThemeLabel}
          >
            {mode === 'light' ? (
              <Moon size={15} strokeWidth={2.1} aria-hidden="true" />
            ) : (
              <Sun size={15} strokeWidth={2.1} aria-hidden="true" />
            )}
          </button>

          {!showLanding && exportControls.hasWorkspaceData && (
            <button
              type="button"
              className="md-icon-btn md-icon-btn-surface"
              onClick={onResetProfile}
              aria-label="Reset / New Profile"
              title="Reset / New Profile"
            >
              <RotateCcw size={15} strokeWidth={2.1} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {exportControls.snapshotFeedback && (
        <div
          role={exportControls.snapshotFeedback.kind === 'error' ? 'alert' : 'status'}
          data-testid="snapshot-feedback-banner"
          className={
            exportControls.snapshotFeedback.kind === 'error'
              ? 'pk-snapshot-banner pk-snapshot-banner-error'
              : 'pk-snapshot-banner pk-snapshot-banner-info'
          }
        >
          <span>{exportControls.snapshotFeedback.message}</span>
          <button
            type="button"
            className="md-btn md-btn-text md-btn-sm"
            onClick={exportControls.onDismissSnapshotFeedback}
          >
            <X size={14} aria-hidden="true" />
            Dismiss
          </button>
        </div>
      )}

      <div className="pk-shell-body">
        <main className="pk-stage-main" data-layout={showLanding ? 'full-bleed' : undefined}>
          {children}
        </main>
      </div>
    </div>
  );
}

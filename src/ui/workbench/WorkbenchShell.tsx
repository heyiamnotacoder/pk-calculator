import { type ChangeEvent, type ReactNode } from 'react';
import { type ConcentrationTimeProfile, type ProfileGateResult } from '../../pk';
import { useExportAdapter } from '../export/ExportProvider';
import { useTheme } from '../theme/ThemeProvider';
import { type SnapshotFeedback } from './workbenchState';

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

export interface WorkbenchExportControls {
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
  readonly activeStage: WorkbenchStageId;
  readonly onSelectStage: (stage: WorkbenchStageId) => void;
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly onResetProfile: () => void;
  readonly exportControls: WorkbenchExportControls;
  readonly children: ReactNode;
}

export function WorkbenchShell({
  activeStage,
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
          <div className="pk-brand-mark" aria-hidden="true">
            PK
          </div>
          <div>
            <h1 className="pk-brand-title">PK Calculator</h1>
            <p className="pk-brand-subtitle">
              Deterministic Single-Profile Pharmacokinetic Workbench · {profile.subjectId}
            </p>
          </div>
        </div>

        <div className="pk-topbar-actions">
          <span
            className={
              gate.ready
                ? 'pk-status-chip pk-status-chip-ready'
                : 'pk-status-chip pk-status-chip-blocked'
            }
          >
            {gate.ready
              ? `Ready · ${gate.activeObservationCount} active`
              : `${gate.activeObservationCount}/3 observations`}
          </span>

          <button
            type="button"
            className="md-btn md-btn-outlined"
            onClick={exportControls.onExportSnapshot}
          >
            Export JSON
          </button>

          <label className="md-btn md-btn-outlined pk-import-json-label">
            <span>Import JSON</span>
            <input
              type="file"
              accept=".json,application/json"
              className="pk-sr-file-input"
              aria-label="Import JSON Snapshot"
              onChange={handleSnapshotFileChange}
            />
          </label>

          {exportControls.canPrintReport && (
            <button
              type="button"
              className={
                exportControls.printReportOpen
                  ? 'md-btn md-btn-filled'
                  : 'md-btn md-btn-tonal'
              }
              onClick={exportControls.onTogglePrintReport}
            >
              {exportControls.printReportOpen ? 'Exit Print Report' : 'Print / PDF Report'}
            </button>
          )}

          <button
            type="button"
            className="md-btn md-btn-outlined"
            onClick={toggleTheme}
            aria-label={nextThemeLabel}
          >
            {mode === 'light' ? 'Dark theme' : 'Light theme'}
          </button>

          <button type="button" className="md-btn md-btn-tonal" onClick={onResetProfile}>
            Reset / New Profile
          </button>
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
            className="md-btn md-btn-text"
            onClick={exportControls.onDismissSnapshotFeedback}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="pk-shell-body">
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
                <span className="md-nav-step" aria-hidden="true">
                  {stage.step}
                </span>
                <span>{stage.label}</span>
              </button>
            );
          })}
        </nav>

        <main className="pk-stage-main">{children}</main>
      </div>
    </div>
  );
}

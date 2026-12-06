import { type ReactNode } from 'react';
import { type ConcentrationTimeProfile, type ProfileGateResult } from '../../pk';
import { useTheme } from '../theme/ThemeProvider';

export type WorkbenchStageId =
  | 'input-dose'
  | 'plot-model-id'
  | 'parameters-proof'
  | 'clinical-dosing';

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

export interface WorkbenchShellProps {
  readonly activeStage: WorkbenchStageId;
  readonly onSelectStage: (stage: WorkbenchStageId) => void;
  readonly profile: ConcentrationTimeProfile;
  readonly gate: ProfileGateResult;
  readonly onResetProfile: () => void;
  readonly children: ReactNode;
}

export function WorkbenchShell({
  activeStage,
  onSelectStage,
  profile,
  gate,
  onResetProfile,
  children,
}: WorkbenchShellProps) {
  const { mode, toggleTheme } = useTheme();
  const nextThemeLabel = mode === 'light' ? 'Switch to dark theme' : 'Switch to light theme';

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

      <div className="pk-shell-body">
        <nav className="pk-nav-rail" aria-label="Workbench stages">
          {WORKBENCH_STAGES.map((stage) => {
            const isActive = stage.id === activeStage;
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

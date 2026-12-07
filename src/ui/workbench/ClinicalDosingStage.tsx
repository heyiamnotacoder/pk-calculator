import { useId, useMemo, type Dispatch, type KeyboardEvent } from 'react';
import {
  extractLinkedLinearParameters,
  type ConcentrationTimeProfile,
  type LinearDosingMode,
  type ModelCandidateResult,
} from '../../pk';
import { ClinicalDosingPkSourceCard } from './ClinicalDosingPkSourceCard';
import { ClinicalDosingQueryCard } from './ClinicalDosingQueryCard';
import { ClinicalDosingResultsPanel } from './ClinicalDosingResultsPanel';
import {
  type ClinicalDosingAction,
  type ClinicalDosingState,
} from './clinicalDosingReducer';
import { selectActiveClinicalDosingView } from './clinicalDosingViewSelector';
import { type WorkbenchAction } from './workbenchReducer';

export interface ClinicalDosingStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly hasReadyProfile: boolean;
  readonly activeCandidate: ModelCandidateResult | null;
  readonly clinicalDosing: ClinicalDosingState;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

const MODE_TABS: readonly {
  readonly id: LinearDosingMode;
  readonly label: string;
}[] = [
  { id: 'target-css', label: 'Target Css,avg' },
  { id: 'peak-trough', label: 'Peak & Trough Window' },
  { id: 'dose-adjustment', label: 'Dose Adjustment' },
];

export function ClinicalDosingStage({
  profile,
  hasReadyProfile,
  activeCandidate,
  clinicalDosing,
  dispatch,
}: ClinicalDosingStageProps) {
  const idPrefix = useId();
  const linkedExtraction = useMemo(
    () => extractLinkedLinearParameters(hasReadyProfile ? profile : null, activeCandidate),
    [hasReadyProfile, profile, activeCandidate],
  );

  const view = useMemo(
    () => selectActiveClinicalDosingView(clinicalDosing, linkedExtraction),
    [clinicalDosing, linkedExtraction],
  );

  const onDosingAction = (action: ClinicalDosingAction) =>
    dispatch({ type: 'CLINICAL_DOSING', action });

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
      return;
    }
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = (currentIndex + delta + MODE_TABS.length) % MODE_TABS.length;
    onDosingAction({ type: 'SET_MODE', mode: MODE_TABS[nextIndex]!.id });
  };

  const panelId = `${idPrefix}-panel`;
  const activeTabId = `${idPrefix}-tab-${clinicalDosing.mode}`;

  return (
    <section className="pk-stack" aria-label="Clinical Dosing Target-to-Dose Queries">
      <div className="md-surface-card pk-dosing-header-card">
        <div className="pk-card-header">
          <div>
            <h2 className="pk-card-title">Clinical Dosing (Linear Target-to-Dose)</h2>
            <p className="pk-card-description">
              Compute target maintenance doses, loading doses, practical intervals, and steady-state
              dose adjustments in either linked profile mode or standalone manual PK mode.
            </p>
          </div>
          <button
            type="button"
            className="md-btn md-btn-outlined"
            onClick={() => onDosingAction({ type: 'RESET_CLINICAL_DOSING' })}
          >
            Reset Dosing Inputs
          </button>
        </div>

        <div
          className="md-segmented pk-dosing-mode-tabs"
          role="tablist"
          aria-label="Linear Target-to-Dose mode"
        >
          {MODE_TABS.map((tab, idx) => {
            const isActive = clinicalDosing.mode === tab.id;
            return (
              <button
                key={tab.id}
                id={`${idPrefix}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={panelId}
                tabIndex={isActive ? 0 : -1}
                className={
                  isActive ? 'md-segmented-btn md-segmented-btn-active' : 'md-segmented-btn'
                }
                onClick={() => onDosingAction({ type: 'SET_MODE', mode: tab.id })}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={activeTabId}
        className="pk-dosing-layout"
      >
        <div className="pk-stack">
          <ClinicalDosingPkSourceCard
            state={clinicalDosing}
            view={view}
            onAction={onDosingAction}
            onGoToInputStage={() => dispatch({ type: 'SELECT_STAGE', stage: 'input-dose' })}
          />
          <ClinicalDosingQueryCard state={clinicalDosing} view={view} onAction={onDosingAction} />
        </div>

        <ClinicalDosingResultsPanel state={clinicalDosing} view={view} />
      </div>
    </section>
  );
}

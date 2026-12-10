import { useId, useMemo, type Dispatch, type KeyboardEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  extractLinkedLinearParameters,
  extractLinkedMichaelisMentenParameters,
  type ClinicalDosingMode,
  type ConcentrationTimeProfile,
  type ModelCandidateResult,
} from '../../../pk';
import { ClinicalDosingPkSourceCard } from './ClinicalDosingPkSourceCard';
import { ClinicalDosingQueryCard } from './ClinicalDosingQueryCard';
import { ClinicalDosingResultsPanel } from './ClinicalDosingResultsPanel';
import { MmClinicalDosingQueryCard } from './MmClinicalDosingQueryCard';
import { MmClinicalDosingResultsPanel } from './MmClinicalDosingResultsPanel';
import { MmClinicalDosingSourceCard } from './MmClinicalDosingSourceCard';
import { type ClinicalDosingAction, type ClinicalDosingState } from '../state/clinicalDosingReducer';
import { selectActiveClinicalDosingView } from '../state/clinicalDosingViewSelector';
import { selectActiveMmClinicalDosingView } from '../state/mmClinicalDosingViewSelector';
import { type WorkbenchAction } from '../state/workbenchReducer';

export interface ClinicalDosingStageProps {
  readonly profile: ConcentrationTimeProfile;
  readonly hasReadyProfile: boolean;
  readonly activeCandidate: ModelCandidateResult | null;
  readonly clinicalDosing: ClinicalDosingState;
  readonly dispatch: Dispatch<WorkbenchAction>;
}

const MODE_TABS: readonly {
  readonly id: ClinicalDosingMode;
  readonly label: string;
}[] = [
  { id: 'target-css', label: 'Target Css,avg' },
  { id: 'peak-trough', label: 'Peak & Trough Window' },
  { id: 'dose-adjustment', label: 'Dose Adjustment' },
  { id: 'michaelis-menten', label: 'Michaelis–Menten (Non-Linear)' },
];

export function ClinicalDosingStage({
  profile,
  hasReadyProfile,
  activeCandidate,
  clinicalDosing,
  dispatch,
}: ClinicalDosingStageProps) {
  const idPrefix = useId();
  const linkedLinearExtraction = useMemo(
    () => extractLinkedLinearParameters(hasReadyProfile ? profile : null, activeCandidate),
    [hasReadyProfile, profile, activeCandidate],
  );
  const linkedMmExtraction = useMemo(
    () => extractLinkedMichaelisMentenParameters(hasReadyProfile ? profile : null, activeCandidate),
    [hasReadyProfile, profile, activeCandidate],
  );

  const linearView = useMemo(
    () => selectActiveClinicalDosingView(clinicalDosing, linkedLinearExtraction),
    [clinicalDosing, linkedLinearExtraction],
  );
  const mmView = useMemo(
    () => selectActiveMmClinicalDosingView(clinicalDosing, linkedMmExtraction),
    [clinicalDosing, linkedMmExtraction],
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
  const isMmMode = clinicalDosing.mode === 'michaelis-menten';

  const goToInputStage = () => dispatch({ type: 'SELECT_STAGE', stage: 'input-dose' });
  const queryCard = isMmMode ? (
    <MmClinicalDosingQueryCard
     
      state={clinicalDosing}
      view={mmView}
      onAction={onDosingAction}
    />
  ) : (
    <ClinicalDosingQueryCard
     
      state={clinicalDosing}
      view={linearView}
      onAction={onDosingAction}
    />
  );
  const sourceCard = isMmMode ? (
    <MmClinicalDosingSourceCard
     
      state={clinicalDosing}
      view={mmView}
      onAction={onDosingAction}
      onGoToInputStage={goToInputStage}
    />
  ) : (
    <ClinicalDosingPkSourceCard
     
      state={clinicalDosing}
      view={linearView}
      onAction={onDosingAction}
      onGoToInputStage={goToInputStage}
    />
  );
  const resultsPanel = isMmMode ? (
    <MmClinicalDosingResultsPanel view={mmView} />
  ) : (
    <ClinicalDosingResultsPanel state={clinicalDosing} view={linearView} />
  );
  const hasResults = isMmMode ? mmView.hasResults : linearView.hasResults;

  return (
    <section
      className="pk-stack pk-dosing-stage"
      aria-label="Clinical Dosing Target-to-Dose Queries"
    >
      <div
        className="md-surface-card pk-dosing-header-card"
        data-testid="clinical-dosing-header-card"
      >
        <div className="pk-card-header">
          <div>
            <h2 className="pk-card-title">
              {isMmMode
                ? 'Clinical Dosing (Michaelis–Menten Target-to-Dose)'
                : 'Clinical Dosing (Target-to-Dose)'}
            </h2>
            <p className="pk-card-description">
              {isMmMode
                ? 'Compute capacity-limited steady-state dosing rates, 2-point Phenytoin Vmax/Km estimates, saturation guardrails, and RK4 nonlinear multi-dose simulations.'
                : 'Compute target maintenance doses, loading doses, practical intervals, linear dose adjustments, and Michaelis–Menten nonlinear regimens in linked or standalone mode.'}
            </p>
          </div>
          <button
            type="button"
            className="md-btn md-btn-outlined md-btn-sm"
            onClick={() => onDosingAction({ type: 'RESET_CLINICAL_DOSING' })}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset Dosing Inputs
          </button>
        </div>

        <div
          className="md-segmented pk-dosing-mode-tabs"
          role="tablist"
          aria-label="Clinical Target-to-Dose mode"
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

      {/* Keyed by mode: each switch remounts the panel; results mount only once output is ready */}
      <div
        key={clinicalDosing.mode}
        id={panelId}
        role="tabpanel"
        aria-labelledby={activeTabId}
        data-layout={hasResults ? 'split' : 'centered'}
        className={hasResults ? 'pk-dosing-layout pk-dosing-layout-split' : 'pk-dosing-layout'}
      >
        <div className="pk-stack pk-dosing-input-col" data-testid="clinical-dosing-input-col">
          {queryCard}
          {sourceCard}
        </div>
        {hasResults && <div className="pk-dosing-results-col">{resultsPanel}</div>}
      </div>
    </section>
  );
}

import { useId, useReducer, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { type DerivationStep, type DerivationTraceSection } from '../../pk';
import { KatexFormula } from '../math/KatexFormula';
import {
  createInitialAccordionState,
  derivationTraceAccordionReducer,
  isSectionExpanded,
} from './derivationTraceReducer';

export interface DerivationTraceExtraTile {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly badges?: readonly string[];
  readonly content: ReactNode;
}

export interface DerivationTracePanelProps {
  readonly title: string;
  readonly description?: string;
  readonly sections: readonly DerivationTraceSection[];
  readonly extraTiles?: readonly DerivationTraceExtraTile[];
  /** Only the printable report expands every section; on screen the trace opens compact. */
  readonly defaultExpandAll?: boolean;
  readonly testId?: string;
}

interface TraceAccordionTileProps {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly badges?: readonly string[];
  readonly expanded: boolean;
  readonly contentId: string;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}

function TraceAccordionTile({
  id,
  title,
  subtitle,
  badges,
  expanded,
  contentId,
  onToggle,
  children,
}: TraceAccordionTileProps) {
  return (
    <div
      className={expanded ? 'pk-trace-accordion pk-trace-accordion-open' : 'pk-trace-accordion'}
      data-testid={`derivation-section-${id}`}
    >
      <h4 className="pk-trace-accordion-header-wrap">
        <button
          type="button"
          className="pk-trace-accordion-trigger"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={onToggle}
        >
          <div className="pk-trace-accordion-heading">
            <span className="pk-trace-accordion-title">{title}</span>
            <span className="pk-trace-accordion-subtitle">{subtitle}</span>
          </div>

          <div className="pk-trace-accordion-meta">
            {badges && badges.length > 0 && (
              <div className="pk-trace-badge-row">
                {badges.map((badge) => (
                  <span key={badge} className="pk-meta-pill pk-trace-badge">
                    {badge}
                  </span>
                ))}
              </div>
            )}
            <span className="pk-trace-chevron" aria-hidden="true">
              <ChevronDown size={15} strokeWidth={2.3} />
            </span>
          </div>
        </button>
      </h4>

      {expanded && (
        <div id={contentId} className="pk-trace-accordion-body">
          {children}
        </div>
      )}
    </div>
  );
}

function DerivationStepCard({
  step,
  stepNumber,
}: {
  readonly step: DerivationStep;
  readonly stepNumber: number;
}) {
  return (
    <article
      className="pk-trace-step"
      data-testid={`derivation-step-${step.id}`}
    >
      <div className="pk-trace-step-header">
        <div className="pk-trace-step-title-row">
          <span className="pk-trace-step-index" aria-hidden="true">
            {stepNumber}
          </span>
          <h5 className="pk-trace-step-title">{step.title}</h5>
        </div>

        {step.resultFormatted !== undefined && step.resultFormatted !== null && (
          <span className="pk-trace-result-chip" data-testid="derivation-step-result">
            {step.resultFormatted}
            {step.resultUnit ? ` ${step.resultUnit}` : ''}
          </span>
        )}
      </div>

      <div className="pk-trace-equations">
        <div className="pk-trace-eq-block">
          <span className="pk-trace-eq-label">Symbolic Formula</span>
          <KatexFormula latex={step.symbolicLatex} displayMode />
        </div>

        <div className="pk-trace-eq-block pk-trace-eq-substituted">
          <span className="pk-trace-eq-label">Substituted Calculation</span>
          <KatexFormula latex={step.substitutedLatex} displayMode />
        </div>
      </div>

      {step.intermediates.length > 0 && (
        <div className="pk-trace-intermediates" aria-label="Intermediate values">
          <span className="pk-trace-sublabel">Intermediate Values</span>
          <dl className="pk-trace-kv-grid">
            {step.intermediates.map((item, idx) => (
              <div key={`${item.label}-${idx}`} className="pk-trace-kv-item">
                <dt className="pk-trace-kv-label">
                  {item.symbolLatex && (
                    <span className="pk-trace-kv-symbol">
                      <KatexFormula latex={item.symbolLatex} />
                    </span>
                  )}
                  <span>{item.label}</span>
                </dt>
                <dd className="pk-trace-kv-value">
                  {item.formatted}
                  {item.unit ? ` ${item.unit}` : ''}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {step.notes.length > 0 && (
        <ul className="pk-trace-notes">
          {step.notes.map((note, idx) => (
            <li key={`${step.id}-note-${idx}`}>{note}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function DerivationTracePanel({
  title,
  description,
  sections,
  extraTiles = [],
  defaultExpandAll = false,
  testId,
}: DerivationTracePanelProps) {
  const idPrefix = useId();
  const [accordionState, dispatch] = useReducer(
    derivationTraceAccordionReducer,
    { defaultExpanded: defaultExpandAll },
    createInitialAccordionState,
  );

  if (sections.length === 0 && extraTiles.length === 0) {
    return null;
  }

  return (
    <section
      className="md-surface-card pk-trace-panel"
      aria-label={title}
      data-testid={testId}
    >
      <div className="pk-card-header pk-trace-header">
        <div>
          <h3 className="pk-card-title">{title}</h3>
          {description && <p className="pk-card-description">{description}</p>}
        </div>

        <div className="pk-trace-toolbar" role="group" aria-label="Derivation Trace section controls">
          <button
            type="button"
            className="md-btn md-btn-tonal pk-trace-toolbar-btn"
            onClick={() => dispatch({ type: 'EXPAND_ALL' })}
          >
            Expand All
          </button>
          <button
            type="button"
            className="md-btn md-btn-outlined pk-trace-toolbar-btn"
            onClick={() => dispatch({ type: 'COLLAPSE_ALL' })}
          >
            Collapse All
          </button>
        </div>
      </div>

      <div className="pk-trace-accordion-list">
        {sections.map((section) => (
          <TraceAccordionTile
            key={section.id}
            id={section.id}
            title={section.title}
            subtitle={`${section.subtitle} · ${section.steps.length} ${section.steps.length === 1 ? 'step' : 'steps'}`}
            badges={section.badges}
            expanded={isSectionExpanded(accordionState, section.id)}
            contentId={`${idPrefix}-section-${section.id}`}
            onToggle={() => dispatch({ type: 'TOGGLE_SECTION', sectionId: section.id })}
          >
            {section.steps.map((step, idx) => (
              <DerivationStepCard key={step.id} step={step} stepNumber={idx + 1} />
            ))}
          </TraceAccordionTile>
        ))}

        {extraTiles.map((tile) => (
          <TraceAccordionTile
            key={tile.id}
            id={tile.id}
            title={tile.title}
            subtitle={tile.subtitle}
            badges={tile.badges}
            expanded={isSectionExpanded(accordionState, tile.id)}
            contentId={`${idPrefix}-section-${tile.id}`}
            onToggle={() => dispatch({ type: 'TOGGLE_SECTION', sectionId: tile.id })}
          >
            {tile.content}
          </TraceAccordionTile>
        ))}
      </div>
    </section>
  );
}

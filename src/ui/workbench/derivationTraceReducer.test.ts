import { describe, expect, it } from 'vitest';
import {
  createInitialAccordionState,
  derivationTraceAccordionReducer,
  isSectionExpanded,
} from './derivationTraceReducer';

describe('derivationTraceAccordionReducer', () => {
  it('initializes collapsed by default except for specified initialExpandedIds', () => {
    const state = createInitialAccordionState({
      defaultExpanded: false,
      initialExpandedIds: ['nca-terminal-phase', 'model-identification'],
    });
    expect(isSectionExpanded(state, 'nca-terminal-phase')).toBe(true);
    expect(isSectionExpanded(state, 'model-identification')).toBe(true);
    expect(isSectionExpanded(state, 'feathering')).toBe(false);
  });

  it('toggles an individual section open and closed in both default modes', () => {
    const collapsedDefault = createInitialAccordionState({
      defaultExpanded: false,
      initialExpandedIds: ['nca-terminal-phase'],
    });
    const opened = derivationTraceAccordionReducer(collapsedDefault, {
      type: 'TOGGLE_SECTION',
      sectionId: 'feathering',
    });
    expect(isSectionExpanded(opened, 'feathering')).toBe(true);

    const closed = derivationTraceAccordionReducer(opened, {
      type: 'TOGGLE_SECTION',
      sectionId: 'nca-terminal-phase',
    });
    expect(isSectionExpanded(closed, 'nca-terminal-phase')).toBe(false);

    const expandedDefault = createInitialAccordionState({ defaultExpanded: true });
    expect(isSectionExpanded(expandedDefault, 'dosing-target-css')).toBe(true);
    const collapsedOne = derivationTraceAccordionReducer(expandedDefault, {
      type: 'TOGGLE_SECTION',
      sectionId: 'dosing-target-css',
    });
    expect(isSectionExpanded(collapsedOne, 'dosing-target-css')).toBe(false);
    expect(isSectionExpanded(collapsedOne, 'dosing-peak-trough')).toBe(true);
  });

  it('expands all and collapses all sections deterministically', () => {
    const initial = createInitialAccordionState();
    const expanded = derivationTraceAccordionReducer(initial, { type: 'EXPAND_ALL' });
    expect(isSectionExpanded(expanded, 'any-section')).toBe(true);

    const collapsed = derivationTraceAccordionReducer(expanded, { type: 'COLLAPSE_ALL' });
    expect(isSectionExpanded(collapsed, 'any-section')).toBe(false);
  });
});

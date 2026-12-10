import { describe, expect, it } from 'vitest';
import {
  createInitialAccordionState,
  derivationTraceAccordionReducer,
  isSectionExpanded,
} from './derivationTraceReducer';

describe('derivationTraceAccordionReducer', () => {
  it('starts with every section collapsed by default', () => {
    const state = createInitialAccordionState();
    expect(isSectionExpanded(state, 'nca-terminal-phase')).toBe(false);
    expect(isSectionExpanded(state, 'feathering')).toBe(false);
  });

  it('toggles an individual section open and closed in collapsed-by-default mode', () => {
    const initial = createInitialAccordionState();
    const opened = derivationTraceAccordionReducer(initial, {
      type: 'TOGGLE_SECTION',
      sectionId: 'feathering',
    });
    expect(isSectionExpanded(opened, 'feathering')).toBe(true);

    const closed = derivationTraceAccordionReducer(opened, {
      type: 'TOGGLE_SECTION',
      sectionId: 'feathering',
    });
    expect(isSectionExpanded(closed, 'feathering')).toBe(false);
  });

  it('toggles an individual section closed without collapsing sibling sections in expanded-by-default mode', () => {
    const expandedDefault = createInitialAccordionState({ defaultExpanded: true });
    const collapsedOne = derivationTraceAccordionReducer(expandedDefault, {
      type: 'TOGGLE_SECTION',
      sectionId: 'dosing-target-css',
    });
    expect(isSectionExpanded(collapsedOne, 'dosing-target-css')).toBe(false);
    expect(isSectionExpanded(collapsedOne, 'dosing-peak-trough')).toBe(true);
  });

  it('expands all sections via EXPAND_ALL', () => {
    const initial = createInitialAccordionState();
    const expanded = derivationTraceAccordionReducer(initial, { type: 'EXPAND_ALL' });
    expect(isSectionExpanded(expanded, 'any-section')).toBe(true);
  });

  it('collapses all sections via COLLAPSE_ALL', () => {
    const expanded = createInitialAccordionState({ defaultExpanded: true });
    const collapsed = derivationTraceAccordionReducer(expanded, { type: 'COLLAPSE_ALL' });
    expect(isSectionExpanded(collapsed, 'any-section')).toBe(false);
  });
});

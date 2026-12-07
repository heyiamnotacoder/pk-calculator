export interface DerivationTraceAccordionState {
  readonly defaultExpanded: boolean;
  readonly toggledIds: readonly string[];
}

export type DerivationTraceAccordionAction =
  | { readonly type: 'TOGGLE_SECTION'; readonly sectionId: string }
  | { readonly type: 'EXPAND_ALL' }
  | { readonly type: 'COLLAPSE_ALL' };

export function createInitialAccordionState(options?: {
  readonly defaultExpanded?: boolean;
  readonly initialExpandedIds?: readonly string[];
}): DerivationTraceAccordionState {
  const defaultExpanded = options?.defaultExpanded ?? false;
  const initialExpandedIds = options?.initialExpandedIds ?? [];
  return {
    defaultExpanded,
    toggledIds: defaultExpanded ? [] : Array.from(new Set(initialExpandedIds)),
  };
}

export function isSectionExpanded(
  state: DerivationTraceAccordionState,
  sectionId: string,
): boolean {
  const isToggled = state.toggledIds.includes(sectionId);
  return state.defaultExpanded ? !isToggled : isToggled;
}

export function derivationTraceAccordionReducer(
  state: DerivationTraceAccordionState,
  action: DerivationTraceAccordionAction,
): DerivationTraceAccordionState {
  switch (action.type) {
    case 'TOGGLE_SECTION': {
      const exists = state.toggledIds.includes(action.sectionId);
      return {
        ...state,
        toggledIds: exists
          ? state.toggledIds.filter((id) => id !== action.sectionId)
          : [...state.toggledIds, action.sectionId],
      };
    }
    case 'EXPAND_ALL':
      return {
        defaultExpanded: true,
        toggledIds: [],
      };
    case 'COLLAPSE_ALL':
      return {
        defaultExpanded: false,
        toggledIds: [],
      };
  }
}

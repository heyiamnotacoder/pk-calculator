import { Component, type ReactNode } from 'react';

export interface LoadErrorBoundaryProps {
  readonly fallback: ReactNode;
  /** When this changes, the boundary clears its error and renders its children again. */
  readonly resetKey?: string;
  readonly children: ReactNode;
}

interface LoadErrorBoundaryState {
  readonly hasError: boolean;
  readonly resetKey: string | undefined;
}

/**
 * Contains a failed lazy load (a code-split chunk that could not be fetched, e.g. offline or
 * stale after a deploy) so it replaces one region with `fallback` instead of the whole app.
 */
export class LoadErrorBoundary extends Component<LoadErrorBoundaryProps, LoadErrorBoundaryState> {
  override state: LoadErrorBoundaryState = { hasError: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<LoadErrorBoundaryState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    props: LoadErrorBoundaryProps,
    state: LoadErrorBoundaryState,
  ): Partial<LoadErrorBoundaryState> | null {
    return props.resetKey === state.resetKey ? null : { hasError: false, resetKey: props.resetKey };
  }

  override render(): ReactNode {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

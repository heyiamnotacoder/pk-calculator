import { lazy } from 'react';
import { preloadKatex } from './math/katexLoader';

/**
 * Workbench stages that are code-split out of the initial load (ADR-0010). Render them inside
 * `LoadErrorBoundary` (with {@link StageLoadErrorFallback}) and `<Suspense>` (with
 * {@link StageLoadingFallback}).
 *
 * Parameters & Proof and the Printable Report open with Derivation Traces on screen, so they wait
 * for KaTeX alongside their own chunk: no formula flashes empty, and none prints empty. Clinical
 * Dosing shows formulas only after a calculation, so it just starts the KaTeX fetch.
 */
export const ParametersProofStage = lazy(() =>
  Promise.all([
    import('./workbench/parametersProof/ParametersProofStage'),
    preloadKatex(),
  ]).then(([m]) => ({ default: m.ParametersProofStage })),
);

export const PrintableReport = lazy(() =>
  Promise.all([import('./workbench/PrintableReport'), preloadKatex()]).then(([m]) => ({
    default: m.PrintableReport,
  })),
);

export const ClinicalDosingStage = lazy(() => {
  void preloadKatex();
  return import('./workbench/clinicalDosing/ClinicalDosingStage').then((m) => ({
    default: m.ClinicalDosingStage,
  }));
});

export function StageLoadingFallback() {
  return (
    <section className="md-surface-card" aria-busy="true" aria-label="Loading stage">
      <p>Loading…</p>
    </section>
  );
}

export function StageLoadErrorFallback() {
  return (
    <section className="md-surface-card" role="alert" aria-label="Stage failed to load">
      <h2 className="pk-card-title">This stage could not load</h2>
      <p className="pk-card-description">
        Part of the app could not be downloaded. Check your connection, then reload the page.
      </p>
      <button
        type="button"
        className="md-btn md-btn-filled"
        onClick={() => window.location.reload()}
      >
        Reload page
      </button>
    </section>
  );
}

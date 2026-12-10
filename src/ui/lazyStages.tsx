import { lazy } from 'react';

/**
 * Workbench stages that are code-split out of the entry chunk. Each pulls in the Derivation Trace
 * (and so KaTeX) or a large dosing UI that most landing-page visitors never open.
 * Render them inside a <Suspense> boundary with {@link StageLoadingFallback}.
 */
export const ParametersProofStage = lazy(() =>
  import('./workbench/ParametersProofStage').then((m) => ({ default: m.ParametersProofStage })),
);

export const ClinicalDosingStage = lazy(() =>
  import('./workbench/ClinicalDosingStage').then((m) => ({ default: m.ClinicalDosingStage })),
);

export const PrintableReport = lazy(() =>
  import('./workbench/PrintableReport').then((m) => ({ default: m.PrintableReport })),
);

export function StageLoadingFallback() {
  return (
    <section className="md-surface-card" aria-busy="true" aria-label="Loading stage">
      <p>Loading…</p>
    </section>
  );
}

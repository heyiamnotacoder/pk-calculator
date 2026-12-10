import { hasPeeledFeathering, type FeatheringResult } from './feathering';

type Stage1Status = FeatheringResult['status'];

const PEELED_STATUS_LABELS: Readonly<Record<Stage1Status, string>> = {
  'valid-3comp': 'Double Peeled (γ → β → α)',
  'valid-2comp-absorption': 'Double Peeled (α & ka)',
  'valid-2comp': 'Biexponential Peeled',
  'valid-absorption': 'Absorption Peeled',
  'terminal-only': 'Terminal Line Only',
  unavailable: 'Unavailable',
};

const QR_STATUS_LABELS: Readonly<Record<Stage1Status, string>> = {
  'valid-3comp': 'Triexponential projection (γ, β, α)',
  'valid-2comp-absorption': 'Absorption projection (ka, α, β)',
  'valid-2comp': 'Biexponential projection (β, α)',
  'valid-absorption': 'Absorption projection (ka, ke)',
  'terminal-only': 'Monoexponential projection (λz)',
  unavailable: 'Unavailable',
};

export interface Stage1Summary {
  /** e.g. "Stage 1 Steady-State Feathering" or "Stage 1 Superposition QR". */
  readonly title: string;
  readonly statusLabel: string;
  /** Whether Stage 1 isolated exponential phases (peeled or projected). */
  readonly resolvedPhases: boolean;
  /** Whether a semi-log Feathering overlay exists to draw (not for superposition QR seeding). */
  readonly overlayAvailable: boolean;
}

/** Pure selector describing how Stage 1 seeded the fit, for the Model Identification summary bar. */
export function summarizeStage1(feathering: FeatheringResult): Stage1Summary {
  if (feathering.stage1Method === 'superposition-qr') {
    return {
      title: 'Stage 1 Superposition QR',
      statusLabel: QR_STATUS_LABELS[feathering.status],
      resolvedPhases: feathering.status !== 'unavailable',
      overlayAvailable: false,
    };
  }
  const scope =
    feathering.stage1Method === 'first-interval-feathering'
      ? 'First-Interval '
      : feathering.steadyStateIntervalHours
        ? 'Steady-State '
        : '';
  return {
    title: `Stage 1 ${scope}Feathering`,
    statusLabel: PEELED_STATUS_LABELS[feathering.status],
    resolvedPhases: hasPeeledFeathering(feathering),
    overlayAvailable: true,
  };
}

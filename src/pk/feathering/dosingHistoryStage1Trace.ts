import {
  formatLatexNumber,
  makeNumericIntermediate,
  type DerivationTrace,
} from '../core/derivationTraceTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import { type DerivedDisplayUnits } from '../core/types';
import { buildSuperpositionStep } from '../compartmental/superpositionTrace';
import { type SuperpositionQrFit, type SuperpositionQrSeeding } from './superpositionQrSeeding';

function describeFit(fit: SuperpositionQrFit, displayUnits: DerivedDisplayUnits): string {
  const rates = fit.rates
    .map((rate) => formatLatexNumber(displayUnits.rateConstant.fromBase(rate)))
    .join(',\\;');
  const amplitudes = fit.amplitudes
    .map((amplitude) => formatLatexNumber(displayUnits.concentration.fromBase(amplitude)))
    .join(',\\;');
  return `\\lambda = (${rates}),\\; \\hat{a} = (${amplitudes}),\\; \\text{WSSE} = ${formatLatexNumber(fit.weightedSse)}`;
}

/** Trace for the λz + superposition QR fallback used when the first interval cannot be peeled. */
export function buildSuperpositionQrTrace(args: {
  readonly seeding: SuperpositionQrSeeding;
  readonly firstIntervalCount: number;
  readonly doseCount: number;
  readonly firstDoseTimeDisplay: number;
  readonly displayUnits: DerivedDisplayUnits;
}): DerivationTrace {
  const { seeding, firstIntervalCount, displayUnits } = args;
  const lambdaZDisplay = displayUnits.rateConstant.fromBase(seeding.lambdaZ);
  const fits = [seeding.oneExponential, seeding.twoExponential, seeding.threeExponential];
  const fitLines = fits
    .map((fit, order) => (fit ? `n_{\\text{exp}} = ${order + 1}:\\; ${describeFit(fit, displayUnits)}` : null))
    .filter((line): line is string => line !== null);
  const sourceNote = {
    'terminal-phase': 'λz is the Terminal Phase regression slope.',
    'last-interval-regression': 'No valid Terminal Phase; λz is the log-linear decline of the last sampled interval.',
    default: 'No decline could be regressed; λz falls back to a fixed default anchor.',
  }[seeding.lambdaZSource];

  return {
    sections: [
      {
        id: 'feathering-dosing-history-qr',
        stage: 'feathering',
        title: 'Stage 1 — Dosing History Seeding (λz + Superposition QR)',
        subtitle: `First dosing interval has ${firstIntervalCount} quantifiable Observation${firstIntervalCount === 1 ? '' : 's'} (< 3), so semi-log Feathering does not apply.`,
        badges: ['Dosing History', 'Feathering overlay not applicable'],
        steps: [
          buildSuperpositionStep(args),
          {
            id: 'dosing-history-qr-projection',
            title: 'Deterministic Rate Grid + Closed-Form QR Amplitudes',
            symbolicLatex:
              '\\hat{a} = \\arg\\min_{a} \\left\\| W^{1/2}\\left(y - X(\\lambda)\\,a\\right) \\right\\|_2^2 = R^{-1} Q^{\\top} W^{1/2} y, \\quad X_{ik}(\\lambda) = \\sum_{t_j < t_i} \\frac{D_j}{D_1}\\, \\phi_k(t_i - t_j)',
            substitutedLatex: fitLines.length > 0 ? fitLines.join(' \\\\ ') : '\\text{No positive-amplitude grid point}',
            resultValue: lambdaZDisplay,
            resultFormatted: formatDisplayNumber(lambdaZDisplay),
            resultUnit: displayUnits.rateConstant.label,
            intermediates: [
              makeNumericIntermediate('Terminal Phase λz (grid anchor)', lambdaZDisplay, {
                symbolLatex: '\\lambda_z',
                unit: displayUnits.rateConstant.label,
              }),
              makeNumericIntermediate('Grid Points Evaluated', seeding.gridSize, {
                symbolLatex: 'N_{\\text{grid}}',
              }),
            ],
            notes: [
              sourceNote,
              'Rates are fixed on λz-anchored ratio grids, so each grid point is a linear least-squares problem solved exactly by Householder QR; the best positive-amplitude fit per model order (kept only if it halves the weighted SSE of the order below) seeds Stage 2 weighted Levenberg–Marquardt. No random seeds are used, so results are bit-identical across runs.',
            ],
          },
        ],
      },
    ],
  };
}

/** Prepend the superposition identity to a first-interval Feathering trace. */
export function withFirstIntervalFeatheringNote(
  trace: DerivationTrace,
  args: {
    readonly doseCount: number;
    readonly firstDoseTimeDisplay: number;
    readonly displayUnits: DerivedDisplayUnits;
  },
): DerivationTrace {
  const [first, ...rest] = trace.sections;
  if (!first) {
    return trace;
  }
  return {
    sections: [
      {
        ...first,
        subtitle: `${first.subtitle} Peeled on the first dosing interval (only Dose 1 contributes there), so the intercepts are exact single-dose values.`,
        badges: [...(first.badges ?? []), 'Dosing History · Interval 1'],
        steps: [buildSuperpositionStep(args), ...first.steps],
      },
      ...rest,
    ],
  };
}

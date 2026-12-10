import { makeNumericIntermediate, type DerivationStep } from '../core/derivationTraceTypes';
import { type DerivedDisplayUnits } from '../core/types';
import { getRegimenHistoryDoses, type LinearDosingRegimen } from '../kinetics/dosingRegimen';

/** The ADR-0006 superposition identity every Dosing History fit is evaluated under. */
export const SUPERPOSITION_SYMBOLIC_LATEX =
  'C(t) = \\sum_{j:\\, t_j < t} \\frac{D_j}{D_1}\\, C_{\\text{unit}}\\!\\left(t - t_j;\\, D_1\\right)';

/** What a Derivation Trace needs to state the superposition identity for one Dosing History. */
export interface SuperpositionTraceContext {
  readonly doseCount: number;
  readonly firstDoseTimeDisplay: number;
  readonly displayUnits: DerivedDisplayUnits;
}

export function buildSuperpositionStep(context: SuperpositionTraceContext): DerivationStep {
  const { doseCount, firstDoseTimeDisplay, displayUnits } = context;
  return {
    id: 'dosing-history-superposition',
    title: 'Dosing History Linear Superposition',
    symbolicLatex: SUPERPOSITION_SYMBOLIC_LATEX,
    substitutedLatex: `C(t) = \\sum_{j = 1}^{${doseCount}} \\mathbb{1}[t_j < t]\\, \\frac{D_j}{D_1}\\, C_{\\text{unit}}(t - t_j)`,
    intermediates: [
      makeNumericIntermediate('Dosing Events', doseCount, { symbolLatex: 'm' }),
      makeNumericIntermediate('First Dose Time', firstDoseTimeDisplay, {
        symbolLatex: 't_1',
        unit: displayUnits.time.label,
      }),
    ],
    notes: [
      'Each Dosing Event adds the exact single-dose unit response, scaled by its amount relative to Dose 1 and using its own T_inf when one is recorded.',
      'The sum is strict (t_j < t), so an Observation recorded at a dose timestamp is the pre-dose trough C(t_j⁻), before that dose takes effect.',
    ],
  };
}

/** The superposition step for a curve fitted over a Dosing History, or null for other regimens. */
export function buildRegimenSuperpositionStep(
  regimenDisplay: LinearDosingRegimen,
  displayUnits: DerivedDisplayUnits,
): DerivationStep | null {
  const doses = getRegimenHistoryDoses(regimenDisplay);
  if (doses.length === 0) return null;
  return buildSuperpositionStep({
    doseCount: doses.length,
    firstDoseTimeDisplay: doses[0]!.time,
    displayUnits,
  });
}

import { type ModelCandidateResult } from './compartmentalTypes';
import { type ModelCurveParameters } from './curveEvaluation';
import { deriveTwoCompExtravascularMacro } from '../kinetics/linearBasis';
import { type Disposition, type DispositionPhase } from '../kinetics/disposition';
import { isPositiveFinite } from '../core/types';

/**
 * The exponential phases of a linear fitted curve for its reference dose: the macro intercepts
 * (bolus-equivalent for an infusion) or, for Extravascular models, the central-compartment
 * Disposition the absorption feeds. Null for Michaelis–Menten curves, which have none.
 */
function referenceDosePhases(curve: ModelCurveParameters): DispositionPhase[] | null {
  switch (curve.kind) {
    case 'iv-bolus':
    case 'iv-infusion': {
      const phases = [{ coefficient: curve.A, rate: curve.alpha }];
      if (curve.B != null && curve.beta != null) {
        phases.push({ coefficient: curve.B, rate: curve.beta });
      }
      if (curve.C != null && curve.gamma != null) {
        phases.push({ coefficient: curve.C, rate: curve.gamma });
      }
      return phases;
    }
    case 'extravascular-1comp':
      return [{ coefficient: curve.doseOverVd, rate: curve.ke }];
    case 'extravascular-2comp': {
      const { alpha, beta, c1, c2 } = deriveTwoCompExtravascularMacro(curve);
      return [
        { coefficient: curve.doseOverVc * c1, rate: alpha },
        { coefficient: curve.doseOverVc * c2, rate: beta },
      ];
    }
    case 'mm-iv-bolus':
    case 'mm-iv-infusion':
    case 'mm-extravascular':
      return null;
  }
}

/**
 * The Disposition of a fitted linear Structural Model candidate, per unit dose reaching the central
 * compartment (ADR-0012). An Apparent Parameter fit has F folded into its coefficients.
 *
 * The fitted curve describes the profile's reference dose. Its effective dose (F * D, or D for
 * Apparent Parameters and IV routes) is recovered from the fitted clearance, CL = D_eff / sum(A_i / lambda_i),
 * so the candidate alone fixes the per-unit-dose scale. Null for Michaelis–Menten, unfitted or
 * degenerate candidates.
 */
export function buildCandidateDisposition(candidate: ModelCandidateResult): Disposition | null {
  const curve = candidate.curveBase;
  const clearance = candidate.parameters?.cl.base;
  if (!curve || !isPositiveFinite(clearance)) {
    return null;
  }
  const phases = referenceDosePhases(curve);
  if (
    !phases ||
    !phases.every((phase) => isPositiveFinite(phase.coefficient) && isPositiveFinite(phase.rate))
  ) {
    return null;
  }
  const effectiveDose =
    clearance * phases.reduce((auc, phase) => auc + phase.coefficient / phase.rate, 0);
  return phases.map((phase) => ({ coefficient: phase.coefficient / effectiveDose, rate: phase.rate }));
}

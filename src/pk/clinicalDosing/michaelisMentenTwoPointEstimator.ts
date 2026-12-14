import { isPositiveFinite } from './linearClinicalParams';
import { resolveSharedStandaloneMmFields } from './michaelisMentenClinicalParams';
import {
  type MmParameterResolutionResult,
  type MmSteadyStatePairRecord,
  type MmTwoPointInput,
} from './michaelisMentenDosingTypes';
import { ADMINISTRATION_ROUTE_LABELS } from '../core/types';
import { getDerivedDisplayUnits, isWeightBasedDoseUnit } from '../core/units';

const DISTINCT_REL_TOL = 1e-12;
const PROPORTIONALITY_REL_TOL = 1e-9;

/**
 * Estimate individualized Michaelis–Menten parameters (Vmax, Km) from two steady-state
 * (Dose₁, Css₁) and (Dose₂, Css₂) pairs using the Mullen / Eadie–Hofstee linear solution:
 *   Km   = (R_high - R_low) / (R_low / C_low - R_high / C_high)
 *   Vmax = R_low * (1 + Km / C_low)
 * where R_i = S * F * Dose_i / 24 (in mg/h active drug).
 */
export function estimateMichaelisMentenTwoPoint(
  input: MmTwoPointInput,
): MmParameterResolutionResult {
  const errors: string[] = [];
  const bodyWeightKg = input.bodyWeightKg ?? null;
  const molecularWeightGPerMol = input.molecularWeightGPerMol ?? null;

  if (isWeightBasedDoseUnit(input.units.dose) && !isPositiveFinite(bodyWeightKg)) {
    errors.push(`A positive Body Weight (kg) is required when dose units are ${input.units.dose}.`);
    return { valid: false, params: null, errors };
  }

  const displayUnits = getDerivedDisplayUnits(input.units, {
    bodyWeightKg,
    molecularWeightGPerMol,
  });

  const shared = resolveSharedStandaloneMmFields(
    {
      route: input.route,
      displayUnits,
      saltFactor: input.saltFactor,
      bioavailability: input.bioavailability,
      vdDisplay: input.vdDisplay,
      kaDisplay: input.kaDisplay,
      infusionDurationDisplay: input.infusionDurationDisplay,
    },
    errors,
  );

  const doseUnit = displayUnits.dose.label;
  const concUnit = displayUnits.concentration.label;

  if (!isPositiveFinite(input.dailyDose1Display)) {
    errors.push(`Enter a positive steady-state daily dose D₁ (${doseUnit}/day).`);
  }
  if (!isPositiveFinite(input.css1Display)) {
    errors.push(`Enter a positive steady-state concentration Css₁ (${concUnit}).`);
  }
  if (!isPositiveFinite(input.dailyDose2Display)) {
    errors.push(`Enter a positive steady-state daily dose D₂ (${doseUnit}/day).`);
  }
  if (!isPositiveFinite(input.css2Display)) {
    errors.push(`Enter a positive steady-state concentration Css₂ (${concUnit}).`);
  }

  if (errors.length > 0) {
    return { valid: false, params: null, errors };
  }

  const d1Display = input.dailyDose1Display!;
  const c1Display = input.css1Display!;
  const d2Display = input.dailyDose2Display!;
  const c2Display = input.css2Display!;

  const d1BaseMg = displayUnits.dose.toBase(d1Display);
  const d2BaseMg = displayUnits.dose.toBase(d2Display);
  const c1Base = displayUnits.concentration.toBase(c1Display);
  const c2Base = displayUnits.concentration.toBase(c2Display);

  const sf = shared.saltFactor * shared.bioavailability;
  const r1Base = (sf * d1BaseMg) / 24;
  const r2Base = (sf * d2BaseMg) / 24;

  const pair1: MmSteadyStatePairRecord = {
    dailyDoseDisplay: d1Display,
    dailyDoseBaseMg: d1BaseMg,
    effectiveRateBaseMgPerHour: r1Base,
    cssDisplay: c1Display,
    cssBase: c1Base,
  };
  const pair2: MmSteadyStatePairRecord = {
    dailyDoseDisplay: d2Display,
    dailyDoseBaseMg: d2BaseMg,
    effectiveRateBaseMgPerHour: r2Base,
    cssDisplay: c2Display,
    cssBase: c2Base,
  };

  if (Math.abs(r1Base - r2Base) <= DISTINCT_REL_TOL * Math.max(r1Base, r2Base)) {
    errors.push('Steady-state daily doses D₁ and D₂ must be distinct to estimate Vmax and Km.');
  }
  if (Math.abs(c1Base - c2Base) <= DISTINCT_REL_TOL * Math.max(c1Base, c2Base)) {
    errors.push(
      'Steady-state concentrations Css₁ and Css₂ must be distinct to estimate Vmax and Km.',
    );
  }
  if (errors.length > 0) {
    return { valid: false, params: null, errors };
  }

  // Order by dosing rate so rHigh > rLow strictly
  const [low, high] = r1Base < r2Base ? [pair1, pair2] : [pair2, pair1];

  if (high.cssBase <= low.cssBase) {
    errors.push(
      'Inconsistent (non-monotonic) steady-state pairs: a higher daily dose yielded a lower or equal steady-state concentration. Verify adherence, steady-state attainment, and assay timing.',
    );
    return { valid: false, params: null, errors };
  }

  const doseRatio = high.effectiveRateBaseMgPerHour / low.effectiveRateBaseMgPerHour;
  const concRatio = high.cssBase / low.cssBase;
  const clLow = low.effectiveRateBaseMgPerHour / low.cssBase;
  const clHigh = high.effectiveRateBaseMgPerHour / high.cssBase;
  const deltaCl = clLow - clHigh;

  if (Math.abs(concRatio / doseRatio - 1) <= PROPORTIONALITY_REL_TOL) {
    errors.push(
      'Steady-state pairs are strictly dose-proportional (constant clearance), yielding undefined/infinite Km and Vmax. Use Linear Dose Adjustment instead of Michaelis–Menten estimation.',
    );
    return { valid: false, params: null, errors };
  }

  if (deltaCl <= 0) {
    errors.push(
      'Impossible negative Km / Vmax: steady-state concentration increased less than proportionally with dose (apparent clearance rose at the higher dose). Verify adherence, steady-state attainment, saturable absorption, or enzyme induction.',
    );
    return { valid: false, params: null, errors };
  }

  const kmBase = (high.effectiveRateBaseMgPerHour - low.effectiveRateBaseMgPerHour) / deltaCl;
  const vmaxBase = low.effectiveRateBaseMgPerHour * (1 + kmBase / low.cssBase);

  if (!isPositiveFinite(kmBase) || !isPositiveFinite(vmaxBase)) {
    errors.push('Steady-state pairs did not yield finite positive Vmax and Km estimates.');
    return { valid: false, params: null, errors };
  }

  return {
    valid: true,
    params: {
      source: 'standalone',
      sourceLabel: `2-Point MM Estimator · ${ADMINISTRATION_ROUTE_LABELS[input.route]}`,
      sourceModelId: null,
      estimationMethod: 'two-point',
      route: input.route,
      units: input.units,
      bodyWeightKg,
      molecularWeightGPerMol,
      displayUnits,
      apparentParameters: false,
      vmaxBase,
      kmBase,
      vdBase: shared.vdBase,
      saltFactor: shared.saltFactor,
      bioavailability: shared.bioavailability,
      kaBase: shared.kaBase,
      infusionDurationBase: shared.infusionDurationBase,
      referencePairs: [pair1, pair2],
      notes: [],
    },
    errors: [],
  };
}

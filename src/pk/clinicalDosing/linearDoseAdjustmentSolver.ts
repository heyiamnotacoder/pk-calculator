import { isPositiveFinite, type ProfileUnits } from '../core/types';
import {
  CLINICAL_DOSING_DISCLAIMER,
  type DoseAdjustmentQuery,
  type DoseAdjustmentSolution,
  type LinearDosingQuantity,
  type LinearDosingWarning,
  type ResolvedLinearPkParameters,
} from './clinicalDosingTypes';
import { getTerminalApproximationPk } from './terminalApproximation';
import { EMPTY_DERIVATION_TRACE } from '../core/derivationTraceTypes';
import { buildDoseAdjustmentDerivationTrace } from './linearDosingDerivationTrace';
import {
  fromDisplayDoseRate,
  makeQuantity,
  toDoseRateQuantity,
} from './linearClinicalParams';
import { formatRegimenLabel, formatSignedDoseDelta } from './linearDosingHelpers';
import { getDerivedDisplayUnits, isWeightBasedDoseUnit } from '../core/units';

const DEFAULT_FALLBACK_UNITS: ProfileUnits = {
  time: 'h',
  concentration: 'mg/L',
  dose: 'mg',
};

/**
 * Mode 3: Linear Dose Adjustment from an observed steady-state level (D1, C_obs -> C_target).
 * Works both with full PK parameters (for implied t1/2, catch-up LD / washout hold, and preview simulation)
 * and standalone with direct proportionality alone.
 */
export function solveLinearDoseAdjustment(
  params: ResolvedLinearPkParameters | null,
  query: DoseAdjustmentQuery,
): DoseAdjustmentSolution {
  const units = params?.units ?? query.fallbackUnits ?? DEFAULT_FALLBACK_UNITS;
  const bodyWeightKg = params?.bodyWeightKg ?? query.fallbackBodyWeightKg ?? null;
  const molecularWeightGPerMol =
    params?.molecularWeightGPerMol ?? query.fallbackMolecularWeightGPerMol ?? null;

  const errors: string[] = [];
  const warnings: LinearDosingWarning[] = [...(params?.notes ?? [])];
  const assumptions: string[] = [
    'Linear steady-state proportionality (Css ∝ Maintenance Dosing Rate / CL): doubling the dosing rate doubles Css.',
    'Observed concentration C_obs must be a true steady-state measurement (≥ 4–5 half-lives on the current regimen with consistent adherence and sampling time).',
    'Clearance CL and bioavailability F remain unchanged between the observed and adjusted regimens.',
  ];

  const makeInvalid = (errs: readonly string[]): DoseAdjustmentSolution => ({
    status: 'invalid',
    errors: errs,
    warnings,
    assumptions,
    disclaimer: CLINICAL_DOSING_DISCLAIMER,
    regimenStyle: query.regimenStyle,
    currentDoseOrRate: null,
    newDoseOrRate: null,
    signedDelta: null,
    formattedSignedDelta: null,
    formattedNewRegimen: null,
    percentChange: null,
    currentInterval: null,
    targetInterval: null,
    observedCss: null,
    targetCss: null,
    impliedClearance: null,
    catchUpLoadingBoost: null,
    washoutHoldTime: null,
    timeToSteadyStateMin: null,
    timeToSteadyStateMax: null,
    derivationTrace: EMPTY_DERIVATION_TRACE,
  });

  if (isWeightBasedDoseUnit(units.dose) && !isPositiveFinite(bodyWeightKg)) {
    errors.push(`A positive Body Weight (kg) is required when dose units are ${units.dose}.`);
    return makeInvalid(errors);
  }

  const du =
    params?.displayUnits ??
    getDerivedDisplayUnits(units, { bodyWeightKg, molecularWeightGPerMol });

  const rateUnit = `${du.dose.label}/${du.time.label}`;

  if (query.regimenStyle === 'continuous-infusion' && params?.route === 'extravascular') {
    errors.push('Continuous IV infusion adjustment requires an IV Administration Route.');
  }

  if (!isPositiveFinite(query.currentDoseOrRateDisplay)) {
    errors.push(
      query.regimenStyle === 'continuous-infusion'
        ? `Enter a positive current infusion rate (${rateUnit}).`
        : `Enter a positive current maintenance dose (${du.dose.label}).`,
    );
  }
  if (!isPositiveFinite(query.observedCssDisplay)) {
    errors.push(
      `Enter a positive observed steady-state concentration C_obs (${du.concentration.label}).`,
    );
  }
  if (!isPositiveFinite(query.targetCssDisplay)) {
    errors.push(
      `Enter a positive target steady-state concentration C_target (${du.concentration.label}).`,
    );
  }

  let currentIntervalHours: number | null = null;
  let targetIntervalHours: number | null = null;
  if (query.regimenStyle === 'intermittent') {
    if (!isPositiveFinite(query.currentIntervalDisplay)) {
      errors.push(`Enter a positive current dosing interval τ₁ (${du.time.label}).`);
    } else {
      currentIntervalHours = du.time.toBase(query.currentIntervalDisplay);
    }

    if (query.targetIntervalDisplay !== undefined && query.targetIntervalDisplay !== null) {
      if (!isPositiveFinite(query.targetIntervalDisplay)) {
        errors.push(`Target dosing interval τ₂ must be positive (${du.time.label}).`);
      } else {
        targetIntervalHours = du.time.toBase(query.targetIntervalDisplay);
      }
    } else {
      targetIntervalHours = currentIntervalHours;
    }
  }

  if (errors.length > 0) {
    return makeInvalid(errors);
  }

  const cObsBase = du.concentration.toBase(query.observedCssDisplay!);
  const cTargetBase = du.concentration.toBase(query.targetCssDisplay!);
  const ratio = cTargetBase / cObsBase;
  const percentChange = (ratio - 1) * 100;
  const bioavailability =
    query.regimenStyle === 'continuous-infusion' ? 1 : (params?.bioavailability ?? 1);

  let currentQty: LinearDosingQuantity;
  let newQty: LinearDosingQuantity;
  let deltaQty: LinearDosingQuantity;
  let formattedSignedDelta: string;
  let formattedNewRegimen: string;
  let impliedClBase: number;
  let currentIntervalQty: LinearDosingQuantity | null = null;
  let targetIntervalQty: LinearDosingQuantity | null = null;

  if (query.regimenStyle === 'continuous-infusion') {
    const currentRateBase = fromDisplayDoseRate(query.currentDoseOrRateDisplay!, du);
    const newRateBase = currentRateBase * ratio;
    const deltaRateBase = newRateBase - currentRateBase;

    currentQty = toDoseRateQuantity(currentRateBase, du);
    newQty = toDoseRateQuantity(newRateBase, du);
    deltaQty = toDoseRateQuantity(deltaRateBase, du);
    formattedSignedDelta = formatSignedDoseDelta(deltaQty.display, rateUnit, null, du.time.label);
    formattedNewRegimen = formatRegimenLabel(newQty.display, rateUnit, null, du.time.label);
    impliedClBase = currentRateBase / cObsBase;
  } else {
    const currentDoseBase = du.dose.toBase(query.currentDoseOrRateDisplay!);
    const currentRateBase = currentDoseBase / currentIntervalHours!;
    const newRateBase = currentRateBase * ratio;
    const newDoseBase = newRateBase * targetIntervalHours!;
    const sameInterval = Math.abs(targetIntervalHours! - currentIntervalHours!) <= 1e-9;
    const deltaDoseBase = newDoseBase - currentDoseBase;

    currentIntervalQty = makeQuantity(
      currentIntervalHours!,
      du.time.fromBase(currentIntervalHours!),
      du.time.label,
    );
    targetIntervalQty = makeQuantity(
      targetIntervalHours!,
      du.time.fromBase(targetIntervalHours!),
      du.time.label,
    );

    currentQty = makeQuantity(currentDoseBase, du.dose.fromBase(currentDoseBase), du.dose.label);
    newQty = makeQuantity(newDoseBase, du.dose.fromBase(newDoseBase), du.dose.label);

    if (sameInterval) {
      deltaQty = makeQuantity(deltaDoseBase, du.dose.fromBase(deltaDoseBase), du.dose.label);
      formattedSignedDelta = formatSignedDoseDelta(
        deltaQty.display,
        du.dose.label,
        targetIntervalQty.display,
        du.time.label,
      );
    } else {
      const deltaRateBase = newRateBase - currentRateBase;
      deltaQty = toDoseRateQuantity(deltaRateBase, du);
      formattedSignedDelta = formatSignedDoseDelta(deltaQty.display, rateUnit, null, du.time.label);
    }
    formattedNewRegimen = formatRegimenLabel(
      newQty.display,
      du.dose.label,
      targetIntervalQty.display,
      du.time.label,
    );
    impliedClBase = (bioavailability * currentRateBase) / cObsBase;
  }

  let catchUpLoadingBoost: LinearDosingQuantity | null = null;
  let washoutHoldTime: LinearDosingQuantity | null = null;
  let timeToSteadyStateMin: LinearDosingQuantity | null = null;
  let timeToSteadyStateMax: LinearDosingQuantity | null = null;

  if (params) {
    const { vdBase } = getTerminalApproximationPk(params);
    const impliedKeBase = impliedClBase / vdBase;
    const impliedTHalfBase = Math.LN2 / impliedKeBase;
    timeToSteadyStateMin = makeQuantity(
      4 * impliedTHalfBase,
      du.time.fromBase(4 * impliedTHalfBase),
      du.time.label,
    );
    timeToSteadyStateMax = makeQuantity(
      5 * impliedTHalfBase,
      du.time.fromBase(5 * impliedTHalfBase),
      du.time.label,
    );

    if (cTargetBase > cObsBase) {
      const boostBase = (vdBase * (cTargetBase - cObsBase)) / bioavailability;
      catchUpLoadingBoost = makeQuantity(boostBase, du.dose.fromBase(boostBase), du.dose.label);
    } else if (cTargetBase < cObsBase) {
      const holdHours = Math.log(cObsBase / cTargetBase) / impliedKeBase;
      washoutHoldTime = makeQuantity(holdHours, du.time.fromBase(holdHours), du.time.label);
    }
  } else {
    warnings.push({
      code: 'MISSING_PK_FOR_PREVIEW',
      severity: 'info',
      message:
        'Enter Vd or t½ (or link a fitted profile) to estimate time to new steady state, catch-up loading boost / washout hold time, and simulate the Regimen Preview Plot.',
    });
  }

  const baseSolution: Omit<DoseAdjustmentSolution, 'derivationTrace'> = {
    status: 'ok',
    errors: [],
    warnings,
    assumptions,
    disclaimer: CLINICAL_DOSING_DISCLAIMER,
    regimenStyle: query.regimenStyle,
    currentDoseOrRate: currentQty,
    newDoseOrRate: newQty,
    signedDelta: deltaQty,
    formattedSignedDelta,
    formattedNewRegimen,
    percentChange,
    currentInterval: currentIntervalQty,
    targetInterval: targetIntervalQty,
    observedCss: makeQuantity(cObsBase, query.observedCssDisplay!, du.concentration.label),
    targetCss: makeQuantity(cTargetBase, query.targetCssDisplay!, du.concentration.label),
    impliedClearance: makeQuantity(
      impliedClBase,
      du.clearance.fromBase(impliedClBase),
      du.clearance.label,
    ),
    catchUpLoadingBoost,
    washoutHoldTime,
    timeToSteadyStateMin,
    timeToSteadyStateMax,
  };
  return {
    ...baseSolution,
    derivationTrace: buildDoseAdjustmentDerivationTrace(params, baseSolution),
  };
}

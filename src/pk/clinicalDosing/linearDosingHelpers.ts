import { type ResolvedLinearPkParameters } from './clinicalDosingTypes';
import { getTerminalApproximationPk } from './terminalApproximation';
import { isPositiveFinite, resolveValidInfusionDuration } from '../core/types';

export const STANDARD_CLINICAL_INTERVALS_HOURS = [
  1, 2, 3, 4, 6, 8, 12, 18, 24, 36, 48, 72, 96, 120, 168,
] as const;

export function formatCompactCleanNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  if (Math.abs(value) <= 1e-12) {
    return '0';
  }
  return String(Number(value.toPrecision(5)));
}

function formatIntervalSuffix(intervalDisplay: number | null, timeUnit: string): string {
  return intervalDisplay !== null ? ` q${formatCompactCleanNumber(intervalDisplay)}${timeUnit}` : '';
}

/**
 * Format an exact signed dose or rate delta for bedside readability, e.g.,
 * "+150 mg q12h", "-200 mg q12h", "0 mg q12h", or "+25 mg/h".
 */
export function formatSignedDoseDelta(
  deltaDisplay: number,
  unit: string,
  intervalDisplay: number | null,
  timeUnit: string,
): string {
  const sign = deltaDisplay > 1e-12 ? '+' : deltaDisplay < -1e-12 ? '-' : '';
  const magnitude = formatCompactCleanNumber(Math.abs(deltaDisplay));
  return `${sign}${magnitude} ${unit}${formatIntervalSuffix(intervalDisplay, timeUnit)}`;
}

export function formatRegimenLabel(
  doseOrRateDisplay: number,
  unit: string,
  intervalDisplay: number | null,
  timeUnit: string,
): string {
  return `${formatCompactCleanNumber(doseOrRateDisplay)} ${unit}${formatIntervalSuffix(intervalDisplay, timeUnit)}`;
}

/**
 * Select the largest practical clinical dosing interval (in hours) that does not exceed tauMaxHours
 * and remains strictly greater than minExclusiveHours (e.g., intermittent infusion duration T_inf).
 */
export function suggestPracticalDosingIntervalHours(
  tauMaxHours: number,
  minExclusiveHours = 0,
): number | null {
  if (!isPositiveFinite(tauMaxHours)) {
    return null;
  }
  let best: number | null = null;
  for (const candidate of STANDARD_CLINICAL_INTERVALS_HOURS) {
    if (candidate <= tauMaxHours + 1e-9 && candidate > minExclusiveHours + 1e-9) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Unit-dose steady-state peak and trough concentration response (baseConc per mg)
 * for 1-compartment IV bolus, rapid-absorption extravascular, or intermittent IV infusion.
 */
export function computeBolusOrInfusionUnitExtrema(
  params: ResolvedLinearPkParameters,
  intervalHours: number,
  infusionDurationHours: number | null,
): { readonly peakPerMg: number; readonly troughPerMg: number } {
  const { clBase, vdBase, keBase } = getTerminalApproximationPk(params);
  const { bioavailability, route } = params;
  const oneMinusExpKeTau = -Math.expm1(-keBase * intervalHours);

  if (
    route === 'iv-infusion' &&
    infusionDurationHours !== null &&
    infusionDurationHours > 0 &&
    infusionDurationHours < intervalHours
  ) {
    const oneMinusExpKeTinf = -Math.expm1(-keBase * infusionDurationHours);
    const peakPerMg =
      (bioavailability / (clBase * infusionDurationHours)) *
      (oneMinusExpKeTinf / oneMinusExpKeTau);
    const troughPerMg = peakPerMg * Math.exp(-keBase * (intervalHours - infusionDurationHours));
    return { peakPerMg, troughPerMg };
  }

  const peakPerMg = bioavailability / (vdBase * oneMinusExpKeTau);
  const troughPerMg = peakPerMg * Math.exp(-keBase * intervalHours);
  return { peakPerMg, troughPerMg };
}

/**
 * Analytical steady-state peak, trough, and average concentration (in base units)
 * for an intermittent linear 1-compartment regimen (IV bolus, intermittent IV infusion,
 * or 1-compartment extravascular with optional first-order absorption ka).
 */
export function computeIntermittentSteadyStateExtrema(
  params: ResolvedLinearPkParameters,
  maintenanceDoseMg: number,
  intervalHours: number,
  infusionDurationHours: number | null,
): { readonly peakBase: number; readonly troughBase: number; readonly avgBase: number } {
  const { clBase, vdBase, keBase } = getTerminalApproximationPk(params);
  const { bioavailability, kaBase, route } = params;
  const avgBase = (bioavailability * maintenanceDoseMg) / (clBase * intervalHours);

  if (route === 'extravascular' && kaBase !== null && kaBase > 0) {
    const scale = (bioavailability * maintenanceDoseMg) / vdBase;
    const delta = kaBase - keBase;
    const oneMinusExpKeTau = -Math.expm1(-keBase * intervalHours);
    const oneMinusExpKaTau = -Math.expm1(-kaBase * intervalHours);

    if (Math.abs(delta) > 1e-6) {
      const evalCss = (t: number): number =>
        scale *
        (kaBase / delta) *
        (Math.exp(-keBase * t) / oneMinusExpKeTau - Math.exp(-kaBase * t) / oneMinusExpKaTau);
      const rawTmax = Math.log((kaBase * oneMinusExpKeTau) / (keBase * oneMinusExpKaTau)) / delta;
      const tMax = Math.max(0, Math.min(intervalHours, rawTmax));
      return {
        peakBase: Math.max(0, evalCss(tMax)),
        troughBase: Math.max(0, evalCss(intervalHours)),
        avgBase,
      };
    }

    const evalConfluent = (t: number): number => {
      const expKt = Math.exp(-keBase * t);
      const expKTau = Math.exp(-keBase * intervalHours);
      return (
        scale *
        ((keBase * expKt) / oneMinusExpKeTau) *
        (t + (intervalHours * expKTau) / oneMinusExpKeTau)
      );
    };
    let peakBase = evalConfluent(0);
    const steps = 120;
    for (let i = 1; i <= steps; i += 1) {
      const val = evalConfluent((i / steps) * intervalHours);
      if (val > peakBase) {
        peakBase = val;
      }
    }
    return {
      peakBase: Math.max(0, peakBase),
      troughBase: Math.max(0, evalConfluent(intervalHours)),
      avgBase,
    };
  }

  const { peakPerMg, troughPerMg } = computeBolusOrInfusionUnitExtrema(
    params,
    intervalHours,
    infusionDurationHours,
  );
  return {
    peakBase: maintenanceDoseMg * peakPerMg,
    troughBase: maintenanceDoseMg * troughPerMg,
    avgBase,
  };
}

export function resolveEffectiveInfusionDurationHours(
  params: ResolvedLinearPkParameters,
  overrideDisplay: number | null | undefined,
): { readonly hours: number | null; readonly error: string | null } {
  if (params.route !== 'iv-infusion') {
    return { hours: null, error: null };
  }
  if (overrideDisplay !== undefined && overrideDisplay !== null) {
    const valid = resolveValidInfusionDuration(overrideDisplay);
    if (valid === null) {
      return {
        hours: null,
        error: `Infusion duration T_inf must be positive (${params.displayUnits.time.label}).`,
      };
    }
    return { hours: params.displayUnits.time.toBase(valid), error: null };
  }
  return { hours: params.infusionDurationBase, error: null };
}

export function buildBaseLinearAssumptions(params: ResolvedLinearPkParameters): string[] {
  const assumptions = [
    'Linear, dose-proportional first-order elimination (CL and Vd remain constant across the targeted concentration range).',
    'Time-invariant pharmacokinetic parameters (stable renal/hepatic clearance and distribution volume without acute physiologic shifts).',
    'Steady-state predictions assume full adherence to the prescribed interval and uniform formulation/salt factor.',
  ];
  if (params.route === 'extravascular' && params.kaBase === null) {
    assumptions.push(
      'Extravascular peak/trough fluctuation uses the rapid-absorption 1-compartment bound because absorption rate constant ka was not specified.',
    );
  }
  if (params.apparentParameters) {
    assumptions.push(
      'Calculations use Apparent Parameters (CL/F, Vd/F); resulting extravascular doses apply only to the same route and bioavailability F.',
    );
  }
  return assumptions;
}

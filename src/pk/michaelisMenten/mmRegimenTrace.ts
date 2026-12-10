import { type MmCurve } from '../compartmental/curveEvaluation';
import {
  formatLatexNumber,
  formatLatexQuantity,
  makeNumericIntermediate,
  type DerivationStep,
} from '../core/derivationTraceTypes';
import { formatDisplayNumber } from '../core/numericFormat';
import { type DerivedDisplayUnits } from '../core/types';
import {
  MM_PERIODIC_TOLERANCE,
  mmSteadyStateSaturationRatio,
  type MmPeriodicSolution,
} from '../kinetics/mmPeriodicShooting';

/**
 * The ADR-0006 multi-dose Michaelis–Menten Derivation Trace step: piecewise RK4 across Dosing
 * Events, or periodic Newton shooting on a Steady-State Interval. Null for a single dose.
 */
export function buildMmRegimenStep(args: {
  readonly curveDisplay: MmCurve;
  readonly periodicState: MmPeriodicSolution | null;
  readonly displayUnits: DerivedDisplayUnits;
}): DerivationStep | null {
  const { curveDisplay, periodicState, displayUnits } = args;
  switch (curveDisplay.regimen.kind) {
    case 'single':
      return null;
    case 'history':
      return buildPiecewiseStep(curveDisplay, curveDisplay.regimen.doses, displayUnits);
    case 'steady-state':
      return buildShootingStep(curveDisplay, curveDisplay.regimen.tau, periodicState, displayUnits);
  }
}

function doseJumpLatex(curve: MmCurve): string {
  switch (curve.kind) {
    case 'mm-iv-bolus':
      return 'C(t_j^+) = C(t_j^-) + \\frac{D_j}{V_d}';
    case 'mm-iv-infusion':
      return 'k_0(t) = \\sum_{j:\\, t_j \\le t < t_j + T_{\\text{inf},j}} \\frac{D_j}{T_{\\text{inf},j}\\, V_d}';
    case 'mm-extravascular':
      return curve.tLag !== undefined
        ? 'A_g\\big((t_j + t_{\\text{lag}})^+\\big) = A_g\\big((t_j + t_{\\text{lag}})^-\\big) + \\frac{F D_j}{V_d}'
        : 'A_g(t_j^+) = A_g(t_j^-) + \\frac{F D_j}{V_d}';
  }
}

function buildPiecewiseStep(
  curve: MmCurve,
  doses: readonly { readonly time: number; readonly scale: number }[],
  displayUnits: DerivedDisplayUnits,
): DerivationStep {
  const tUnit = displayUnits.time.label;
  return {
    id: 'comp-mm-piecewise-rk4',
    title: 'Dosing History Piecewise RK4 Integration (Non-Linear, No Superposition)',
    symbolicLatex: `C(t_1^-) = 0,\\; A_g(t_1^-) = 0, \\quad ${doseJumpLatex(curve)}`,
    substitutedLatex: `\\text{RK4 over } [t_j, t_{j+1}], \\; j = 1, \\dots, ${doses.length}, \\quad t_1 = ${formatLatexQuantity(doses[0]?.time ?? 0, tUnit)}`,
    intermediates: [
      makeNumericIntermediate('Dosing Events', doses.length, { symbolLatex: 'm' }),
      makeNumericIntermediate('First Dose Time', doses[0]?.time ?? 0, {
        symbolLatex: 't_1',
        unit: tUnit,
      }),
    ],
    notes: [
      'Linear superposition does not hold for capacity-limited elimination (ADR-0006), so the ODE is integrated piecewise from zero through every Dosing Event, carrying the state across each dose.',
      'Each dose is applied strictly after the pre-dose trough is evaluated: an Observation at a dose timestamp is C(t_j⁻).',
      'Forward sensitivity equations are integrated alongside the state, giving the exact Levenberg–Marquardt Jacobian.',
    ],
  };
}

function buildShootingStep(
  curve: MmCurve,
  tau: number,
  periodicState: MmPeriodicSolution | null,
  displayUnits: DerivedDisplayUnits,
): DerivationStep {
  const tUnit = displayUnits.time.label;
  const cUnit = displayUnits.concentration.label;
  const scale = curve.kind === 'mm-iv-bolus' ? curve.c0 : curve.doseOverVd;
  const ratio = mmSteadyStateSaturationRatio(scale, curve.vm, tau);
  const isEv = curve.kind === 'mm-extravascular';
  const periodic = periodicState?.status === 'periodic' ? periodicState : null;
  const troughDisplay = periodic
    ? displayUnits.concentration.fromBase(periodic.troughConcentration)
    : null;
  // With t_lag the orbit is shifted: the gut is refilled, and so periodic, at t_lag rather than 0.
  const doseInstant = isEv && curve.tLag !== undefined ? 't_{\\text{lag}}^-' : '0^-';
  const gutCondition = isEv
    ? `, \\quad A_g(${doseInstant}) = \\frac{F D}{V_d}\\,\\frac{e^{-k_a \\tau}}{1 - e^{-k_a \\tau}}`
    : '';
  return {
    id: 'comp-mm-periodic-shooting',
    title: 'Steady-State Interval Periodic Newton Shooting (V_max > F·D / τ)',
    symbolicLatex: `C(0^-) = \\Phi_\\tau\\big(C(0^-)\\big)${gutCondition}, \\quad c_{n+1} = c_n + \\frac{\\Phi_\\tau(c_n) - c_n}{1 - \\partial \\Phi_\\tau / \\partial c}, \\quad \\frac{F D}{\\tau\\, V_{\\max}} < 1`,
    substitutedLatex: `\\frac{${formatLatexNumber(scale)}}{${formatLatexNumber(tau)} \\times ${formatLatexNumber(curve.vm)}} = ${formatLatexNumber(ratio)} < 1${
      troughDisplay !== null ? `, \\quad C_{ss}(0^-) = ${formatLatexQuantity(troughDisplay, cUnit)}` : ''
    }`,
    resultValue: troughDisplay,
    resultFormatted: troughDisplay !== null ? formatDisplayNumber(troughDisplay) : null,
    resultUnit: cUnit,
    intermediates: [
      makeNumericIntermediate('Dosing Interval', tau, { symbolLatex: '\\tau', unit: tUnit }),
      makeNumericIntermediate('Saturation Ratio F·D / (τ·Vmax)', ratio, {
        symbolLatex: '\\frac{F D}{\\tau V_{\\max}}',
      }),
      ...(periodic
        ? [
            makeNumericIntermediate('Newton Iterations', periodic.iterations, { symbolLatex: 'n' }),
            makeNumericIntermediate('Relative Periodic Residual', periodic.relativeResidual, {
              symbolLatex: '\\frac{|C(\\tau) - C(0)|}{C(0)}',
            }),
          ]
        : []),
    ],
    notes: [
      'A periodic steady state exists only while the elimination capacity exceeds the mean input rate (V_max > F·D/τ); candidates at the saturation boundary are flagged unidentifiable instead of diverging.',
      `The trough C(0⁻) = C(τ⁻) is solved by damped Newton on the one-interval map Φ_τ, with ∂Φ_τ/∂c from the variational equation, to a relative periodic residual below ${MM_PERIODIC_TOLERANCE}.`,
      ...(isEv
        ? ['The pre-dose gut amount is periodic in closed form, so only the plasma trough is shot.']
        : []),
      'An Observation at t = 0 is the pre-dose trough C_ss(0⁻); parameter sensitivities include the implicit dependence of the trough on (V_d, V_max, K_m[, k_a]).',
    ],
  };
}

import { areTimesEqual } from '../profile/dosingHistory';
import { type QuantifiablePoint, type TerminalPhaseResult } from '../nca/terminalPhase';
import { type AdministrationRoute, type DerivedDisplayUnits } from '../core/types';
import { computeExtravascularDoubleFeathering } from './doubleFeathering';
import { type FeatheringResult } from './feathering';
import { computeIvBolusDoubleFeathering, computeIvInfusionDoubleFeathering } from './ivDoubleFeathering';

/**
 * Route-specific semi-log Feathering of one sampled interval: a single dose (tau null) or the
 * Steady-State Interval [0, tau] with back-scaling.
 */
export function featherLinearRoute(args: {
  readonly route: AdministrationRoute;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly terminalPhase: TerminalPhaseResult;
  readonly tInfBase: number;
  readonly tMaxBase: number;
  readonly tau: number | null;
  readonly displayUnits: DerivedDisplayUnits;
}): FeatheringResult {
  const { route, activePoints, terminalPhase, tau, displayUnits } = args;
  switch (route) {
    case 'iv-bolus':
      // A steady-state t = 0 sample is the pre-dose trough, not a point on the post-bolus decline.
      return computeIvBolusDoubleFeathering(
        tau !== null ? activePoints.filter((pt) => !areTimesEqual(pt.timeHours, 0)) : activePoints,
        terminalPhase,
        displayUnits,
        tau,
      );
    case 'iv-infusion':
      return computeIvInfusionDoubleFeathering(activePoints, terminalPhase, args.tInfBase, displayUnits, tau);
    case 'extravascular':
      return computeExtravascularDoubleFeathering(activePoints, terminalPhase, args.tMaxBase, displayUnits, tau);
  }
}

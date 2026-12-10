import { type LinearDosingRegimen } from '../kinetics/dosingRegimen';
import { areTimesEqual } from '../profile/dosingHistory';
import { type QuantifiablePoint, type TerminalPhaseResult } from '../nca/terminalPhase';
import {
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type WeightingScheme,
} from '../core/types';
import { computeExtravascularDoubleFeathering } from './doubleFeathering';
import { computeDosingHistoryStage1 } from './dosingHistoryStage1';
import { type FeatheringResult } from './feathering';
import { computeIvBolusDoubleFeathering, computeIvInfusionDoubleFeathering } from './ivDoubleFeathering';

/**
 * Stage 1 initialization (ADR-0002, ADR-0006) for a linear route under a dosing regimen:
 * single-dose Feathering, steady-state Feathering on [0, tau] with back-scaling, or Dosing History
 * first-interval Feathering / λz + superposition QR seeding.
 */
export function computeLinearStage1(args: {
  readonly route: AdministrationRoute;
  readonly regimen: LinearDosingRegimen;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly terminalPhase: TerminalPhaseResult;
  /** Effective IV Infusion duration (required for the infusion route). */
  readonly tInfBase?: number | null;
  /** Observed peak time (extravascular single-dose / steady-state peeling). */
  readonly tMaxBase?: number;
  readonly flipFlop?: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly displayUnits: DerivedDisplayUnits;
}): FeatheringResult {
  const { route, regimen, activePoints, terminalPhase, displayUnits } = args;
  if (regimen.kind === 'history') {
    return computeDosingHistoryStage1({ ...args, regimen });
  }
  const tau = regimen.kind === 'steady-state' ? regimen.tau : null;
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
      return computeIvInfusionDoubleFeathering(
        activePoints,
        terminalPhase,
        args.tInfBase ?? 0,
        displayUnits,
        tau,
      );
    case 'extravascular':
      return computeExtravascularDoubleFeathering(
        activePoints,
        terminalPhase,
        args.tMaxBase ?? 0,
        displayUnits,
        tau,
      );
  }
}

import { computeObservationWeight } from '../fitting/modelDiagnostics';
import {
  findRegimenDoseIndexBefore,
  type LinearDosingRegimen,
  type RegimenDose,
} from '../kinetics/dosingRegimen';
import { selectTerminalPhase, type QuantifiablePoint, type TerminalPhaseResult } from '../nca/terminalPhase';
import { summarizeTrajectoryPeak } from '../profile/trajectoryPeak';
import {
  type AdministrationRoute,
  type DerivedDisplayUnits,
  type WeightingScheme,
} from '../core/types';
import { type SuperpositionTraceContext } from '../compartmental/superpositionTrace';
import { buildSuperpositionQrTrace, withFirstIntervalFeatheringNote } from './dosingHistoryStage1Trace';
import {
  type ExponentialLineBase,
  type FeatheringLineDisplay,
  type FeatheringResult,
} from './feathering';
import { featherLinearRoute } from './routeFeathering';
import {
  projectExtravascularSuperposition,
  projectIvSuperposition,
  resolveSeedingLambdaZ,
  toSeedLine,
  type SuperpositionQrSeeding,
} from './superpositionQrSeeding';

/** ADR-0006: first-interval Feathering needs at least this many quantifiable interval-1 Observations. */
export const MIN_FIRST_INTERVAL_FEATHERING_POINTS = 3;
const MIN_THREE_EXPONENTIAL_POINTS = 7;
const MIN_EV_TWO_COMP_POINTS = 6;

type HistoryRegimen = Extract<LinearDosingRegimen, { readonly kind: 'history' }>;

/** Quantifiable Observations of the first dosing interval (only Dose 1 contributes there). */
export function selectFirstIntervalPoints(
  activePoints: readonly QuantifiablePoint[],
  doses: readonly RegimenDose[],
): readonly QuantifiablePoint[] {
  return activePoints.filter((pt) => findRegimenDoseIndexBefore(doses, pt.timeHours) === 0);
}

/** Why first-interval Feathering did not seed Stage 1 (too few points, or peeling failed). */
function describeQrFallback(firstIntervalCount: number): string {
  const plural = firstIntervalCount === 1 ? '' : 's';
  return firstIntervalCount >= MIN_FIRST_INTERVAL_FEATHERING_POINTS
    ? `First-interval Feathering could not peel the ${firstIntervalCount} first-interval Observations, so semi-log Feathering does not apply.`
    : `First dosing interval has ${firstIntervalCount} quantifiable Observation${plural} (fewer than ${MIN_FIRST_INTERVAL_FEATHERING_POINTS}), so semi-log Feathering does not apply.`;
}

/**
 * Stage 1 initialization for a linear Dosing History (ADR-0006). With >= 3 quantifiable first-interval
 * Observations it peels that interval exactly like a single dose (times relative to Dose 1) and keeps
 * the semi-log Feathering overlay; otherwise it seeds from Terminal Phase λz plus closed-form
 * superposition QR projection over deterministic rate grids and reports no overlay.
 *
 * Base lines and intercepts are single-dose values relative to Dose 1 (what the fitters seed from);
 * display lines and peeled points are placed on the profile's absolute time axis for plotting.
 */
export function computeDosingHistoryStage1(args: {
  readonly route: AdministrationRoute;
  readonly activePoints: readonly QuantifiablePoint[];
  readonly terminalPhase: TerminalPhaseResult;
  readonly regimen: HistoryRegimen;
  readonly tInfBase?: number | null;
  readonly flipFlop?: boolean;
  readonly weightingScheme: WeightingScheme;
  readonly displayUnits: DerivedDisplayUnits;
}): FeatheringResult {
  const { route, activePoints, regimen, displayUnits } = args;
  const firstDose = regimen.doses[0]!;
  const tInfBase = firstDose.infusionDuration ?? args.tInfBase ?? 0;
  const traceContext: SuperpositionTraceContext = {
    doseCount: regimen.doses.length,
    firstDoseTimeDisplay: displayUnits.time.fromBase(firstDose.time),
    displayUnits,
  };

  const firstInterval = selectFirstIntervalPoints(activePoints, regimen.doses);
  if (firstInterval.length >= MIN_FIRST_INTERVAL_FEATHERING_POINTS) {
    const relative = firstInterval.map((pt) => ({ ...pt, timeHours: pt.timeHours - firstDose.time }));
    const peeled = featherFirstInterval(route, relative, tInfBase, displayUnits);
    if (peeled.status !== 'unavailable') {
      return {
        ...offsetFeatheringDisplay(peeled, firstDose.time, displayUnits),
        stage1Method: 'first-interval-feathering',
        derivationTrace: withFirstIntervalFeatheringNote(peeled.derivationTrace, traceContext),
      };
    }
  }

  const sqrtWeights = activePoints.map((pt) =>
    Math.sqrt(computeObservationWeight(pt.concentrationBase, args.weightingScheme)),
  );
  const anchor = resolveSeedingLambdaZ(activePoints, args.terminalPhase, regimen.doses);
  const projection =
    route === 'extravascular'
      ? projectExtravascularSuperposition({
          activePoints,
          sqrtWeights,
          lambdaZ: anchor.lambdaZ,
          regimen,
          flipFlop: args.flipFlop ?? false,
          allowTwoCompartment: activePoints.length >= MIN_EV_TWO_COMP_POINTS,
        })
      : projectIvSuperposition({
          route,
          activePoints,
          sqrtWeights,
          lambdaZ: anchor.lambdaZ,
          regimen,
          tInfBase,
          allowThreeExponential: activePoints.length >= MIN_THREE_EXPONENTIAL_POINTS,
        });
  const seeding: SuperpositionQrSeeding = { ...anchor, ...projection };
  const fallbackReason = describeQrFallback(firstInterval.length);
  return {
    ...buildQrFeatheringLines(route, seeding, tInfBase),
    reason: `${fallbackReason} Stage 1 seeded by Terminal Phase λz + superposition QR projection.`,
    terminalObservationIds: args.terminalPhase.selectedIds,
    terminalLineDisplay: null,
    intermediateLineDisplay: null,
    distributionLineDisplay: null,
    absorptionLineDisplay: null,
    peeledPoints: [],
    stage1Method: 'superposition-qr',
    derivationTrace: buildSuperpositionQrTrace({ seeding, fallbackReason, context: traceContext }),
  };
}

function featherFirstInterval(
  route: AdministrationRoute,
  relativePoints: readonly QuantifiablePoint[],
  tInfBase: number,
  displayUnits: DerivedDisplayUnits,
): FeatheringResult {
  const tMaxBase = summarizeTrajectoryPeak(relativePoints).tMaxBase;
  const terminalPhase = selectTerminalPhase(relativePoints, tMaxBase, displayUnits).terminalPhase;
  return featherLinearRoute({
    route,
    activePoints: relativePoints,
    terminalPhase,
    tInfBase,
    tMaxBase,
    tau: null,
    displayUnits,
  });
}

type QrFeatheringLines = Pick<
  FeatheringResult,
  | 'status'
  | 'terminalLineBase'
  | 'intermediateLineBase'
  | 'distributionLineBase'
  | 'absorptionLineBase'
  | 'oneCompInitialBase'
>;

/** Map QR fits onto the Feathering line fields each route's fitter seeds from. */
function buildQrFeatheringLines(
  route: AdministrationRoute,
  seeding: SuperpositionQrSeeding,
  tInfBase: number,
): QrFeatheringLines {
  const empty: QrFeatheringLines = {
    status: 'unavailable',
    terminalLineBase: null,
    intermediateLineBase: null,
    distributionLineBase: null,
    absorptionLineBase: null,
    oneCompInitialBase: null,
  };
  const one = seeding.oneExponential;
  if (route === 'extravascular') {
    return buildExtravascularQrLines(seeding, empty);
  }
  const line = (amplitude: number, rate: number) => toSeedLine(route, amplitude, rate, tInfBase);
  const oneCompInitialBase = one ? { A: one.amplitudes[0]!, alpha: one.rates[0]! } : null;
  const three = seeding.threeExponential;
  if (three) {
    return {
      ...empty,
      status: 'valid-3comp',
      oneCompInitialBase,
      distributionLineBase: line(three.amplitudes[0]!, three.rates[0]!),
      intermediateLineBase: line(three.amplitudes[1]!, three.rates[1]!),
      terminalLineBase: line(three.amplitudes[2]!, three.rates[2]!),
    };
  }
  const two = seeding.twoExponential;
  if (two) {
    return {
      ...empty,
      status: 'valid-2comp',
      oneCompInitialBase,
      distributionLineBase: line(two.amplitudes[0]!, two.rates[0]!),
      terminalLineBase: line(two.amplitudes[1]!, two.rates[1]!),
    };
  }
  return one
    ? {
        ...empty,
        status: 'terminal-only',
        oneCompInitialBase,
        terminalLineBase: line(one.amplitudes[0]!, one.rates[0]!),
      }
    : empty;
}

/**
 * Extravascular lines: a Bateman term a * ka/(ka - r) * (e^{-r t} - e^{-ka t}) has exponential
 * intercept a * ka / (ka - r) on its r phase. The absorption line carries the faster rate and the
 * terminal line the slower one, matching single-dose Feathering (including flip-flop).
 */
function buildExtravascularQrLines(
  seeding: SuperpositionQrSeeding,
  empty: QrFeatheringLines,
): QrFeatheringLines {
  const one = seeding.oneExponential;
  if (!one) {
    return empty;
  }
  const [ka, ke] = one.rates as [number, number];
  const intercept = (one.amplitudes[0]! * ka) / Math.abs(ka - ke);
  const oneCompLines = {
    absorptionLineBase: { rate: Math.max(ka, ke), intercept },
    terminalLineBase: { rate: Math.min(ka, ke), intercept },
    oneCompInitialBase: { A: intercept, alpha: Math.min(ka, ke) },
  };
  const two = seeding.twoExponential;
  if (two) {
    const [kaTwo, alpha, beta] = two.rates as [number, number, number];
    const distribution: ExponentialLineBase = {
      rate: alpha,
      intercept: (two.amplitudes[0]! * kaTwo) / (kaTwo - alpha),
    };
    const terminal: ExponentialLineBase = {
      rate: beta,
      intercept: (two.amplitudes[1]! * kaTwo) / (kaTwo - beta),
    };
    return {
      ...empty,
      ...oneCompLines,
      status: 'valid-2comp-absorption',
      absorptionLineBase: { rate: kaTwo, intercept: distribution.intercept + terminal.intercept },
      distributionLineBase: distribution,
      terminalLineBase: terminal,
    };
  }
  return { ...empty, ...oneCompLines, status: 'valid-absorption' };
}

/** Place Dose-1-relative display lines and peeled points on the absolute time axis. */
function offsetFeatheringDisplay(
  result: FeatheringResult,
  offsetBase: number,
  displayUnits: DerivedDisplayUnits,
): FeatheringResult {
  if (!(offsetBase > 0)) {
    return result;
  }
  const offsetDisplay = displayUnits.time.fromBase(offsetBase);
  const shiftLine = (line: FeatheringLineDisplay | null): FeatheringLineDisplay | null =>
    line && {
      interceptDisplay: line.interceptDisplay * Math.exp(line.rateDisplay * offsetDisplay),
      rateDisplay: line.rateDisplay,
      tStartDisplay: line.tStartDisplay + offsetDisplay,
      tEndDisplay: line.tEndDisplay + offsetDisplay,
    };
  return {
    ...result,
    terminalLineDisplay: shiftLine(result.terminalLineDisplay),
    intermediateLineDisplay: shiftLine(result.intermediateLineDisplay),
    distributionLineDisplay: shiftLine(result.distributionLineDisplay),
    absorptionLineDisplay: shiftLine(result.absorptionLineDisplay),
    peeledPoints: result.peeledPoints.map((pt) => ({
      ...pt,
      timeBase: pt.timeBase + offsetBase,
      timeDisplay: pt.timeDisplay + offsetDisplay,
    })),
  };
}

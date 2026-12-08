import { max, min } from 'd3-array';
import { format } from 'd3-format';
import { scaleLinear, scaleLog, type ScaleLinear, type ScaleLogarithmic } from 'd3-scale';
import { line } from 'd3-shape';
import {
  DEFAULT_BLQ_POLICY,
  isQuantifiableObservation,
  resolveBlqPolicy,
  sortObservationsByTime,
  type BlqDisposition,
  type BlqPolicy,
  type Observation,
  type TerminalPhaseResult,
} from '../../pk';
import {
  computePlotXAxisAndDosingMarkers,
  type PlotDosingContext,
  type PlottedDosingEventMarker,
} from './plotDosingGeometry';
import {
  computePlotModelOverlayGeometry,
  getFittedLinearUpperHint,
  getOverlaySemiLogBounds,
  type PlotModelOverlay,
  type PlotModelOverlayGeometry,
} from './plotModelOverlays';
import {
  computeTerminalLineGeometry,
  formatTerminalWindow,
  type TerminalLabelAnchor,
} from './plotTerminalOverlay';

export {
  formatTerminalWindow,
  type PlotDosingContext,
  type PlotModelOverlay,
  type PlotModelOverlayGeometry,
  type PlottedDosingEventMarker,
  type TerminalLabelAnchor,
};

export type PlotScaleMode = 'linear' | 'semi-log';
export type PlotInteractionMode = 'outlier' | 'terminal';

export const OBSERVATION_STATUS_LABELS: Readonly<Record<'active' | 'blq' | 'excluded', string>> = {
  active: 'Active',
  blq: 'BLQ',
  excluded: 'Excluded',
};

export function isObservationClickable(
  pt: PlottedObservation,
  interactionMode: PlotInteractionMode,
  hasHandler: boolean,
): boolean {
  if (!hasHandler) {
    return false;
  }
  return interactionMode === 'terminal' ? pt.kind === 'active' : true;
}

export function getObservationClickHint(
  pt: PlottedObservation,
  interactionMode: PlotInteractionMode,
  hasHandler: boolean,
): string | null {
  if (!isObservationClickable(pt, interactionMode, hasHandler)) {
    return null;
  }
  if (interactionMode === 'terminal') {
    return pt.inTerminalPhase
      ? 'Click to remove from Terminal Phase'
      : 'Click to add to Terminal Phase';
  }
  return pt.kind === 'excluded'
    ? 'Click to re-include Observation'
    : 'Click to exclude as outlier';
}

export interface PlotDimensions {
  readonly width: number;
  readonly height: number;
  readonly margin: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly innerWidth: number;
  readonly innerHeight: number;
}

export interface PlottedObservation {
  readonly observation: Observation;
  readonly kind: 'active' | 'blq' | 'excluded';
  readonly blqDisposition: BlqDisposition;
  readonly blqReason: string;
  readonly inTerminalPhase: boolean;
  readonly cx: number;
  readonly cy: number;
}

export interface PlotGeometry {
  readonly dimensions: PlotDimensions;
  readonly xScale: ScaleLinear<number, number>;
  readonly yScale: ScaleLinear<number, number> | ScaleLogarithmic<number, number>;
  readonly xTicks: readonly number[];
  readonly yMajorTicks: readonly number[];
  readonly yMinorTicks: readonly number[];
  readonly activeLinePath: string | null;
  readonly terminalLinePath: string | null;
  readonly terminalLabelAnchor: TerminalLabelAnchor | null;
  readonly modelOverlayGeometry: PlotModelOverlayGeometry;
  readonly points: readonly PlottedObservation[];
  readonly dosingMarkers: readonly PlottedDosingEventMarker[];
  readonly steadyStateAnchorTau: number | null;
  readonly hasBlqPoints: boolean;
  readonly blqRailY: number;
}

const DEFAULT_MARGIN = {
  top: 20,
  right: 24,
  bottom: 52,
  left: 68,
} as const;

const compactFormatter = format('~g');

export function formatScientificTick(value: number): string {
  if (value === 0) {
    return '0';
  }
  const abs = Math.abs(value);
  if (abs >= 1e4 || abs < 1e-3) {
    return value.toExponential(0);
  }
  return compactFormatter(Number(value.toPrecision(6)));
}

function classifyObservation(obs: Observation): 'active' | 'blq' | 'excluded' | null {
  if (obs.flags.excluded) {
    return 'excluded';
  }
  if (obs.flags.blq) {
    return 'blq';
  }
  if (isQuantifiableObservation(obs)) {
    return 'active';
  }
  // Incomplete / unparsed observation (neither BLQ nor positive finite concentration)
  return null;
}

export function computePlotGeometry(
  observations: readonly Observation[],
  scale: PlotScaleMode,
  width = 560,
  height = 330,
  blqPolicy: BlqPolicy = DEFAULT_BLQ_POLICY,
  terminalPhase?: TerminalPhaseResult | null,
  modelOverlay?: PlotModelOverlay | null,
  dosingContext?: PlotDosingContext | null,
): PlotGeometry {
  const ordered = sortObservationsByTime(observations).filter(
    (obs) => Number.isFinite(obs.time) && obs.time >= 0,
  );
  const terminalIdSet = new Set(terminalPhase?.selectedIds ?? []);

  const margin = DEFAULT_MARGIN;
  const innerWidth = Math.max(120, width - margin.left - margin.right);
  const innerHeight = Math.max(120, height - margin.top - margin.bottom);
  const dimensions: PlotDimensions = { width, height, margin, innerWidth, innerHeight };

  const plottable = ordered
    .map((obs) => ({ obs, kind: classifyObservation(obs) }))
    .filter(
      (entry): entry is { obs: Observation; kind: 'active' | 'blq' | 'excluded' } =>
        entry.kind !== null,
    );

  const maxObsTime = max(plottable, ({ obs }) => obs.time) ?? 0;
  const {
    dosingMode,
    sortedDosingEvents,
    steadyStateAnchorTau,
    maxTime,
    xScale,
    xTicks,
    dosingMarkers,
  } = computePlotXAxisAndDosingMarkers({ maxObsTime, innerWidth, dosingContext });

  const blqResolution = resolveBlqPolicy(ordered, blqPolicy, {
    dosingMode,
    dosingEvents: sortedDosingEvents,
  });
  const resolutionById = new Map(
    blqResolution.entries.map((entry) => [entry.observation.id, entry]),
  );

  const positiveConcentrations = plottable
    .filter(({ obs }) => !obs.flags.blq && obs.concentration !== null && obs.concentration > 0)
    .map(({ obs }) => obs.concentration as number);

  let yScale: ScaleLinear<number, number> | ScaleLogarithmic<number, number>;
  let yMajorTicks: number[];
  let yMinorTicks: number[] = [];

  if (scale === 'linear') {
    const observedMax = max(positiveConcentrations) ?? 1;
    const maxConc = getFittedLinearUpperHint(modelOverlay, observedMax);
    const yUpper = maxConc > 0 ? maxConc * 1.12 : 1;
    const linearY = scaleLinear().domain([0, yUpper]).range([innerHeight, 0]).nice(5);
    yScale = linearY;
    yMajorTicks = linearY.ticks(5);
  } else {
    const observedMin = min(positiveConcentrations) ?? 1;
    const observedMax = max(positiveConcentrations) ?? 10;
    const { minConc, maxConc } = getOverlaySemiLogBounds(modelOverlay, observedMin, observedMax);
    let minExp = Math.floor(Math.log10(minConc));
    let maxExp = Math.ceil(Math.log10(maxConc));
    if (minExp === maxExp) {
      minExp -= 1;
      maxExp += 1;
    }

    const logY = scaleLog()
      .base(10)
      .domain([10 ** minExp, 10 ** maxExp])
      .range([innerHeight, 0]);
    yScale = logY;

    yMajorTicks = [];
    yMinorTicks = [];
    for (let exp = minExp; exp <= maxExp; exp += 1) {
      yMajorTicks.push(10 ** exp);
      if (exp < maxExp) {
        for (let mult = 2; mult <= 9; mult += 1) {
          yMinorTicks.push(mult * 10 ** exp);
        }
      }
    }
  }

  const blqRailY = innerHeight;
  const points: PlottedObservation[] = [];

  for (const { obs, kind } of plottable) {
    const cx = xScale(obs.time);
    if (!Number.isFinite(cx)) {
      continue;
    }

    const resolved = resolutionById.get(obs.id);
    const blqDisposition: BlqDisposition =
      resolved?.disposition ??
      (kind === 'excluded' ? 'excluded' : kind === 'blq' ? 'blq-omitted' : 'active');
    const blqReason = resolved?.reason ?? '';

    if (kind === 'blq') {
      points.push({
        observation: obs,
        kind: 'blq',
        blqDisposition,
        blqReason,
        inTerminalPhase: false,
        cx,
        cy: blqRailY,
      });
      continue;
    }

    const conc = obs.concentration;
    if (conc === null || !Number.isFinite(conc) || conc <= 0) {
      // Excluded BLQ/non-positive point stays excluded on the baseline rail
      if (kind === 'excluded' && obs.flags.blq) {
        points.push({
          observation: obs,
          kind: 'excluded',
          blqDisposition,
          blqReason,
          inTerminalPhase: false,
          cx,
          cy: blqRailY,
        });
      }
      continue;
    }

    const cy = yScale(conc);
    if (Number.isFinite(cy)) {
      points.push({
        observation: obs,
        kind,
        blqDisposition,
        blqReason,
        inTerminalPhase: kind === 'active' && terminalIdSet.has(obs.id),
        cx,
        cy,
      });
    }
  }

  // On Linear scale, regulatory pre-Tmax BLQ (0 for AUC) participates in the trapezoidal trajectory;
  // on Semi-Log scale, only strictly positive active observations are connected.
  const connectedPoints = points.filter(
    (pt) =>
      pt.kind === 'active' ||
      (scale === 'linear' && pt.kind === 'blq' && pt.blqDisposition === 'blq-zero-for-auc'),
  );
  const lineBuilder = line<PlottedObservation>()
    .x((pt) => pt.cx)
    .y((pt) => pt.cy);

  const activeLinePath = connectedPoints.length >= 2 ? lineBuilder(connectedPoints) : null;

  const hasBlqPoints = points.some((pt) => pt.kind === 'blq');

  const { terminalLinePath, terminalLabelAnchor } = computeTerminalLineGeometry({
    terminalPhase,
    scale,
    xScale,
    yScale,
    innerWidth,
    innerHeight,
    hasBlqPoints,
  });

  const modelOverlayGeometry = computePlotModelOverlayGeometry({
    modelOverlay,
    scale,
    maxTime,
    xScale,
    yScale,
  });

  return {
    dimensions,
    xScale,
    yScale,
    xTicks,
    yMajorTicks,
    yMinorTicks,
    activeLinePath,
    terminalLinePath,
    terminalLabelAnchor,
    modelOverlayGeometry,
    points,
    dosingMarkers,
    steadyStateAnchorTau,
    hasBlqPoints,
    blqRailY,
  };
}

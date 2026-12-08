import { max } from 'd3-array';
import { scaleLinear, type ScaleLinear } from 'd3-scale';
import {
  DEFAULT_DOSING_MODE,
  sortDosingEventsByTime,
  type DosingEvent,
  type DosingMode,
} from '../../pk';

export interface PlotDosingContext {
  readonly dosingMode?: DosingMode;
  readonly steadyStateInterval?: number | null;
  readonly dosingEvents?: readonly DosingEvent[];
}

export interface PlottedDosingEventMarker {
  readonly event: DosingEvent;
  readonly index: number;
  readonly label: string;
  readonly x: number;
}

export interface PlotXAxisAndDosingResult {
  readonly dosingMode: DosingMode;
  readonly sortedDosingEvents: readonly DosingEvent[];
  readonly steadyStateAnchorTau: number | null;
  readonly maxTime: number;
  readonly xScale: ScaleLinear<number, number>;
  readonly xTicks: readonly number[];
  readonly dosingMarkers: readonly PlottedDosingEventMarker[];
}

function buildSteadyStateXTicks(
  xScale: ScaleLinear<number, number>,
  tau: number,
): readonly number[] {
  const baseTicks = xScale.ticks(6).filter((tick) => tick >= 0 && tick <= tau);
  const ticks: number[] = [];
  if (baseTicks.length === 0 || Math.abs(baseTicks[0]!) > tau * 1e-6) {
    ticks.push(0);
  }
  for (const tick of baseTicks) {
    if (tau - tick > tau * 0.06 || Math.abs(tau - tick) <= tau * 1e-6) {
      ticks.push(tick);
    }
  }
  const last = ticks[ticks.length - 1];
  if (last === undefined || Math.abs(tau - last) > tau * 1e-6) {
    ticks.push(tau);
  }
  return ticks;
}

export function computePlotXAxisAndDosingMarkers(args: {
  readonly maxObsTime: number;
  readonly innerWidth: number;
  readonly dosingContext?: PlotDosingContext | null;
}): PlotXAxisAndDosingResult {
  const { maxObsTime, innerWidth, dosingContext } = args;
  const dosingMode: DosingMode = dosingContext?.dosingMode ?? DEFAULT_DOSING_MODE;
  const sortedDosingEvents = dosingContext?.dosingEvents
    ? sortDosingEventsByTime(dosingContext.dosingEvents)
    : [];
  const steadyStateAnchorTau =
    dosingMode === 'steady-state-interval' &&
    dosingContext?.steadyStateInterval !== undefined &&
    dosingContext.steadyStateInterval !== null &&
    Number.isFinite(dosingContext.steadyStateInterval) &&
    dosingContext.steadyStateInterval > 0
      ? dosingContext.steadyStateInterval
      : null;

  const validHistoryDoses =
    dosingMode === 'dosing-history'
      ? sortedDosingEvents.filter(
          (event) =>
            Number.isFinite(event.time) &&
            event.time >= 0 &&
            event.amount !== null &&
            Number.isFinite(event.amount) &&
            event.amount > 0,
        )
      : [];

  const maxDoseTime = max(validHistoryDoses, (event) => event.time) ?? 0;
  const maxTime =
    steadyStateAnchorTau !== null ? steadyStateAnchorTau : Math.max(maxObsTime, maxDoseTime);

  const xScale =
    steadyStateAnchorTau !== null
      ? scaleLinear().domain([0, steadyStateAnchorTau]).range([0, innerWidth])
      : scaleLinear()
          .domain([0, maxTime > 0 ? maxTime * 1.05 : 1])
          .range([0, innerWidth])
          .nice(6);

  const xTicks =
    steadyStateAnchorTau !== null
      ? buildSteadyStateXTicks(xScale, steadyStateAnchorTau)
      : xScale.ticks(6);

  const dosingMarkers: PlottedDosingEventMarker[] = validHistoryDoses
    .map((event, index) => ({
      event,
      index,
      label: `D${index + 1}`,
      x: xScale(event.time),
    }))
    .filter((marker) => Number.isFinite(marker.x));

  return {
    dosingMode,
    sortedDosingEvents,
    steadyStateAnchorTau,
    maxTime,
    xScale,
    xTicks,
    dosingMarkers,
  };
}

import { describe, expect, it } from 'vitest';
import {
  computeNca,
  getCandidateLagTimeDisplay,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
  type TerminalPhaseResult,
} from '../../pk';
import { computePlotGeometry, formatTerminalWindow } from './plotScales';

function makeTerminalPhase(overrides: Partial<TerminalPhaseResult>): TerminalPhaseResult {
  return {
    mode: 'auto',
    status: 'valid',
    autoSelectedIds: ['obs-1', 'obs-2', 'obs-3'],
    selectedIds: ['obs-1', 'obs-2', 'obs-3'],
    candidates: [],
    pointCount: 9,
    slopeBase: -0.12,
    interceptBase: 2.3,
    rSquared: 0.9999,
    adjustedRSquared: 0.9999,
    timeRangeBase: [0.5, 24],
    timeRangeDisplay: [0.5, 24],
    regressionDisplay: {
      interceptLn: 2.3,
      lambdaZ: 0.12,
      tStart: 0.5,
      tEnd: 24,
    },
    ...overrides,
  };
}

describe('formatTerminalWindow', () => {
  it('formats a valid auto Terminal Phase window with point count, time range, unit, and mode', () => {
    const phase = makeTerminalPhase({
      mode: 'auto',
      pointCount: 9,
      timeRangeDisplay: [0.5, 24],
    });
    expect(formatTerminalWindow(phase, 'h')).toBe('9 pts, 0.5–24 h, auto');
  });

  it('formats a valid manual Terminal Phase window with manual mode tag', () => {
    const phase = makeTerminalPhase({
      mode: 'manual',
      pointCount: 4,
      timeRangeDisplay: [6, 24],
    });
    expect(formatTerminalWindow(phase, 'h')).toBe('4 pts, 6–24 h, manual');
  });

  it('returns null when Terminal Phase is missing or not valid', () => {
    expect(formatTerminalWindow(null, 'h')).toBeNull();
    expect(formatTerminalWindow(undefined, 'h')).toBeNull();
    expect(
      formatTerminalWindow(
        makeTerminalPhase({ status: 'insufficient-points', pointCount: 2, timeRangeDisplay: null }),
        'h',
      ),
    ).toBeNull();
    expect(
      formatTerminalWindow(makeTerminalPhase({ status: 'non-declining' }), 'h'),
    ).toBeNull();
  });
});

describe('computePlotGeometry terminalLabelAnchor', () => {
  it('places terminalLabelAnchor inside plot bounds near the end of the λz regression line on both scales', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const nca = computeNca(profile);

    for (const scale of ['linear', 'semi-log'] as const) {
      const geom = computePlotGeometry(
        profile.observations,
        scale,
        580,
        340,
        profile.blqPolicy,
        nca.terminalPhase,
      );
      expect(geom.terminalLabelAnchor).not.toBeNull();
      const anchor = geom.terminalLabelAnchor!;
      expect(anchor.x).toBeGreaterThan(0);
      expect(anchor.x).toBeLessThanOrEqual(geom.dimensions.innerWidth);
      expect(anchor.y).toBeGreaterThan(0);
      expect(anchor.y).toBeLessThan(geom.dimensions.innerHeight);

      const tEnd = nca.terminalPhase.regressionDisplay!.tEnd;
      const expectedEndX = geom.xScale(tEnd);
      expect(anchor.x).toBeCloseTo(Math.min(geom.dimensions.innerWidth - 4, expectedEndX), 4);
    }
  });

  it('returns null terminalLabelAnchor when no valid Terminal Phase is supplied', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const geom = computePlotGeometry(profile.observations, 'semi-log', 580, 340, profile.blqPolicy, null);
    expect(geom.terminalLabelAnchor).toBeNull();
  });

  it('renders a flat zero-concentration lag plateau through t_lag on the linear Concentration-Time fitted curve', () => {
    const profile = loadPresetProfile('1comp-oral-tlag');
    const modeling = identifyModels(profile);
    const activeCandidate = selectActiveModelCandidate(modeling, null)!;
    const tLag = getCandidateLagTimeDisplay(activeCandidate)!;

    const geom = computePlotGeometry(
      profile.observations,
      'linear',
      580,
      340,
      profile.blqPolicy,
      null,
      { activeCandidate },
    );

    const path = geom.modelOverlayGeometry.fittedCurvePath;
    expect(path).not.toBeNull();

    // Parse SVG M/L coordinates and verify the curve remains flat at y(0) through x(t_lag)
    const pairs = Array.from(path!.matchAll(/[ML]([-0-9.eE]+),([-0-9.eE]+)/g)).map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
    }));
    const yZero = geom.yScale(0);
    const xLag = geom.xScale(tLag);
    const plateauPoints = pairs.filter((pt) => pt.x <= xLag + 1e-3);
    expect(plateauPoints.length).toBeGreaterThanOrEqual(3);
    for (const pt of plateauPoints) {
      expect(pt.y).toBeCloseTo(yZero, 4);
    }
    const postLagPoints = pairs.filter((pt) => pt.x > xLag + 1e-3);
    expect(postLagPoints.some((pt) => pt.y < yZero - 1)).toBe(true);
  });

  it('anchors the X-axis cleanly to [0, tau] for Steady-State Interval profiles', () => {
    const profile = loadPresetProfile('1comp-iv-bolus');
    const ssGeom = computePlotGeometry(
      profile.observations.filter((o) => o.time <= 12),
      'linear',
      580,
      340,
      profile.blqPolicy,
      null,
      null,
      {
        dosingMode: 'steady-state-interval',
        steadyStateInterval: 12,
        dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
      },
    );

    expect(ssGeom.steadyStateAnchorTau).toBe(12);
    expect(ssGeom.xScale.domain()).toEqual([0, 12]);
    expect(ssGeom.xTicks[0]).toBe(0);
    expect(ssGeom.xTicks[ssGeom.xTicks.length - 1]).toBe(12);
    expect(ssGeom.dosingMarkers).toEqual([]);
  });

  it('computes chronological D1..DN dosingMarkers for Dosing History profiles', () => {
    const profile = loadPresetProfile('1comp-iv-bolus');
    const historyGeom = computePlotGeometry(
      profile.observations,
      'linear',
      580,
      340,
      profile.blqPolicy,
      null,
      null,
      {
        dosingMode: 'dosing-history',
        dosingEvents: [
          { id: 'dose-2', time: 12, amount: 500 },
          { id: 'dose-1', time: 0, amount: 1000 },
          { id: 'dose-3', time: 24, amount: 500 },
        ],
      },
    );

    expect(historyGeom.steadyStateAnchorTau).toBeNull();
    expect(historyGeom.dosingMarkers.map((m) => [m.label, m.event.time, m.event.amount])).toEqual([
      ['D1', 0, 1000],
      ['D2', 12, 500],
      ['D3', 24, 500],
    ]);
  });
});

/**
 * Per-scenario measurements for the #85 report: exact (prototype) vs today's 1-compartment terminal
 * approximation (the production solvers), checked against the brute-force regimen reference.
 */
import {
  extractLinkedLinearParameters,
  getTerminalApproximationPk,
  solveTargetCssAvg,
  solveLinearDoseAdjustment,
  solveTargetPeakTrough,
  suggestPracticalDosingIntervalHours,
  type ResolvedLinearPkParameters,
} from '../../../src/pk';
import {
  createRegimenReference,
  type RegimenReference,
} from '../../../src/pk/regimenReferenceTestUtils';
import {
  cumulativeAuc,
  deriveDisposition,
  inputEnd,
  maximize,
  peakTroughRatio,
  minimumInterval,
  singleDose,
  singleDosePeak,
  solveTauMax,
  solveTimeToSteadyState,
  solveWashoutHold,
  steadyState,
  steadyStatePeak,
  steadyStatePeakTime,
  steadyStateTrough,
  toDosingModel,
  washout,
  withInput,
  type DosingModel,
} from './prototype';
import { type Scenario } from './scenarios';

export const deltaPct = (exact: number, approx: number) => ((approx - exact) / exact) * 100;
const relErr = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

export function linkedApproximation(scenario: Scenario): ResolvedLinearPkParameters {
  const params = extractLinkedLinearParameters(scenario.profile, scenario.candidate).params;
  if (!params) throw new Error(`${scenario.id}: no linked parameters`);
  return params;
}

export function modelOf(scenario: Scenario): DosingModel {
  return toDosingModel(scenario.candidate, scenario.referenceDoseMg);
}

// ---------------------------------------------------------------- steady state at a given tau

export function steadyStateComparison(scenario: Scenario, tau: number) {
  const model = modelOf(scenario);
  const approx = solveTargetCssAvg(linkedApproximation(scenario), {
    targetCssDisplay: scenario.targetCssAvg,
    regimenStyle: 'intermittent',
    intervalDisplay: tau,
    includeLoadingDose: true,
  });
  const md = approx.maintenanceDose!.base;
  const peak = md * steadyStatePeak(model, tau);
  const trough = md * steadyStateTrough(model, tau);
  const sampled =
    scenario.peakSamplingTime !== undefined
      ? md * steadyStatePeak(model, tau, scenario.peakSamplingTime)
      : null;
  return {
    tau,
    md,
    peak,
    peakTime: steadyStatePeakTime(model, tau),
    sampledPeak: sampled,
    trough,
    approxPeak: approx.predictedSteadyStatePeak!.base,
    approxTrough: approx.predictedSteadyStateTrough!.base,
    approxLoadingDose: approx.loadingDose!.base,
  };
}

// ---------------------------------------------------------------- peak & trough window

export function windowComparison(scenario: Scenario) {
  const model = modelOf(scenario);
  const linked = linkedApproximation(scenario);
  const pst = scenario.peakSamplingTime;
  const { peak, trough } = scenario.window;
  const approx = solveTargetPeakTrough(linked, {
    targetPeakDisplay: peak,
    targetTroughDisplay: trough,
    includeLoadingDose: true,
  });
  const tauMaxTrue = solveTauMax(model, peak / trough);
  const tauMaxSampled = pst !== undefined ? solveTauMax(model, peak / trough, pst) : null;
  const exactTauMax = (tauMaxSampled ?? tauMaxTrue).root;

  const todayTau = approx.selectedInterval?.base ?? null;
  const todayMd = approx.maintenanceDose?.base ?? null;
  const today =
    todayTau !== null && todayMd !== null
      ? {
          tau: todayTau,
          md: todayMd,
          peak: todayMd * steadyStatePeak(model, todayTau, pst),
          trough: todayMd * steadyStateTrough(model, todayTau),
        }
      : null;

  const exactTau =
    exactTauMax !== null ? suggestPracticalDosingIntervalHours(exactTauMax, inputEnd(model)) : null;
  const exact =
    exactTau !== null
      ? (() => {
          const md = peak / steadyStatePeak(model, exactTau, pst);
          const firstPeakPerMg = singleDosePeak(model, exactTau, pst);
          const todayLd = md / -Math.expm1(-getTerminalApproximationPk(linked).keBase * exactTau);
          return {
            tau: exactTau,
            mdMin: trough / steadyStateTrough(model, exactTau),
            md,
            ld: (md * steadyStatePeak(model, exactTau, pst)) / firstPeakPerMg,
            todayLd,
            todayLdFirstPeak: todayLd * firstPeakPerMg,
          };
        })()
      : null;
  return { tauMaxTrue, tauMaxSampled, approxTauMax: approx.tauMax?.base ?? null, today, exact };
}

// ---------------------------------------------------------------- Time to Steady State

export function timeToSteadyStateComparison(scenario: Scenario) {
  const model = modelOf(scenario);
  const approx = getTerminalApproximationPk(linkedApproximation(scenario));
  const disposition = deriveDisposition(model);
  return {
    exact: solveTimeToSteadyState(model),
    oneCompRule: (Math.log(10) / Math.LN2) * approx.tHalfBase,
    fourToFive: [4 * approx.tHalfBase, 5 * approx.tHalfBase] as const,
    terminalHalfLife: disposition.terminalHalfLife,
    effectiveHalfLife: disposition.effectiveHalfLife,
  };
}

// ---------------------------------------------------------------- loading doses

/** Dose 1 of an intermittent regimen started with `loadingDoseMg`: max over (0, tau] and the pre-dose-2 trough. */
export function firstIntervalAfterLoadingDose(
  model: DosingModel,
  tau: number,
  loadingDoseMg: number,
) {
  return {
    max: loadingDoseMg * maximize((t) => singleDose(model, t), 0, tau).value,
    troughBeforeDose2: loadingDoseMg * singleDose(model, tau),
  };
}

/** Bolus loading dose plus a continuous infusion at R0 = CL * target (IV Dispositions only). */
export function continuousInfusionWithLoadingDose(
  model: DosingModel,
  target: number,
  loadingDoseMg: number,
) {
  const bolus = withInput(model, { kind: 'bolus' });
  const { clearance, terminalHalfLife } = deriveDisposition(model);
  const rate = clearance * target;
  const level = (t: number) =>
    loadingDoseMg * singleDose(bolus, t) + rate * cumulativeAuc(bolus, t);
  const horizon = 6 * terminalHalfLife;
  return {
    overshootPct: (maximize(level, 0, horizon).value / target - 1) * 100,
    dipPct: (-maximize((t) => -level(t), 0, horizon).value / target - 1) * 100,
  };
}

export function loadingDoseComparison(scenario: Scenario) {
  const model = modelOf(scenario);
  const d = deriveDisposition(model);
  const target = scenario.targetCssAvg;
  const tau = scenario.intervals[0]!;
  const md = d.clearance * target * tau;
  const approx = steadyStateComparison(scenario, tau);
  const intermittent = {
    tau,
    md,
    today: firstIntervalAfterLoadingDose(model, tau, approx.approxLoadingDose),
    todayDose: approx.approxLoadingDose,
    vss: firstIntervalAfterLoadingDose(model, tau, d.steadyStateVolume * target),
    vc: firstIntervalAfterLoadingDose(model, tau, d.centralVolume * target),
    ssPeak: md * steadyStatePeak(model, tau),
    ssTrough: md * steadyStateTrough(model, tau),
  };
  const isIv = model.input.kind !== 'first-order';
  const continuous = isIv
    ? {
        terminal: continuousInfusionWithLoadingDose(model, target, d.terminalVolume * target),
        vss: continuousInfusionWithLoadingDose(model, target, d.steadyStateVolume * target),
        vc: continuousInfusionWithLoadingDose(model, target, d.centralVolume * target),
      }
    : null;
  return { volumes: d, intermittent, continuous };
}

// ---------------------------------------------------------------- washout hold

/**
 * Observed trough at the shortest interval is twice the prediction; hold until the predicted
 * trough. Exact: the fitted curve scaled by observed / predicted. Today: the production dose
 * adjustment solver (which reads the observed level as C_ss,avg), and ln 2 / lambda_z.
 */
export function washoutComparison(scenario: Scenario) {
  const model = modelOf(scenario);
  const tau = scenario.intervals[0]!;
  const md = deriveDisposition(model).clearance * scenario.targetCssAvg * tau;
  const predictedTrough = md * steadyStateTrough(model, tau);
  const scale = 2 * md;
  const today = solveLinearDoseAdjustment(linkedApproximation(scenario), {
    regimenStyle: 'intermittent',
    currentDoseOrRateDisplay: md,
    currentIntervalDisplay: tau,
    observedCssDisplay: 2 * predictedTrough,
    targetCssDisplay: predictedTrough,
    includeLoadingBoost: false,
  });
  return {
    tau,
    scale,
    predictedTrough,
    exact: solveWashoutHold(model, tau, scale, predictedTrough),
    today: today.washoutHoldTime?.base ?? null,
    terminal: getTerminalApproximationPk(linkedApproximation(scenario)).tHalfBase,
  };
}

// ---------------------------------------------------------------- solver checks

const logGrid = (lo: number, hi: number, n: number) =>
  Array.from({ length: n }, (_, i) => lo * (hi / lo) ** (i / (n - 1)));

function signChanges(values: readonly number[]): number {
  let changes = 0;
  let last = 0;
  for (let i = 1; i < values.length; i += 1) {
    const d = Math.sign(values[i]! - values[i - 1]!);
    if (d !== 0 && last !== 0 && d !== last) changes += 1;
    if (d !== 0) last = d;
  }
  return changes;
}

export function solverChecks(scenario: Scenario) {
  const model = modelOf(scenario);
  const { terminalHalfLife } = deriveDisposition(model);
  const pst = scenario.peakSamplingTime;
  const taus = logGrid(minimumInterval(model, pst), 20 * terminalHalfLife, 200);
  const ratioDrops = (peakSamplingTime?: number) =>
    taus
      .slice(1)
      .filter(
        (tau, i) =>
          peakTroughRatio(model, tau, peakSamplingTime) <=
          peakTroughRatio(model, taus[i]!, peakSamplingTime),
      ).length;

  const curveTaus = logGrid(Math.max(0.5, 1.01 * minimumInterval(model)), 48, 20);
  const unimodalWorst =
    model.input.kind === 'first-order'
      ? Math.max(
          ...curveTaus.map((tau) => {
            const lag = model.input.kind === 'first-order' ? model.input.tLag : 0;
            if (tau <= lag) return 0;
            const grid = Array.from({ length: 2001 }, (_, i) => lag + ((tau - lag) * i) / 2000);
            return signChanges(grid.map((s) => steadyState(model, tau, s)));
          }),
        )
      : null;
  const infusionPeakAtEnd =
    model.input.kind === 'infusion'
      ? curveTaus
          .filter((tau) => model.input.kind === 'infusion' && tau > model.input.duration)
          .every((tau) => {
            const grid = Array.from({ length: 2001 }, (_, i) => (tau * i) / 2000);
            const max = Math.max(...grid.map((s) => steadyState(model, tau, s)));
            return max <= steadyStatePeak(model, tau) * (1 + 1e-12);
          })
      : null;
  const washTau = scenario.intervals[scenario.intervals.length - 1]!;
  const washGrid = Array.from(
    { length: 2001 },
    (_, i) => washTau * (1 + (10 * terminalHalfLife * i) / (2000 * washTau)),
  );
  const washoutIncreases = washGrid
    .slice(1)
    .filter((t, i) => washout(model, washTau, t) >= washout(model, washTau, washGrid[i]!)).length;
  const tssGrid = Array.from({ length: 2001 }, (_, i) => (i * 10 * terminalHalfLife) / 2000);
  const tssDrops = tssGrid
    .slice(1)
    .filter((t, i) => cumulativeAuc(model, t) < cumulativeAuc(model, tssGrid[i]!)).length;
  return {
    ratioDropsTrue: ratioDrops(),
    ratioDropsSampled: pst !== undefined ? ratioDrops(pst) : null,
    unimodalWorst,
    infusionPeakAtEnd,
    washoutIncreases,
    tssDrops,
  };
}

/**
 * T_max,ss unimodality across absorption regimes, flip-flop and k_a between the distribution and
 * terminal rates included: worst count of slope sign changes of C_ss on [t_lag, tau].
 */
export function absorptionUnimodalitySweep(scenario: Scenario) {
  const model = modelOf(scenario);
  if (model.input.kind !== 'first-order') return null;
  const tLag = model.input.tLag;
  const kas = logGrid(0.02, 20, 15);
  const taus = logGrid(Math.max(0.5, 1.5 * tLag), 48, 12);
  let worst = 0;
  for (const ka of kas) {
    const swept = withInput(model, { kind: 'first-order', ka, tLag });
    for (const tau of taus) {
      const grid = Array.from({ length: 2001 }, (_, i) => tLag + ((tau - tLag) * i) / 2000);
      worst = Math.max(worst, signChanges(grid.map((s) => steadyState(swept, tau, s))));
    }
  }
  return {
    worst,
    kaRange: [kas[0]!, kas[kas.length - 1]!] as const,
    cases: kas.length * taus.length,
  };
}

// ---------------------------------------------------------------- brute-force oracle agreement

export function oracleAgreement(scenario: Scenario) {
  const model = modelOf(scenario);
  const ref = scenario.referenceDoseMg;
  const reference = (tau: number, extra: { loadingDoseMg?: number } = {}): RegimenReference =>
    createRegimenReference(scenario.candidate, ref, {
      maintenanceDoseMg: ref,
      intervalHours: tau,
      ...extra,
    });
  const errors: Record<string, number> = {};
  const track = (key: string, err: number) => {
    errors[key] = Math.max(errors[key] ?? 0, err);
  };

  for (const tau of scenario.intervals) {
    const r = reference(tau);
    track('peak', relErr(ref * steadyStatePeak(model, tau), r.steadyStatePeak().concentration));
    track('trough', relErr(ref * steadyStateTrough(model, tau), r.steadyStateTrough()));
    if (scenario.peakSamplingTime !== undefined) {
      const at = steadyStatePeakTime(model, tau, scenario.peakSamplingTime);
      if (at < tau)
        track('sampled peak', relErr(ref * steadyState(model, tau, at), r.steadyStateAt(at)));
    }
    const tss = solveTimeToSteadyState(model).root!;
    track('time to steady state', relErr(tss, r.timeToFractionOfSteadyState(0.9)));
    const ld = deriveDisposition(model).steadyStateVolume * scenario.targetCssAvg;
    const withLd = createRegimenReference(scenario.candidate, ref, {
      maintenanceDoseMg: ref,
      intervalHours: tau,
      loadingDoseMg: ld,
    });
    track(
      'post-LD max',
      relErr(firstIntervalAfterLoadingDose(model, tau, ld).max, withLd.extremaBetween(0, tau).max),
    );
  }

  const { peak, trough } = scenario.window;
  const tauMax = solveTauMax(model, peak / trough, scenario.peakSamplingTime).root;
  if (tauMax !== null) {
    const r = reference(tauMax);
    const at = steadyStatePeakTime(model, tauMax, scenario.peakSamplingTime);
    const refPeak =
      scenario.peakSamplingTime === undefined
        ? r.steadyStatePeak().concentration
        : r.steadyStateAt(at);
    track('τ_max ratio', relErr(refPeak / r.steadyStateTrough(), peak / trough));
  }

  const wash = washoutComparison(scenario);
  if (wash.exact.root !== null) {
    const r = reference(wash.tau);
    const lastDose = (r.doseCount - 1) * wash.tau;
    const level = (wash.scale / ref) * r.concentrationAt(lastDose + wash.tau + wash.exact.root);
    track('washout level', relErr(level, wash.predictedTrough));
  }
  return errors;
}

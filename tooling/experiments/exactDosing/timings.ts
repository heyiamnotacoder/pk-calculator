/** Solve-time measurements for the experiment's performance table (ADR-0008 threshold). */
import { continuousInfusionWithLoadingDose, loadingDoseComparison, modelOf } from './analysis';
import {
  deriveDisposition,
  singleDose,
  solveTauMax,
  solveTimeToSteadyState,
  solveWashoutHold,
  steadyStatePeak,
  steadyStateTrough,
} from './prototype';
import type { Scenario } from './scenarios';

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/** Median wall time (ms) of `run` over `repetitions` calls after a warm-up. */
function time(run: () => unknown, repetitions = 200): number {
  for (let i = 0; i < 20; i += 1) run();
  const samples: number[] = [];
  for (let i = 0; i < repetitions; i += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  return median(samples);
}

export function timings(s: Scenario) {
  const model = modelOf(s);
  const tau = s.intervals[0]!;
  const d = deriveDisposition(model);
  const cssSolve = () => {
    steadyStatePeak(model, tau);
    steadyStateTrough(model, tau);
    solveTimeToSteadyState(model);
    loadingDoseComparison(s);
  };
  const ptSolve = () => {
    const tauMax =
      solveTauMax(model, s.window.peak / s.window.trough, s.peakSamplingTime).root ?? tau;
    steadyStatePeak(model, tauMax, s.peakSamplingTime);
    steadyStateTrough(model, tauMax);
  };
  const hold = () => solveWashoutHold(model, tau, 2, steadyStateTrough(model, tau));
  const infusion = () =>
    continuousInfusionWithLoadingDose(model, s.targetCssAvg, d.steadyStateVolume * s.targetCssAvg);
  /** Regimen Preview Plot: 12 doses × 28 samples per interval, explicit superposition. */
  const preview = () => {
    let sum = 0;
    for (let k = 0; k < 12; k += 1) {
      for (let i = 0; i <= 28; i += 1) {
        const t = (k + i / 28) * tau;
        for (let j = 0; j <= k; j += 1) sum += singleDose(model, t - j * tau);
      }
    }
    return sum;
  };
  return {
    preview: time(preview),
    css: time(cssSolve, 50),
    peakTrough: time(ptSolve),
    tss: time(() => solveTimeToSteadyState(model)),
    hold: time(hold),
    infusion: model.input.kind === 'first-order' ? null : time(infusion),
  };
}

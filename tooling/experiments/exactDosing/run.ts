/**
 * Deterministic experimentation pass for #85 (ADR-0012). Prints the Markdown tables of
 * docs/validation/exact-multicomp-clinical-dosing-experiment.md:
 *
 *   npx vite-node tooling/experiments/exactDosing/run.ts
 *
 * Every number except the timings is deterministic.
 */
import {
  absorptionUnimodalitySweep,
  deltaPct,
  linkedApproximation,
  loadingDoseComparison,
  modelOf,
  oracleAgreement,
  solverChecks,
  steadyStateComparison,
  timeToSteadyStateComparison,
  washoutComparison,
  windowComparison,
} from './analysis';
import { getTerminalApproximationPk } from '../../../src/pk';
import { deriveDisposition, solveTauMax, solveTimeToSteadyState } from './prototype';
import { fmt, pct, section, table } from './reportFormat';
import { loadScenarios } from './scenarios';
import { timings } from './timings';

const scenarios = loadScenarios();

section(
  'Fitted Dispositions',
  table(
    [
      'Scenario',
      'Model',
      'CL (L/h)',
      'V_c (L)',
      'V_ss (L)',
      'V_term (L)',
      't½,term (h)',
      't½,eff (h)',
      'today: Vd, t½',
    ],
    scenarios.map((s) => {
      const d = deriveDisposition(modelOf(s));
      const a = getTerminalApproximationPk(linkedApproximation(s));
      return [
        s.title,
        s.candidate.shortLabel,
        fmt(d.clearance),
        fmt(d.centralVolume),
        fmt(d.steadyStateVolume),
        fmt(d.terminalVolume),
        fmt(d.terminalHalfLife),
        fmt(d.effectiveHalfLife),
        `${fmt(a.vdBase)} L, ${fmt(a.tHalfBase)} h`,
      ];
    }),
  ),
);

section(
  'Target C_ss,avg: steady-state peak and Trough Concentration (MD = CL·C·τ, unchanged)',
  table(
    [
      'Scenario',
      'τ (h)',
      'MD (mg)',
      'peak exact',
      'peak today',
      'Δ peak',
      'peak @PST exact',
      'T_max,ss (h)',
      'trough exact',
      'trough today',
      'Δ trough',
    ],
    scenarios.flatMap((s) =>
      s.intervals.map((tau) => {
        const c = steadyStateComparison(s, tau);
        return [
          s.id,
          tau,
          fmt(c.md, 4),
          fmt(c.peak),
          fmt(c.approxPeak),
          pct(deltaPct(c.peak, c.approxPeak)),
          fmt(c.sampledPeak),
          fmt(c.peakTime),
          fmt(c.trough),
          fmt(c.approxTrough),
          pct(deltaPct(c.trough, c.approxTrough)),
        ];
      }),
    ),
  ),
);

section(
  'Target peak & trough: τ_max',
  table(
    [
      'Scenario',
      'window',
      'PST (h)',
      'τ_max exact, true peak',
      'τ_max exact, @PST',
      'τ_max today',
      'Δ τ_max',
    ],
    scenarios.map((s) => {
      const w = windowComparison(s);
      const exact = w.tauMaxSampled?.root ?? w.tauMaxTrue.root;
      return [
        s.id,
        `${s.window.peak}/${s.window.trough}`,
        s.peakSamplingTime ?? '—',
        fmt(w.tauMaxTrue.root),
        fmt(w.tauMaxSampled?.root),
        fmt(w.approxTauMax),
        pct(exact !== null && w.approxTauMax !== null ? deltaPct(exact, w.approxTauMax) : null),
      ];
    }),
  ),
);

section(
  "Target peak & trough: today's recommendation, simulated exactly",
  table(
    [
      'Scenario',
      'window',
      'today τ',
      'today MD',
      'exact peak (@PST)',
      'exact trough',
      'in window?',
    ],
    scenarios.map((s) => {
      const t = windowComparison(s).today;
      const ok = t && t.peak <= s.window.peak * 1.0001 && t.trough >= s.window.trough * 0.9999;
      return [
        s.id,
        `${s.window.peak}/${s.window.trough}`,
        fmt(t?.tau),
        fmt(t?.md, 4),
        fmt(t?.peak),
        fmt(t?.trough),
        t ? (ok ? 'yes' : 'NO') : '—',
      ];
    }),
  ),
);

section(
  'Target peak & trough: exact recommendation and matched loading dose',
  table(
    [
      'Scenario',
      'practical τ ≤ exact τ_max',
      'exact [MD_min, MD_max]',
      'LD = MD·peak_ss/peak₁',
      "today's LD MD/(1−e^(−λ_z·τ))",
      'dose-1 peak with today LD vs target',
    ],
    scenarios.map((s) => {
      const e = windowComparison(s).exact;
      return e
        ? [
            s.id,
            e.tau,
            `[${fmt(e.mdMin, 4)}, ${fmt(e.md, 4)}]`,
            fmt(e.ld, 4),
            fmt(e.todayLd, 4),
            `${fmt(e.todayLdFirstPeak)} vs ${s.window.peak} (${pct((e.todayLdFirstPeak / s.window.peak - 1) * 100)})`,
          ]
        : [s.id, '—', '—', '—', '—', '—'];
    }),
  ),
);

section(
  'Time to Steady State (90% of the steady-state interval average)',
  table(
    [
      'Scenario',
      'exact (h)',
      'same rule, 1-comp terminal (h)',
      'Δ',
      'today 4–5 t½ (h)',
      't½,term (h)',
      't½,eff (h)',
      'exact ÷ t½,eff',
    ],
    scenarios.map((s) => {
      const t = timeToSteadyStateComparison(s);
      const exact = t.exact.root!;
      return [
        s.id,
        fmt(exact),
        fmt(t.oneCompRule),
        pct(deltaPct(exact, t.oneCompRule)),
        `${fmt(t.fourToFive[0])}–${fmt(t.fourToFive[1])}`,
        fmt(t.terminalHalfLife),
        fmt(t.effectiveHalfLife),
        fmt(exact / t.effectiveHalfLife),
      ];
    }),
  ),
);

section(
  'Loading dose, intermittent (first τ): exact dose-1 C_max and trough before dose 2',
  table(
    [
      'Scenario',
      'τ',
      'target',
      'C_ss peak / trough',
      'today LD (mg) → C_max, trough₁',
      'V_ss LD → C_max (vs target; ÷ C_ss,peak), trough₁',
      'V_c LD → C_max, trough₁',
    ],
    scenarios.map((s) => {
      const l = loadingDoseComparison(s);
      const i = l.intermittent;
      const over = (c: number) => pct((c / s.targetCssAvg - 1) * 100);
      return [
        s.id,
        i.tau,
        s.targetCssAvg,
        `${fmt(i.ssPeak)} / ${fmt(i.ssTrough)}`,
        `${fmt(i.todayDose, 4)} → ${fmt(i.today.max)} (${over(i.today.max)}), ${fmt(i.today.troughBeforeDose2)}`,
        `${fmt(l.volumes.steadyStateVolume * s.targetCssAvg, 4)} → ${fmt(i.vss.max)} (${over(i.vss.max)}; ${fmt(i.vss.max / i.ssPeak)}), ${fmt(i.vss.troughBeforeDose2)}`,
        `${fmt(l.volumes.centralVolume * s.targetCssAvg, 4)} → ${fmt(i.vc.max)} (${over(i.vc.max)}), ${fmt(i.vc.troughBeforeDose2)}`,
      ];
    }),
  ),
);

section(
  'Loading dose + continuous infusion (IV Dispositions): overshoot above / dip below target',
  table(
    ['Scenario', 'LD = V_term·C (today)', 'LD = V_ss·C', 'LD = V_c·C'],
    scenarios.flatMap((s) => {
      const c = loadingDoseComparison(s).continuous;
      const cell = (x: { overshootPct: number; dipPct: number }) =>
        `${pct(x.overshootPct)} / ${pct(x.dipPct)}`;
      return c ? [[s.id, cell(c.terminal), cell(c.vss), cell(c.vc)]] : [];
    }),
  ),
);

section(
  'Washout hold (first τ; observed trough = 2 × predicted, hold until the predicted trough)',
  table(
    [
      'Scenario',
      'τ',
      'exact hold (h)',
      'today: dose-adjustment solver (h)',
      'Δ',
      '1-comp terminal ln2/λ_z (h)',
      'Δ',
      'doublings / bisections',
    ],
    scenarios.map((s) => {
      const w = washoutComparison(s);
      const exact = w.exact.root;
      return [
        s.id,
        w.tau,
        fmt(exact),
        fmt(w.today),
        pct(exact && w.today !== null ? deltaPct(exact, w.today) : null),
        fmt(w.terminal),
        pct(exact ? deltaPct(exact, w.terminal) : null),
        `${w.exact.bracketDoublings} / ${w.exact.iterations}`,
      ];
    }),
  ),
);

section(
  'Solver checks: bracketing, monotonicity, iterations',
  table(
    [
      'Scenario',
      'τ_max: ratio drops (true / @PST) over 200 τ',
      'τ_max doublings / bisections',
      'T_max,ss: worst slope sign changes',
      'infusion peak at end of T_inf',
      'TSS: AUC drops / doublings / bisections',
      'washout rises after τ',
    ],
    scenarios.map((s) => {
      const c = solverChecks(s);
      const model = modelOf(s);
      const tm = solveTauMax(model, s.window.peak / s.window.trough, s.peakSamplingTime);
      const tss = solveTimeToSteadyState(model);
      return [
        s.id,
        `${c.ratioDropsTrue} / ${c.ratioDropsSampled ?? '—'}`,
        `${tm.bracketDoublings} / ${tm.iterations}`,
        c.unimodalWorst ?? '—',
        c.infusionPeakAtEnd === null ? '—' : c.infusionPeakAtEnd ? 'yes' : 'NO',
        `${c.tssDrops} / ${tss.bracketDoublings} / ${tss.iterations}`,
        c.washoutIncreases,
      ];
    }),
  ),
);

section(
  'T_max,ss unimodality sweep over k_a (Disposition kept, k_a replaced)',
  table(
    ['Scenario', 'k_a range (1/h)', 'cases (k_a × τ)', 'worst slope sign changes on [t_lag, τ]'],
    scenarios.flatMap((s) => {
      const sweep = absorptionUnimodalitySweep(s);
      return sweep
        ? [[s.id, `${sweep.kaRange[0]}–${sweep.kaRange[1]}`, sweep.cases, sweep.worst]]
        : [];
    }),
  ),
);

const agreement = new Map<string, { error: number; scenario: string; count: number }>();
for (const s of scenarios) {
  for (const [quantity, error] of Object.entries(oracleAgreement(s))) {
    const seen = agreement.get(quantity);
    agreement.set(quantity, {
      error: Math.max(error, seen?.error ?? 0),
      scenario: seen && seen.error >= error ? seen.scenario : s.id,
      count: (seen?.count ?? 0) + 1,
    });
  }
}
section(
  'Agreement with the brute-force regimen reference (max relative error over all scenarios and τ)',
  table(
    ['quantity', 'scenarios', 'max rel. error', 'worst scenario'],
    [...agreement].map(([q, a]) => [q, a.count, a.error.toExponential(1), a.scenario]),
  ),
);

section(
  'Solve times (median ms, Node, this machine)',
  table(
    [
      'Scenario',
      'C_ss,avg solve (peak, trough, TSS, 3 LDs)',
      'peak/trough solve (τ_max, peak, trough)',
      'TSS',
      'washout hold',
      'LD + infusion overshoot/dip',
      'Regimen Preview (12 doses × 28 samples)',
    ],
    scenarios.map((s) => {
      const t = timings(s);
      return [
        s.id,
        fmt(t.css),
        fmt(t.peakTrough),
        fmt(t.tss),
        fmt(t.hold),
        fmt(t.infusion),
        fmt(t.preview),
      ];
    }),
  ),
);

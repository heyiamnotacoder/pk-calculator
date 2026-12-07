import katex from 'katex';
import { describe, expect, it } from 'vitest';
import {
  computeNca,
  formatDisplayNumber,
  loadPresetProfile,
  toggleObservationExclusion,
  updateObservation,
  type DerivationStep,
  type DerivationTrace,
} from './index';

function assertAllLatexStrictlyValid(trace: DerivationTrace): void {
  expect(trace.sections.length).toBeGreaterThan(0);
  for (const section of trace.sections) {
    expect(section.steps.length).toBeGreaterThan(0);
    for (const step of section.steps) {
      expect(() =>
        katex.renderToString(step.symbolicLatex, {
          displayMode: true,
          throwOnError: true,
          strict: 'error',
        }),
      ).not.toThrow();
      expect(() =>
        katex.renderToString(step.substitutedLatex, {
          displayMode: true,
          throwOnError: true,
          strict: 'error',
        }),
      ).not.toThrow();
      for (const item of step.intermediates) {
        if (item.symbolLatex) {
          expect(() =>
            katex.renderToString(item.symbolLatex!, {
              displayMode: false,
              throwOnError: true,
              strict: 'error',
            }),
          ).not.toThrow();
        }
      }
    }
  }
}

function findStep(trace: DerivationTrace, id: string): DerivationStep {
  for (const section of trace.sections) {
    const match = section.steps.find((s) => s.id === id);
    if (match) {
      return match;
    }
  }
  throw new Error(`Derivation step "${id}" not found.`);
}

describe('NCA Derivation Trace (Seam 1)', () => {
  it('emits Terminal Phase, Trapezoidal Rule, and Disposition sections with strict KaTeX validity', () => {
    const profile = loadPresetProfile('1comp-iv-bolus');
    const nca = computeNca(profile, { inferredRoute: 'iv-bolus' });

    expect(nca.derivationTrace.sections.map((s) => s.stage)).toEqual([
      'nca-terminal-phase',
      'nca-trapezoidal',
      'nca-parameters',
    ]);
    assertAllLatexStrictlyValid(nca.derivationTrace);
  });

  it('matches every displayed NCA metric value to consistent precision', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const nca = computeNca(profile, { inferredRoute: 'iv-bolus' });
    const trace = nca.derivationTrace;

    expect(findStep(trace, 'nca-terminal-regression').resultFormatted).toBe(
      formatDisplayNumber(nca.metrics.lambdaZ.display!),
    );
    expect(findStep(trace, 'nca-half-life').resultFormatted).toBe(
      formatDisplayNumber(nca.metrics.halfLife.display!),
    );
    expect(findStep(trace, 'nca-trapezoidal-sum').resultFormatted).toBe(
      formatDisplayNumber(nca.metrics.aucLast.display!),
    );
    expect(findStep(trace, 'nca-auc-extrapolation').resultFormatted).toBe(
      formatDisplayNumber(nca.metrics.aucInf.display!),
    );
    expect(findStep(trace, 'nca-mrt').resultFormatted).toBe(
      formatDisplayNumber(nca.metrics.mrt.display!),
    );
    expect(findStep(trace, 'nca-clearance').resultFormatted).toBe(
      formatDisplayNumber(nca.metrics.cl.display!),
    );
    expect(findStep(trace, 'nca-vz').resultFormatted).toBe(
      formatDisplayNumber(nca.metrics.vz.display!),
    );
    expect(findStep(trace, 'nca-vss').resultFormatted).toBe(
      formatDisplayNumber(nca.metrics.vss.display!),
    );
  });

  it('reflects switching Trapezoidal Rule from Linear-Up/Log-Down to pure Linear Trapezoidal', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const logDown = computeNca(profile, {
      inferredRoute: 'iv-bolus',
      trapezoidalRule: 'linear-up-log-down',
    });
    const linear = computeNca(profile, {
      inferredRoute: 'iv-bolus',
      trapezoidalRule: 'linear',
    });

    const logStep = findStep(logDown.derivationTrace, 'nca-trapezoidal-sum');
    const linStep = findStep(linear.derivationTrace, 'nca-trapezoidal-sum');

    expect(logStep.symbolicLatex).toContain('\\ln');
    expect(linStep.symbolicLatex).not.toContain('\\ln');
    expect(logStep.resultFormatted).not.toBe(linStep.resultFormatted);
    expect(linStep.resultFormatted).toBe(formatDisplayNumber(linear.metrics.aucLast.display!));
  });

  it('reflects IV Infusion T_inf / 2 adjustment in MRT and Vss derivation steps', () => {
    const profile = loadPresetProfile('iv-infusion');
    const nca = computeNca(profile, {
      inferredRoute: 'iv-infusion',
      inferredInfusionDurationHours: 2,
    });

    const mrtStep = findStep(nca.derivationTrace, 'nca-mrt');
    expect(mrtStep.symbolicLatex).toContain('T_{\\text{inf}}');
    expect(mrtStep.substitutedLatex).toContain('2');
    expect(mrtStep.resultFormatted).toBe(formatDisplayNumber(nca.metrics.mrt.display!));
    assertAllLatexStrictlyValid(nca.derivationTrace);
  });

  it('reflects Apparent Parameters (CL/F, Vz/F) when Extravascular F is unknown and true CL, Vz when F is provided', () => {
    const baseOral = loadPresetProfile('1comp-oral');
    const apparentNca = computeNca(baseOral, { inferredRoute: 'extravascular' });

    const withF = {
      ...baseOral,
      dosingEvents: [{ ...baseOral.dosingEvents[0]!, route: 'extravascular' as const, bioavailability: 0.75 }],
    };
    const trueNca = computeNca(withF, { inferredRoute: 'extravascular' });

    const appCl = findStep(apparentNca.derivationTrace, 'nca-clearance');
    const trueCl = findStep(trueNca.derivationTrace, 'nca-clearance');

    expect(appCl.symbolicLatex).toContain('CL/F');
    expect(trueCl.symbolicLatex).toContain('F \\cdot D');
    expect(trueCl.substitutedLatex).toContain('0.75');
    expect(trueCl.resultFormatted).toBe(formatDisplayNumber(trueNca.metrics.cl.display!));
    assertAllLatexStrictlyValid(apparentNca.derivationTrace);
    assertAllLatexStrictlyValid(trueNca.derivationTrace);
  });

  it('reflects BLQ Policy, excluded Observations, and manual Terminal Phase overrides live', () => {
    const oral = loadPresetProfile('1comp-oral');
    const omitAll = { ...oral, blqPolicy: 'omit-all' as const };
    const withExcl = toggleObservationExclusion(omitAll, 'obs-3');
    const withManualTerm = updateObservation(withExcl, 'obs-8', { terminalOverride: 'exclude' });

    const nca = computeNca(withManualTerm, { inferredRoute: 'extravascular' });
    const obsStep = findStep(nca.derivationTrace, 'nca-active-observations');
    const termStep = findStep(nca.derivationTrace, 'nca-terminal-regression');

    expect(obsStep.notes.some((n) => n.toLowerCase().includes('omit-all'))).toBe(true);
    expect(obsStep.notes.some((n) => n.toLowerCase().includes('excluded'))).toBe(true);
    expect(termStep.notes.some((n) => n.toLowerCase().includes('manual'))).toBe(true);
    assertAllLatexStrictlyValid(nca.derivationTrace);
  });

  it('is strictly deterministic across repeated invocations', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const first = computeNca(profile, { inferredRoute: 'iv-bolus' }).derivationTrace;
    const second = computeNca(profile, { inferredRoute: 'iv-bolus' }).derivationTrace;
    expect(second).toEqual(first);
  });
});

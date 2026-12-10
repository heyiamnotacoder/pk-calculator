import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid, findStep } from '../derivationTraceTestUtils';
import {
  computeNca,
  formatDisplayNumber,
  loadPresetProfile,
  toggleObservationExclusion,
  updateObservation,
} from '../index';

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

  it('includes both AUC and AUMC formulas and substitutions in trapezoidal integration and terminal extrapolation', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const nca = computeNca(profile, {
      inferredRoute: 'iv-bolus',
      trapezoidalRule: 'linear-up-log-down',
    });

    const trapStep = findStep(nca.derivationTrace, 'nca-trapezoidal-sum');
    expect(trapStep.symbolicLatex).toContain('\\Delta AUMC_{\\text{log}}');
    expect(trapStep.substitutedLatex).toContain('\\Delta AUMC');
    expect(trapStep.intermediates[0]?.formatted).toContain('ΔAUMC');

    const extrapStep = findStep(nca.derivationTrace, 'nca-auc-extrapolation');
    expect(extrapStep.substitutedLatex).toContain('AUMC_{0 \\to \\infty}');
    assertAllLatexStrictlyValid(nca.derivationTrace);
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

  it('reflects IV Infusion T_inf / 2 adjustment in MRT derivation step', () => {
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

  it('reports Apparent Parameters (CL/F, Vz/F) when Extravascular bioavailability F is unknown', () => {
    const oral = loadPresetProfile('1comp-oral');
    const nca = computeNca(oral, { inferredRoute: 'extravascular' });

    const clStep = findStep(nca.derivationTrace, 'nca-clearance');
    expect(clStep.symbolicLatex).toContain('CL/F');
    assertAllLatexStrictlyValid(nca.derivationTrace);
  });

  it('converts to true CL and Vz with explicit F factor when Extravascular bioavailability F is provided', () => {
    const baseOral = loadPresetProfile('1comp-oral');
    const withF = {
      ...baseOral,
      dosingEvents: [
        { ...baseOral.dosingEvents[0]!, route: 'extravascular' as const, bioavailability: 0.75 },
      ],
    };
    const nca = computeNca(withF, { inferredRoute: 'extravascular' });

    const clStep = findStep(nca.derivationTrace, 'nca-clearance');
    expect(clStep.symbolicLatex).toContain('F \\cdot D');
    expect(clStep.substitutedLatex).toContain('0.75');
    expect(clStep.resultFormatted).toBe(formatDisplayNumber(nca.metrics.cl.display!));
    assertAllLatexStrictlyValid(nca.derivationTrace);
  });

  it('reflects active BLQ Policy when switched to omit-all', () => {
    const oral = loadPresetProfile('1comp-oral');
    const nca = computeNca({ ...oral, blqPolicy: 'omit-all' }, { inferredRoute: 'extravascular' });
    const obsStep = findStep(nca.derivationTrace, 'nca-active-observations');

    expect(obsStep.notes.some((n) => n.toLowerCase().includes('omit-all'))).toBe(true);
    assertAllLatexStrictlyValid(nca.derivationTrace);
  });

  it('reflects manually excluded Observations in active observation summary', () => {
    const oral = loadPresetProfile('1comp-oral');
    const withExcl = toggleObservationExclusion(oral, 'obs-3');
    const nca = computeNca(withExcl, { inferredRoute: 'extravascular' });
    const obsStep = findStep(nca.derivationTrace, 'nca-active-observations');

    expect(obsStep.notes.some((n) => n.toLowerCase().includes('excluded'))).toBe(true);
    assertAllLatexStrictlyValid(nca.derivationTrace);
  });

  it('reflects manual Terminal Phase overrides in Terminal Phase regression trace', () => {
    const oral = loadPresetProfile('1comp-oral');
    const withManualTerm = updateObservation(oral, 'obs-8', { terminalOverride: 'exclude' });
    const nca = computeNca(withManualTerm, { inferredRoute: 'extravascular' });
    const termStep = findStep(nca.derivationTrace, 'nca-terminal-regression');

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

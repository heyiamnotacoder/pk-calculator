import { describe, expect, it } from 'vitest';
import { assertAllLatexStrictlyValid, findStep } from '../derivationTraceTestUtils';
import {
  formatDisplayNumber,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
} from '../index';

describe('Feathering, Model Identification & Compartmental Derivation Traces (Seam 1)', () => {
  it('emits 2-Compartment IV Bolus Feathering subtraction steps with strict KaTeX validity', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const result = identifyModels(profile);
    const featherTrace = result.feathering.derivationTrace;

    expect(featherTrace.sections[0]?.stage).toBe('feathering');
    const peelStep = findStep(featherTrace, 'feathering-peeling');
    expect(peelStep.symbolicLatex).toContain('C_{\\text{obs}}');
    expect(peelStep.intermediates.length).toBeGreaterThanOrEqual(2);
    const regStep = findStep(featherTrace, 'feathering-peeled-regression');
    expect(regStep.resultFormatted).toBe(
      formatDisplayNumber(result.feathering.distributionLineDisplay!.rateDisplay),
    );
    assertAllLatexStrictlyValid(featherTrace);
  });

  it('emits Extravascular Absorption Feathering subtraction steps with C_term - C_obs', () => {
    const profile = loadPresetProfile('1comp-oral');
    const result = identifyModels(profile);
    const evFeather = result.featheringByRoute.extravascular!;
    const trace = evFeather.derivationTrace;

    const peelStep = findStep(trace, 'feathering-peeling');
    expect(peelStep.symbolicLatex).toContain('C_{\\text{term}}(t) - C_{\\text{obs}}(t)');
    const regStep = findStep(trace, 'feathering-peeled-regression');
    expect(regStep.resultFormatted).toBe(
      formatDisplayNumber(evFeather.absorptionLineDisplay!.rateDisplay),
    );
    assertAllLatexStrictlyValid(trace);
  });

  it('emits Model Identification curvature proof and substituted AIC/AICc/BIC reflecting Weighting Scheme', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const res1c2 = identifyModels(profile, { weightingScheme: '1/c2' });
    const resUnweighted = identifyModels(profile, { weightingScheme: '1' });

    expect(res1c2.derivationTrace.sections[0]?.stage).toBe('model-identification');
    expect(findStep(res1c2.derivationTrace, 'model-id-curvature').symbolicLatex).toContain('c_2 u^2');

    const ic1c2 = findStep(res1c2.derivationTrace, 'model-id-information-criteria');
    const ic1 = findStep(resUnweighted.derivationTrace, 'model-id-information-criteria');
    expect(ic1c2.substitutedLatex).toContain('\\frac{1}{C_{\\text{obs},i}^2}');
    expect(ic1c2.substitutedLatex).toContain('\\ln');
    expect(ic1.substitutedLatex).toContain('w_i = 1');

    assertAllLatexStrictlyValid(res1c2.derivationTrace);
    assertAllLatexStrictlyValid(resUnweighted.derivationTrace);
  });

  it('matches 2-Compartment IV Bolus micro-rate and physiological parameter conversions with substituted operands', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const result = identifyModels(profile);
    const twoComp = selectActiveModelCandidate(result, '2comp-iv-bolus')!;
    const trace = twoComp.derivationTrace;

    const microStep = findStep(trace, 'comp-micro-rates');
    expect(microStep.substitutedLatex).toContain(formatDisplayNumber(twoComp.parameters!.k21.display!));
    expect(microStep.substitutedLatex).toContain(formatDisplayNumber(twoComp.parameters!.k10.display!));
    expect(microStep.substitutedLatex).toContain(formatDisplayNumber(twoComp.parameters!.k12.display!));

    const physStep = findStep(trace, 'comp-physiological-params');
    expect(physStep.substitutedLatex).toContain(formatDisplayNumber(twoComp.parameters!.cl.display!));
    expect(physStep.substitutedLatex).toContain(formatDisplayNumber(twoComp.parameters!.vss.display!));
    expect(physStep.substitutedLatex).toContain('0.69315');
    assertAllLatexStrictlyValid(trace);
  });

  it('emits valid KaTeX Derivation Trace for 1-Comp IV Infusion incorporating T_inf', () => {
    const profile = loadPresetProfile('iv-infusion');
    const result = identifyModels(profile, { routeOverride: 'iv-infusion', infusionDurationHours: 2 });
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-infusion')!;

    expect(findStep(oneComp.derivationTrace, 'comp-model-equation').symbolicLatex).toContain(
      'T_{\\text{inf}}',
    );
    expect(findStep(oneComp.derivationTrace, 'comp-physiological-params').resultFormatted).toBe(
      formatDisplayNumber(oneComp.parameters!.cl.display!),
    );
    assertAllLatexStrictlyValid(oneComp.derivationTrace);
  });

  it('emits valid KaTeX Derivation Trace for 2-Comp IV Infusion with substituted micro/physiological conversions', () => {
    const profile = loadPresetProfile('iv-infusion');
    const result = identifyModels(profile, { routeOverride: 'iv-infusion', infusionDurationHours: 2 });
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-infusion')!;

    expect(findStep(twoComp.derivationTrace, 'comp-model-equation').symbolicLatex).toContain(
      'T_{\\text{inf}}',
    );
    expect(findStep(twoComp.derivationTrace, 'comp-physiological-params').substitutedLatex).toContain(
      '0.69315',
    );
    assertAllLatexStrictlyValid(twoComp.derivationTrace);
  });

  it('reports Apparent CL/F and Vd/F in Extravascular 1-Comp Derivation Trace when F is omitted', () => {
    const baseOral = loadPresetProfile('1comp-oral');
    const res = identifyModels(baseOral, { routeOverride: 'extravascular' });
    const cand = res.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(findStep(cand.derivationTrace, 'comp-physiological-params').symbolicLatex).toContain('CL/F');
    assertAllLatexStrictlyValid(cand.derivationTrace);
  });

  it('converts to true CL and Vd with bioavailability F in Extravascular 1-Comp Derivation Trace', () => {
    const baseOral = loadPresetProfile('1comp-oral');
    const withF = {
      ...baseOral,
      dosingEvents: [
        { ...baseOral.dosingEvents[0]!, route: 'extravascular' as const, bioavailability: 0.8 },
      ],
    };
    const res = identifyModels(withF, { routeOverride: 'extravascular' });
    const cand = res.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    const phys = findStep(cand.derivationTrace, 'comp-physiological-params');
    expect(phys.substitutedLatex).toContain('0.8');
    expect(phys.resultFormatted).toBe(formatDisplayNumber(cand.parameters!.cl.display!));
    assertAllLatexStrictlyValid(cand.derivationTrace);
  });

  it('records flip-flop kinetics warning note in Extravascular 1-Comp Derivation Trace when flip-flop is active', () => {
    const baseOral = loadPresetProfile('1comp-oral');
    const res = identifyModels(baseOral, { routeOverride: 'extravascular', flipFlop: true });
    const cand = res.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(
      findStep(cand.derivationTrace, 'comp-model-equation').notes.some((n) =>
        n.toLowerCase().includes('flip-flop'),
      ),
    ).toBe(true);
    assertAllLatexStrictlyValid(cand.derivationTrace);
  });

  it('emits IV Bolus Michaelis–Menten Derivation Trace without extraneous oral F factor', () => {
    const res = identifyModels(loadPresetProfile('1comp-michaelis-menten'));
    const mmBolus = res.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;

    const mmStep = findStep(mmBolus.derivationTrace, 'comp-mm-params');
    expect(mmStep.symbolicLatex).not.toContain('F\\cdot D');
    expect(mmStep.resultFormatted).toBe(formatDisplayNumber(mmBolus.parameters!.vmax.display!));
    assertAllLatexStrictlyValid(mmBolus.derivationTrace);
  });

  it('emits IV Infusion Michaelis–Menten Derivation Trace with auto-estimated T_inf note and no oral F factor', () => {
    const res = identifyModels(loadPresetProfile('iv-infusion'), { routeOverride: 'iv-infusion' });
    const mmInf = res.candidates.find((c) => c.modelId === '1comp-mm-iv-infusion')!;

    const eqStep = findStep(mmInf.derivationTrace, 'comp-model-equation');
    expect(eqStep.notes.some((n) => n.toLowerCase().includes('auto-estimated'))).toBe(true);
    expect(findStep(mmInf.derivationTrace, 'comp-mm-params').symbolicLatex).not.toContain('F\\cdot D');
    assertAllLatexStrictlyValid(mmInf.derivationTrace);
  });

  it('emits Extravascular Michaelis–Menten Derivation Trace with Apparent Vmax/F and Vd/F', () => {
    const res = identifyModels(loadPresetProfile('1comp-oral'), { routeOverride: 'extravascular' });
    const mmEv = res.candidates.find((c) => c.modelId === '1comp-mm-extravascular')!;

    const mmStep = findStep(mmEv.derivationTrace, 'comp-mm-params');
    expect(mmStep.symbolicLatex).toContain('V_{\\max}/F');
    expect(mmStep.resultFormatted).toBe(formatDisplayNumber(mmEv.parameters!.vmax.display!));
    assertAllLatexStrictlyValid(mmEv.derivationTrace);
  });

  it('produces strictly deterministic Feathering, Model ID, and Candidate Derivation Traces', () => {
    const profile = loadPresetProfile('1comp-michaelis-menten');
    const a = identifyModels(profile);
    const b = identifyModels(profile);

    expect(b.derivationTrace).toEqual(a.derivationTrace);
    expect(b.feathering.derivationTrace).toEqual(a.feathering.derivationTrace);
    expect(b.candidates.map((c) => c.derivationTrace)).toEqual(
      a.candidates.map((c) => c.derivationTrace),
    );
  });
});

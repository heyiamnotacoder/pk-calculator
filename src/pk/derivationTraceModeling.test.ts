import katex from 'katex';
import { describe, expect, it } from 'vitest';
import {
  formatDisplayNumber,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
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

  it('emits Model Identification route inference, semi-log curvature proof, and AICc/BIC steps reflecting Weighting Scheme', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const res1c2 = identifyModels(profile, { weightingScheme: '1/c2' });
    const resUnweighted = identifyModels(profile, { weightingScheme: '1' });

    const trace1c2 = res1c2.derivationTrace;
    const traceUnweighted = resUnweighted.derivationTrace;

    expect(trace1c2.sections[0]?.stage).toBe('model-identification');
    const curvStep = findStep(trace1c2, 'model-id-curvature');
    expect(curvStep.symbolicLatex).toContain('c_2 u^2');
    const icStep1c2 = findStep(trace1c2, 'model-id-information-criteria');
    const icStepUnweighted = findStep(traceUnweighted, 'model-id-information-criteria');

    expect(icStep1c2.symbolicLatex).toContain('AIC_c');
    expect(icStep1c2.symbolicLatex).toContain('BIC');
    expect(icStep1c2.substitutedLatex).toContain('\\frac{1}{C_{\\text{obs},i}^2}');
    expect(icStepUnweighted.substitutedLatex).toContain('w_i = 1');

    assertAllLatexStrictlyValid(trace1c2);
    assertAllLatexStrictlyValid(traceUnweighted);
  });

  it('matches all 2-Compartment IV Bolus micro-rate and physiological parameter estimates to consistent precision', () => {
    const profile = loadPresetProfile('2comp-iv-bolus');
    const result = identifyModels(profile);
    const twoComp = selectActiveModelCandidate(result, '2comp-iv-bolus')!;
    const trace = twoComp.derivationTrace;

    expect(trace.sections[0]?.stage).toBe('compartmental-parameters');
    const microStep = findStep(trace, 'comp-micro-rates');
    expect(microStep.substitutedLatex).toContain(
      formatDisplayNumber(twoComp.parameters!.k21.display!),
    );
    expect(microStep.substitutedLatex).toContain(
      formatDisplayNumber(twoComp.parameters!.k10.display!),
    );
    expect(microStep.substitutedLatex).toContain(
      formatDisplayNumber(twoComp.parameters!.k12.display!),
    );

    const physStep = findStep(trace, 'comp-physiological-params');
    expect(physStep.substitutedLatex).toContain(
      formatDisplayNumber(twoComp.parameters!.cl.display!),
    );
    expect(physStep.substitutedLatex).toContain(
      formatDisplayNumber(twoComp.parameters!.vc.display!),
    );
    expect(physStep.substitutedLatex).toContain(
      formatDisplayNumber(twoComp.parameters!.vss.display!),
    );
    assertAllLatexStrictlyValid(trace);
  });

  it('emits valid KaTeX Derivation Traces for IV Infusion 1-Comp and 2-Comp models incorporating T_inf', () => {
    const profile = loadPresetProfile('iv-infusion');
    const result = identifyModels(profile, { routeOverride: 'iv-infusion', infusionDurationHours: 2 });
    const oneComp = result.candidates.find((c) => c.modelId === '1comp-iv-infusion')!;
    const twoComp = result.candidates.find((c) => c.modelId === '2comp-iv-infusion')!;

    expect(findStep(oneComp.derivationTrace, 'comp-model-equation').symbolicLatex).toContain(
      'T_{\\text{inf}}',
    );
    expect(findStep(twoComp.derivationTrace, 'comp-model-equation').symbolicLatex).toContain(
      'T_{\\text{inf}}',
    );
    expect(findStep(oneComp.derivationTrace, 'comp-physiological-params').resultFormatted).toBe(
      formatDisplayNumber(oneComp.parameters!.cl.display!),
    );
    assertAllLatexStrictlyValid(oneComp.derivationTrace);
    assertAllLatexStrictlyValid(twoComp.derivationTrace);
  });

  it('reflects bioavailability F and flip-flop mode in Extravascular 1-Comp Derivation Trace', () => {
    const baseOral = loadPresetProfile('1comp-oral');
    const apparentRes = identifyModels(baseOral, { routeOverride: 'extravascular' });
    const apparentCand = apparentRes.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    const withF = {
      ...baseOral,
      dosingEvents: [{ ...baseOral.dosingEvents[0]!, route: 'extravascular' as const, bioavailability: 0.8 }],
    };
    const trueRes = identifyModels(withF, { routeOverride: 'extravascular', flipFlop: true });
    const trueCand = trueRes.candidates.find((c) => c.modelId === '1comp-extravascular')!;

    expect(findStep(apparentCand.derivationTrace, 'comp-physiological-params').symbolicLatex).toContain(
      'CL/F',
    );
    const truePhys = findStep(trueCand.derivationTrace, 'comp-physiological-params');
    expect(truePhys.substitutedLatex).toContain('0.8');
    expect(truePhys.resultFormatted).toBe(formatDisplayNumber(trueCand.parameters!.cl.display!));
    expect(
      findStep(trueCand.derivationTrace, 'comp-model-equation').notes.some((n) =>
        n.toLowerCase().includes('flip-flop'),
      ),
    ).toBe(true);

    assertAllLatexStrictlyValid(apparentCand.derivationTrace);
    assertAllLatexStrictlyValid(trueCand.derivationTrace);
  });

  it('emits valid KaTeX Derivation Traces across all three Michaelis–Menten Structural Models (IV Bolus, IV Infusion, Extravascular)', () => {
    const mmBolusRes = identifyModels(loadPresetProfile('1comp-michaelis-menten'));
    const mmBolus = mmBolusRes.candidates.find((c) => c.modelId === '1comp-mm-iv-bolus')!;
    const mmInfRes = identifyModels(loadPresetProfile('iv-infusion'), {
      routeOverride: 'iv-infusion',
      infusionDurationHours: 2,
    });
    const mmInf = mmInfRes.candidates.find((c) => c.modelId === '1comp-mm-iv-infusion')!;
    const mmEvRes = identifyModels(loadPresetProfile('1comp-oral'), {
      routeOverride: 'extravascular',
    });
    const mmEv = mmEvRes.candidates.find((c) => c.modelId === '1comp-mm-extravascular')!;

    for (const cand of [mmBolus, mmInf, mmEv]) {
      expect(cand.status).toBe('fitted');
      const eqStep = findStep(cand.derivationTrace, 'comp-model-equation');
      expect(eqStep.symbolicLatex).toContain('K_m');
      const mmStep = findStep(cand.derivationTrace, 'comp-mm-params');
      expect(mmStep.resultFormatted).toBe(formatDisplayNumber(cand.parameters!.vmax.display!));
      assertAllLatexStrictlyValid(cand.derivationTrace);
    }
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

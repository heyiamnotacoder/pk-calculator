import { describe, expect, it } from 'vitest';
import {
  createBlankProfile,
  createObservation,
  deriveDispositionMetrics,
  evaluateCurveParameters,
  extractLinkedLinearParameters,
  identifyModels,
  loadPresetProfile,
  resolveStandaloneLinearParameters,
  selectActiveModelCandidate,
  type ConcentrationTimeProfile,
  type ModelCandidateResult,
  type PresetId,
  type StructuralModelId,
} from '../index';

/** Noiseless 2-Compartment Extravascular profile with a 1 h Absorption Lag Time (no preset fits it). */
function twoCompOralLagProfile(): ConcentrationTimeProfile {
  const curve = {
    kind: 'extravascular-2comp',
    doseOverVc: 50,
    k10: 0.25,
    k12: 0.6,
    k21: 0.3,
    ka: 3,
    tLag: 1,
    regimen: { kind: 'single' },
  } as const;
  const times = [0.5, 1.1, 1.2, 1.35, 1.5, 1.75, 2, 2.5, 3, 4, 5, 7, 9, 13, 17, 25, 37];
  return createBlankProfile({
    id: '2c-oral-tlag',
    subjectId: '2c-oral-tlag',
    dosingEvents: [{ id: 'dose-1', time: 0, amount: 500 }],
    observations: times.map((time, i) =>
      createObservation({
        id: `obs-${i + 1}`,
        time,
        concentration: Number(evaluateCurveParameters(curve, time).toPrecision(8)),
      }),
    ),
  });
}

function withBioavailability(profile: ConcentrationTimeProfile, f: number): ConcentrationTimeProfile {
  return {
    ...profile,
    dosingEvents: [{ ...profile.dosingEvents[0]!, route: 'extravascular', bioavailability: f }],
  };
}

interface LinkedCase {
  readonly modelId: StructuralModelId;
  readonly profile: () => ConcentrationTimeProfile;
  readonly phases: number;
  readonly apparent: boolean;
}

const preset = (id: PresetId) => () => loadPresetProfile(id);

const LINKED_CASES: readonly LinkedCase[] = [
  { modelId: '1comp-iv-bolus', profile: preset('1comp-iv-bolus'), phases: 1, apparent: false },
  { modelId: '1comp-iv-infusion', profile: preset('iv-infusion'), phases: 1, apparent: false },
  { modelId: '1comp-extravascular', profile: preset('1comp-oral'), phases: 1, apparent: true },
  {
    modelId: '1comp-extravascular',
    profile: () => withBioavailability(loadPresetProfile('1comp-oral'), 0.8),
    phases: 1,
    apparent: false,
  },
  {
    modelId: '1comp-extravascular-tlag',
    profile: preset('1comp-oral-tlag'),
    phases: 1,
    apparent: true,
  },
  { modelId: '2comp-iv-bolus', profile: preset('2comp-iv-bolus'), phases: 2, apparent: false },
  { modelId: '2comp-iv-infusion', profile: preset('2comp-iv-infusion'), phases: 2, apparent: false },
  { modelId: '2comp-extravascular', profile: preset('2comp-oral'), phases: 2, apparent: true },
  {
    modelId: '2comp-extravascular',
    profile: () => withBioavailability(loadPresetProfile('2comp-oral'), 0.6),
    phases: 2,
    apparent: false,
  },
  {
    modelId: '2comp-extravascular-tlag',
    profile: twoCompOralLagProfile,
    phases: 2,
    apparent: true,
  },
  { modelId: '3comp-iv-bolus', profile: preset('3comp-iv-bolus'), phases: 3, apparent: false },
  { modelId: '3comp-iv-infusion', profile: preset('3comp-iv-infusion'), phases: 3, apparent: false },
];

function linkCase(c: LinkedCase) {
  const profile = c.profile();
  const candidate = selectActiveModelCandidate(identifyModels(profile), c.modelId);
  expect(candidate?.modelId).toBe(c.modelId);
  const extracted = extractLinkedLinearParameters(profile, candidate);
  expect(extracted.status).toBe('ready');
  expect(extracted.params!.apparentParameters).toBe(c.apparent);
  return { candidate: candidate!, params: extracted.params! };
}

/** A fitted parameter's base value, which must exist for the model under test. */
function fitted(candidate: ModelCandidateResult, ...keys: ('vc' | 'vd' | 'vss' | 'tHalfBeta' | 'tHalfGamma' | 'cl')[]) {
  for (const key of keys) {
    const value = candidate.parameters![key].base;
    if (value !== null) {
      return value;
    }
  }
  throw new Error(`${candidate.modelId} has none of ${keys.join(', ')}`);
}

const label = (c: LinkedCase) =>
  `${c.modelId}${c.apparent ? ' (Apparent Parameters)' : ''}`;

describe('Linked Clinical Dosing builds the Disposition of the fitted Structural Model', () => {
  it.each(LINKED_CASES.map((c) => [label(c), c] as const))(
    '%s: one exponential phase per compartment',
    (_name, c) => {
      const { params } = linkCase(c);

      expect(params.disposition).toHaveLength(c.phases);
    },
  );

  it.each(LINKED_CASES.map((c) => [label(c), c] as const))(
    '%s: derived CL, Vc, Vss, MRT and half-lives match the fitted parameters',
    (_name, c) => {
      const { candidate, params } = linkCase(c);
      const cl = fitted(candidate, 'cl');
      const vss = fitted(candidate, 'vss', 'vd');

      const derived = deriveDispositionMetrics(params.disposition);

      expect(derived.clearance).toBeCloseTo(cl, 8);
      expect(derived.centralVolume / fitted(candidate, 'vc', 'vd')).toBeCloseTo(1, 8);
      expect(derived.steadyStateVolume / vss).toBeCloseTo(1, 8);
      expect(derived.meanResidenceTime / (vss / cl)).toBeCloseTo(1, 8);
      expect(derived.terminalHalfLife / fitted(candidate, 'tHalfGamma', 'tHalfBeta')).toBeCloseTo(1, 8);
      expect(derived.terminalVolume / fitted(candidate, 'vd')).toBeCloseTo(1, 8);
      expect(derived.effectiveHalfLife / ((Math.LN2 * vss) / cl)).toBeCloseTo(1, 8);
    },
  );

  it('carries the fitted Absorption Lag Time into the input terms', () => {
    const { params } = linkCase(LINKED_CASES.find((c) => c.modelId === '2comp-extravascular-tlag')!);

    expect(params.lagTimeBase).toBeCloseTo(1, 3);
  });
});

describe('Standalone Clinical Dosing builds a one-phase Disposition', () => {
  const base = { route: 'iv-bolus', units: { time: 'h', concentration: 'mg/L', dose: 'mg' } } as const;

  it.each([
    ['CL & Vd', { paramMode: 'cl-vd', clDisplay: 3.75, vdDisplay: 25 }],
    ['ke & Vd', { paramMode: 'ke-vd', keDisplay: 0.15, vdDisplay: 25 }],
    ['t½ & Vd', { paramMode: 'thalf-vd', tHalfDisplay: Math.LN2 / 0.15, vdDisplay: 25 }],
    ['CL & t½', { paramMode: 'cl-thalf', clDisplay: 3.75, tHalfDisplay: Math.LN2 / 0.15 }],
  ] as const)('%s parameterisation yields CL = 3.75 L/h, V = 25 L, t½ = ln2/0.15 h', (_name, entry) => {
    const resolved = resolveStandaloneLinearParameters({ ...base, ...entry });

    const derived = deriveDispositionMetrics(resolved.params!.disposition);

    expect(resolved.params!.disposition).toHaveLength(1);
    expect(derived.clearance).toBeCloseTo(3.75, 10);
    expect(derived.centralVolume).toBeCloseTo(25, 10);
    expect(derived.steadyStateVolume).toBeCloseTo(25, 10);
    expect(derived.terminalHalfLife).toBeCloseTo(Math.LN2 / 0.15, 10);
    expect(derived.effectiveHalfLife).toBeCloseTo(Math.LN2 / 0.15, 10);
  });
});

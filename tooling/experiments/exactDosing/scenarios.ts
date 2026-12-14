/**
 * Experiment scenarios for #85: each is a fitted Structural Model candidate produced by the real
 * Model Identification pipeline (preset or noiseless synthetic profile), plus the dosing questions
 * asked of it.
 */
import {
  createBlankProfile,
  createObservation,
  evaluateCurveParameters,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
  type ConcentrationTimeProfile,
  type ModelCandidateResult,
  type ModelCurveParameters,
  type PresetId,
  type StructuralModelId,
} from '../../../src/pk';

export interface Scenario {
  readonly id: string;
  readonly title: string;
  readonly profile: ConcentrationTimeProfile;
  readonly candidate: ModelCandidateResult;
  readonly referenceDoseMg: number;
  /** Short and long dosing intervals (h). */
  readonly intervals: readonly number[];
  readonly targetCssAvg: number;
  readonly window: { readonly peak: number; readonly trough: number };
  /** Peak Sampling Time (after the end of the infusion, or after the dose), h. */
  readonly peakSamplingTime?: number;
}

interface ScenarioSpec extends Omit<Scenario, 'profile' | 'candidate' | 'referenceDoseMg'> {
  readonly source: { readonly preset: PresetId } | { readonly synthetic: SyntheticProfile };
  readonly expectedModelId: StructuralModelId;
}

interface SyntheticProfile {
  readonly doseMg: number;
  readonly infusionDuration?: number;
  readonly curve: ModelCurveParameters;
  readonly times: readonly number[];
}

function syntheticProfile(id: string, spec: SyntheticProfile): ConcentrationTimeProfile {
  return createBlankProfile({
    id,
    subjectId: id,
    dosingEvents: [
      {
        id: 'dose-1',
        time: 0,
        amount: spec.doseMg,
        ...(spec.infusionDuration !== undefined ? { infusionDuration: spec.infusionDuration } : {}),
      },
    ],
    observations: spec.times.map((time, i) =>
      createObservation({
        id: `obs-${i + 1}`,
        time,
        concentration: Number(evaluateCurveParameters(spec.curve, time).toPrecision(8)),
      }),
    ),
  });
}

const SPECS: readonly ScenarioSpec[] = [
  {
    id: 'control-1c-bolus',
    title: 'Control: 1-Comp IV Bolus (exact = approximation)',
    source: { preset: '1comp-iv-bolus' },
    expectedModelId: '1comp-iv-bolus',
    intervals: [8],
    targetCssAvg: 10,
    window: { peak: 20, trough: 5 },
  },
  {
    id: 'vanc-2c-inf',
    title: 'Vancomycin-like 2-Comp IV Infusion (T_inf = 1 h)',
    source: { preset: '2comp-iv-infusion' },
    expectedModelId: '2comp-iv-infusion',
    intervals: [6, 12, 24],
    targetCssAvg: 15,
    window: { peak: 30, trough: 10 },
    peakSamplingTime: 1,
  },
  {
    id: '3c-bolus',
    title: '3-Comp IV Bolus (deep phase carries most AUC)',
    source: { preset: '3comp-iv-bolus' },
    expectedModelId: '3comp-iv-bolus',
    intervals: [4, 24],
    targetCssAvg: 5,
    window: { peak: 15, trough: 3 },
    peakSamplingTime: 1,
  },
  {
    id: '3c-inf',
    title: '3-Comp IV Infusion (T_inf = 2 h)',
    source: { preset: '3comp-iv-infusion' },
    expectedModelId: '3comp-iv-infusion',
    intervals: [6, 24],
    targetCssAvg: 5,
    window: { peak: 12, trough: 3 },
    peakSamplingTime: 0.5,
  },
  {
    id: 'deep-low-auc-3c-inf',
    title: 'Propofol/fentanyl-like 3-Comp IV Infusion (slow, low-AUC deep phase)',
    source: {
      synthetic: {
        doseMg: 200,
        infusionDuration: 1,
        curve: {
          kind: 'iv-infusion',
          A: 40,
          alpha: 6,
          B: 8,
          beta: 0.6,
          C: 0.15,
          gamma: 0.03,
          infusionDuration: 1,
          regimen: { kind: 'single' },
        },
        times: [
          0.1, 0.25, 0.5, 0.75, 1, 1.05, 1.1, 1.2, 1.35, 1.5, 1.75, 2, 2.5, 3, 4, 6, 8, 12, 24, 36,
          48, 72, 96,
        ],
      },
    },
    expectedModelId: '3comp-iv-infusion',
    intervals: [2, 12],
    targetCssAvg: 2,
    window: { peak: 6, trough: 1 },
  },
  {
    id: '2c-oral',
    title: '2-Comp Extravascular (no lag)',
    source: { preset: '2comp-oral' },
    expectedModelId: '2comp-extravascular',
    intervals: [6, 24],
    targetCssAvg: 15,
    window: { peak: 30, trough: 10 },
  },
  {
    id: '2c-oral-tlag',
    title: '2-Comp Extravascular with Absorption Lag Time (t_lag = 1 h)',
    source: {
      synthetic: {
        doseMg: 500,
        curve: {
          kind: 'extravascular-2comp',
          doseOverVc: 50,
          k10: 0.25,
          k12: 0.6,
          k21: 0.3,
          ka: 3,
          tLag: 1,
          regimen: { kind: 'single' },
        },
        times: [0.5, 1.1, 1.2, 1.35, 1.5, 1.75, 2, 2.5, 3, 4, 5, 7, 9, 13, 17, 25, 37],
      },
    },
    expectedModelId: '2comp-extravascular-tlag',
    intervals: [6, 24],
    targetCssAvg: 15,
    window: { peak: 30, trough: 10 },
    peakSamplingTime: 2,
  },
];

export function loadScenarios(): Scenario[] {
  return SPECS.map(({ source, expectedModelId, ...spec }) => {
    const profile =
      'preset' in source
        ? loadPresetProfile(source.preset)
        : syntheticProfile(spec.id, source.synthetic);
    const candidate = selectActiveModelCandidate(identifyModels(profile), expectedModelId);
    if (!candidate || candidate.modelId !== expectedModelId || candidate.status !== 'fitted') {
      throw new Error(`${spec.id}: ${expectedModelId} did not fit`);
    }
    return { ...spec, profile, candidate, referenceDoseMg: profile.dosingEvents[0]!.amount! };
  });
}

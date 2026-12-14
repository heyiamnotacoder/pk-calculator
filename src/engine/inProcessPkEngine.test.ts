import { describe, expect, it } from 'vitest';
import { identifyModels, loadPresetProfile, PRESET_IDS } from '../pk';
import { createInProcessPkEngine, runModelingRequest } from './inProcessPkEngine';
import { type ModelingOutcome } from './pkEngine';

const ORAL_REQUEST = { profile: loadPresetProfile('1comp-oral'), flipFlop: false } as const;

describe('runModelingRequest', () => {
  it('returns the identifyModels result for a valid request', () => {
    const outcome = runModelingRequest(ORAL_REQUEST);

    expect(outcome).toEqual({
      ok: true,
      modeling: identifyModels(ORAL_REQUEST.profile, { flipFlop: false }),
    });
  });

  it('reports a thrown fitting error as a failed outcome instead of throwing', () => {
    const outcome = runModelingRequest(ORAL_REQUEST, () => {
      throw new Error('singular Jacobian');
    });

    expect(outcome).toEqual({ ok: false, message: 'singular Jacobian' });
  });
});

describe('createInProcessPkEngine', () => {
  it('delivers the outcome synchronously so UI tests keep their synchronous style', () => {
    const engine = createInProcessPkEngine();
    let received: ModelingOutcome | null = null;

    engine.identifyModels(ORAL_REQUEST, (outcome) => {
      received = outcome;
    });

    expect(received).toEqual(runModelingRequest(ORAL_REQUEST));
  });
});

describe('worker boundary contract', () => {
  it.each(PRESET_IDS)('request and outcome for preset %s survive structuredClone', (presetId) => {
    const request = { profile: loadPresetProfile(presetId), flipFlop: false };
    const outcome = runModelingRequest(request);

    // toStrictEqual also fails on class instances (structuredClone drops their prototype).
    expect(structuredClone(request)).toStrictEqual(request);
    expect(structuredClone(outcome)).toStrictEqual(outcome);
  });
});

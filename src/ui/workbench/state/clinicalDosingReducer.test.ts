import { describe, expect, it } from 'vitest';
import {
  extractLinkedLinearParameters,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
} from '../../../pk';
import {
  clinicalDosingReducer,
  createInitialClinicalDosingState,
} from './clinicalDosingReducer';
import {
  selectActiveClinicalDosingView,
  selectEffectiveSourceMode,
} from '../clinicalDosing/clinicalDosingViewSelector';

describe('clinicalDosingReducer', () => {
  it('auto-selects standalone mode when no Concentration–Time Profile is loaded', () => {
    const state = createInitialClinicalDosingState();
    const linked = extractLinkedLinearParameters(null, null);

    expect(selectEffectiveSourceMode(state, linked)).toBe('standalone');
  });

  it('auto-selects linked mode when a fitted linear profile is available', () => {
    const state = createInitialClinicalDosingState();
    const profile = loadPresetProfile('1comp-iv-bolus');
    const candidate = selectActiveModelCandidate(identifyModels(profile), null);
    const linked = extractLinkedLinearParameters(profile, candidate);

    expect(selectEffectiveSourceMode(state, linked)).toBe('linked');
  });

  it('honors explicit user switch to standalone mode even when a fitted profile is loaded', () => {
    let state = createInitialClinicalDosingState();
    state = clinicalDosingReducer(state, { type: 'SET_SOURCE_PREFERENCE', source: 'standalone' });

    const profile = loadPresetProfile('1comp-iv-bolus');
    const candidate = selectActiveModelCandidate(identifyModels(profile), null);
    const linked = extractLinkedLinearParameters(profile, candidate);

    expect(selectEffectiveSourceMode(state, linked)).toBe('standalone');
  });

  it('resets cssRegimenStyle to intermittent when standalone route switches to extravascular', () => {
    let state = createInitialClinicalDosingState();
    state = clinicalDosingReducer(state, {
      type: 'SET_CSS_REGIMEN_STYLE',
      style: 'continuous-infusion',
    });
    expect(state.cssRegimenStyle).toBe('continuous-infusion');

    state = clinicalDosingReducer(state, {
      type: 'SET_STANDALONE_ROUTE',
      route: 'extravascular',
    });
    expect(state.cssRegimenStyle).toBe('intermittent');
  });

  it('computes Target Css solution and multi-dose simulation via selectActiveClinicalDosingView in standalone mode', () => {
    let state = createInitialClinicalDosingState();
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'standaloneClInput', value: '3.75' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'standaloneVdInput', value: '25' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'targetCssInput', value: '10' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'cssIntervalInput', value: '8' });

    const view = selectActiveClinicalDosingView(state, extractLinkedLinearParameters(null, null));

    expect(view.effectiveSource).toBe('standalone');
    expect(view.activeParams).not.toBeNull();
    expect(view.cssSolution?.status).toBe('ok');
    expect(view.cssSolution?.maintenanceDose?.display).toBeCloseTo(300, 4);
    expect(view.simulation).not.toBeNull();
    expect(view.simulation!.points.length).toBeGreaterThan(20);
  });

  it('computes Dose Adjustment transition simulation converging to C_target using patient implied clearance', () => {
    let state = createInitialClinicalDosingState();
    state = clinicalDosingReducer(state, { type: 'SET_MODE', mode: 'dose-adjustment' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'standaloneClInput', value: '3.0' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'standaloneVdInput', value: '35' });
    state = clinicalDosingReducer(state, {
      type: 'SET_ADJUSTMENT_REGIMEN_STYLE',
      style: 'continuous-infusion',
    });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'currentDoseInput', value: '25' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'observedCssInput', value: '10' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'adjustTargetCssInput', value: '15' });

    const view = selectActiveClinicalDosingView(state, extractLinkedLinearParameters(null, null));

    expect(view.adjustmentSolution?.status).toBe('ok');
    expect(view.adjustmentSolution?.formattedSignedDelta).toBe('+12.5 mg/h');
    expect(view.simulation).not.toBeNull();
    expect(view.simulation!.steadyStateAvgDisplay).toBeCloseTo(15, 4);
    const lastPt = view.simulation!.points[view.simulation!.points.length - 1]!;
    expect(lastPt.concentrationDisplay).toBeCloseTo(15, 0);
  });

  it('surfaces a validation error instead of falling back to defaults when optional override text is malformed', () => {
    let state = createInitialClinicalDosingState();
    state = clinicalDosingReducer(state, { type: 'SET_STANDALONE_ROUTE', route: 'extravascular' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'standaloneClInput', value: '3' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'standaloneVdInput', value: '35' });
    state = clinicalDosingReducer(state, {
      type: 'SET_FIELD',
      field: 'standaloneBioavailabilityInput',
      value: 'abc',
    });

    const view = selectActiveClinicalDosingView(state, extractLinkedLinearParameters(null, null));
    expect(view.standaloneResolution?.valid).toBe(false);
    expect(view.standaloneResolution?.errors.some((e) => /bioavailability/i.test(e))).toBe(true);
  });

  it('reports hasResults as false when Target Css,avg is blank even with linked parameters', () => {
    const state = createInitialClinicalDosingState();
    const profile = loadPresetProfile('2comp-iv-bolus');
    const candidate = selectActiveModelCandidate(identifyModels(profile), null);
    const linked = extractLinkedLinearParameters(profile, candidate);

    const view = selectActiveClinicalDosingView(state, linked);
    expect(view.hasResults).toBe(false);
  });

  it('reports hasResults as true when Peak & Trough produces an infeasible window notice', () => {
    let state = createInitialClinicalDosingState();
    state = clinicalDosingReducer(state, { type: 'SET_MODE', mode: 'peak-trough' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'targetPeakInput', value: '5' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'targetTroughInput', value: '20' });
    const profile = loadPresetProfile('1comp-iv-bolus');
    const candidate = selectActiveModelCandidate(identifyModels(profile), null);
    const linked = extractLinkedLinearParameters(profile, candidate);

    const view = selectActiveClinicalDosingView(state, linked);
    expect(view.peakTroughSolution?.status).toBe('infeasible');
    expect(view.hasResults).toBe(true);
  });
});

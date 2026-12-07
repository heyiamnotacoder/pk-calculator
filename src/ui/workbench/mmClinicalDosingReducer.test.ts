import { describe, expect, it } from 'vitest';
import {
  extractLinkedMichaelisMentenParameters,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
} from '../../pk';
import {
  clinicalDosingReducer,
  createInitialClinicalDosingState,
} from './clinicalDosingReducer';
import {
  selectActiveMmClinicalDosingView,
  selectEffectiveMmSourceMode,
} from './mmClinicalDosingViewSelector';

describe('MM clinicalDosingReducer & mmClinicalDosingViewSelector', () => {
  it('auto-selects linked MM source when a fitted Non-Linear Elimination profile is active', () => {
    const state = createInitialClinicalDosingState();
    const profile = loadPresetProfile('1comp-michaelis-menten');
    const candidate = selectActiveModelCandidate(identifyModels(profile), null);
    const linked = extractLinkedMichaelisMentenParameters(profile, candidate);

    expect(selectEffectiveMmSourceMode(state, linked)).toBe('linked');
  });

  it('auto-selects standalone MM source when the active profile is linear or absent', () => {
    const state = createInitialClinicalDosingState();
    const linearProfile = loadPresetProfile('1comp-iv-bolus');
    const linearCandidate = selectActiveModelCandidate(identifyModels(linearProfile), null);
    const linkedLinear = extractLinkedMichaelisMentenParameters(linearProfile, linearCandidate);

    expect(selectEffectiveMmSourceMode(state, linkedLinear)).toBe('standalone');
    expect(
      selectEffectiveMmSourceMode(state, extractLinkedMichaelisMentenParameters(null, null)),
    ).toBe('standalone');
  });

  it('computes 2-point Phenytoin solution and RK4 multi-dose simulation via selectActiveMmClinicalDosingView', () => {
    let state = createInitialClinicalDosingState();
    state = clinicalDosingReducer(state, { type: 'SET_MODE', mode: 'michaelis-menten' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmDose1Input', value: '300' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmCss1Input', value: '10' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmDose2Input', value: '400' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmCss2Input', value: '20' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmVdInput', value: '45' });
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmTargetCssInput', value: '15' });

    const view = selectActiveMmClinicalDosingView(
      state,
      extractLinkedMichaelisMentenParameters(null, null),
    );

    expect(view.effectiveSource).toBe('standalone');
    expect(view.activeParams?.vmaxBase).toBeCloseTo(25, 6);
    expect(view.activeParams?.kmBase).toBeCloseTo(10, 6);
    expect(view.solution?.status).toBe('ok');
    expect(view.solution?.requiredDailyDose?.display).toBeCloseTo(360, 4);
    expect(view.solution?.formattedSignedDelta).toBe('-40 mg/day');
    expect(view.simulation).not.toBeNull();
    expect(view.simulation!.points.length).toBeGreaterThan(30);
    expect(view.simulation!.targetOverlay.bandLowDisplay).toBeCloseTo(12, 4);
    expect(view.simulation!.targetOverlay.bandHighDisplay).toBeCloseTo(18, 4);
  });

  it('resets mmRegimenStyle to intermittent when standalone MM route switches to extravascular', () => {
    let state = createInitialClinicalDosingState();
    state = clinicalDosingReducer(state, { type: 'SET_MM_ROUTE', route: 'iv-bolus' });
    state = clinicalDosingReducer(state, {
      type: 'SET_MM_REGIMEN_STYLE',
      style: 'continuous-infusion',
    });
    expect(state.mmRegimenStyle).toBe('continuous-infusion');

    state = clinicalDosingReducer(state, { type: 'SET_MM_ROUTE', route: 'extravascular' });
    expect(state.mmRegimenStyle).toBe('intermittent');
  });

  it('surfaces a validation error when linked salt factor text is malformed', () => {
    let state = createInitialClinicalDosingState();
    state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmSaltFactorInput', value: '1.5' });

    const profile = loadPresetProfile('1comp-michaelis-menten');
    const candidate = selectActiveModelCandidate(identifyModels(profile), null);
    const linked = extractLinkedMichaelisMentenParameters(profile, candidate);
    const view = selectActiveMmClinicalDosingView(state, linked);

    expect(view.linkedSaltError).toMatch(/salt factor/i);
    expect(view.activeParams).toBeNull();
  });
});

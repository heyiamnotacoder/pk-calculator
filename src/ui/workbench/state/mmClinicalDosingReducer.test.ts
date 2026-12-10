import { describe, expect, it } from 'vitest';
import {
  extractLinkedMichaelisMentenParameters,
  identifyModels,
  loadPresetProfile,
  selectActiveModelCandidate,
} from '../../../pk';
import {
  clinicalDosingReducer,
  createInitialClinicalDosingState,
} from './clinicalDosingReducer';
import {
  selectActiveMmClinicalDosingView,
  selectEffectiveMmSourceMode,
} from '../clinicalDosing/mmClinicalDosingViewSelector';
import { createInitialWorkbenchState, workbenchReducer } from './workbenchReducer';

function buildTwoPointPhenytoinState() {
  let state = createInitialClinicalDosingState();
  state = clinicalDosingReducer(state, { type: 'SET_MODE', mode: 'michaelis-menten' });
  state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmDose1Input', value: '300' });
  state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmCss1Input', value: '10' });
  state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmDose2Input', value: '400' });
  state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmCss2Input', value: '20' });
  state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmVdInput', value: '45' });
  state = clinicalDosingReducer(state, { type: 'SET_FIELD', field: 'mmTargetCssInput', value: '15' });
  return state;
}

describe('MM clinicalDosingReducer & mmClinicalDosingViewSelector', () => {
  it('auto-selects linked MM source when a fitted Non-Linear Elimination profile is active', () => {
    const state = createInitialClinicalDosingState();
    const profile = loadPresetProfile('1comp-michaelis-menten');
    const candidate = selectActiveModelCandidate(identifyModels(profile), null);
    const linked = extractLinkedMichaelisMentenParameters(profile, candidate);

    expect(selectEffectiveMmSourceMode(state, linked)).toBe('linked');
  });

  it('auto-selects standalone MM source when the active profile uses linear elimination', () => {
    const state = createInitialClinicalDosingState();
    const linearProfile = loadPresetProfile('1comp-iv-bolus');
    const linearCandidate = selectActiveModelCandidate(identifyModels(linearProfile), null);
    const linkedLinear = extractLinkedMichaelisMentenParameters(linearProfile, linearCandidate);

    expect(selectEffectiveMmSourceMode(state, linkedLinear)).toBe('standalone');
  });

  it('auto-selects standalone MM source when no Concentration–Time Profile is loaded', () => {
    const state = createInitialClinicalDosingState();
    const linkedEmpty = extractLinkedMichaelisMentenParameters(null, null);

    expect(selectEffectiveMmSourceMode(state, linkedEmpty)).toBe('standalone');
  });

  it('derives 2-point Vmax and Km through selectActiveMmClinicalDosingView', () => {
    const view = selectActiveMmClinicalDosingView(
      buildTwoPointPhenytoinState(),
      extractLinkedMichaelisMentenParameters(null, null),
    );

    expect(view.effectiveSource).toBe('standalone');
    expect(view.activeParams?.vmaxBase).toBeCloseTo(25, 6);
    expect(view.activeParams?.kmBase).toBeCloseTo(10, 6);
  });

  it('solves target daily dose and signed delta through selectActiveMmClinicalDosingView', () => {
    const view = selectActiveMmClinicalDosingView(
      buildTwoPointPhenytoinState(),
      extractLinkedMichaelisMentenParameters(null, null),
    );

    expect(view.solution?.status).toBe('ok');
    expect(view.solution?.requiredDailyDose?.display).toBeCloseTo(360, 4);
    expect(view.solution?.formattedSignedDelta).toBe('-40 mg/day');
  });

  it('generates RK4 multi-dose simulation with default ±20% target band when Vd is supplied', () => {
    const view = selectActiveMmClinicalDosingView(
      buildTwoPointPhenytoinState(),
      extractLinkedMichaelisMentenParameters(null, null),
    );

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

  it('clears a stale standalone mmSourcePreference when selecting a new preset profile', () => {
    let wb = createInitialWorkbenchState(null);
    wb = workbenchReducer(wb, {
      type: 'CLINICAL_DOSING',
      action: { type: 'SET_MM_SOURCE_PREFERENCE', source: 'standalone' },
    });
    expect(wb.clinicalDosing.mmSourcePreference).toBe('standalone');

    wb = workbenchReducer(wb, { type: 'SELECT_PRESET', presetId: '1comp-michaelis-menten' });
    expect(wb.clinicalDosing.mmSourcePreference).toBeNull();
  });

  it('reports hasResults as false when target Css is blank even with linked Michaelis–Menten parameters', () => {
    const state = clinicalDosingReducer(createInitialClinicalDosingState(), {
      type: 'SET_MODE',
      mode: 'michaelis-menten',
    });
    const profile = loadPresetProfile('1comp-michaelis-menten');
    const candidate = selectActiveModelCandidate(identifyModels(profile), null);
    const linked = extractLinkedMichaelisMentenParameters(profile, candidate);

    const view = selectActiveMmClinicalDosingView(state, linked);
    expect(view.hasResults).toBe(false);
  });

  it('reports hasResults as true once Michaelis–Menten parameters and target Css yield a solution', () => {
    const view = selectActiveMmClinicalDosingView(
      buildTwoPointPhenytoinState(),
      extractLinkedMichaelisMentenParameters(null, null),
    );
    expect(view.hasResults).toBe(true);
  });
});

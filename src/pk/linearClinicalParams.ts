import {
  type LinearDosingQuantity,
  type LinearDosingWarning,
  type LinkedLinearExtractionResult,
  type StandaloneLinearPkInput,
  type StandaloneParameterResolutionResult,
} from './clinicalDosingTypes';
import {
  getCandidateInfusionDurationBase,
  isCandidateMichaelisMenten,
  isThreeCompIvModelId,
  isTwoCompExtravascularModelId,
  type ModelCandidateResult,
} from './compartmentalTypes';
import {
  ADMINISTRATION_ROUTE_LABELS,
  resolveValidBioavailability,
  resolveValidInfusionDuration,
  type ConcentrationTimeProfile,
  type DerivedDisplayUnits,
} from './types';
import { getDerivedDisplayUnits, isWeightBasedDoseUnit } from './units';

export function isPositiveFinite(value: number | null | undefined): value is number {
  return value !== undefined && value !== null && Number.isFinite(value) && value > 0;
}

export function makeQuantity(
  base: number,
  display: number,
  unit: string,
): LinearDosingQuantity {
  return { base, display, unit };
}

export function toDoseRateQuantity(
  baseMgPerHour: number,
  displayUnits: DerivedDisplayUnits,
): LinearDosingQuantity {
  const timeFactorToHours = displayUnits.time.toBase(1);
  return {
    base: baseMgPerHour,
    display: displayUnits.dose.fromBase(baseMgPerHour * timeFactorToHours),
    unit: `${displayUnits.dose.label}/${displayUnits.time.label}`,
  };
}

export function fromDisplayDoseRate(
  displayRate: number,
  displayUnits: DerivedDisplayUnits,
): number {
  const timeFactorToHours = displayUnits.time.toBase(1);
  return displayUnits.dose.toBase(displayRate) / timeFactorToHours;
}

export function toDailyDoseQuantity(
  baseMgPerHour: number,
  displayUnits: DerivedDisplayUnits,
): LinearDosingQuantity {
  return {
    base: baseMgPerHour * 24,
    display: displayUnits.dose.fromBase(baseMgPerHour * 24),
    unit: `${displayUnits.dose.label}/day`,
  };
}

/**
 * Extract resolved linear PK parameters from the active fitted Concentration–Time Profile
 * and its selected/recommended Structural Model candidate.
 */
export function extractLinkedLinearParameters(
  profile: ConcentrationTimeProfile | null,
  activeCandidate: ModelCandidateResult | null,
): LinkedLinearExtractionResult {
  if (!profile) {
    return {
      status: 'no-profile',
      params: null,
      message: 'No Concentration–Time Profile is loaded. Switch to Standalone mode or load a profile.',
      sourceModelId: null,
      sourceModelLabel: null,
    };
  }

  if (!activeCandidate || activeCandidate.status !== 'fitted' || !activeCandidate.parameters) {
    return {
      status: 'unfitted',
      params: null,
      message:
        'Active Concentration–Time Profile does not yet have a fitted linear Structural Model. Complete the Input & Dose stage or switch to Standalone mode.',
      sourceModelId: activeCandidate?.modelId ?? null,
      sourceModelLabel: activeCandidate?.shortLabel ?? null,
    };
  }

  if (isCandidateMichaelisMenten(activeCandidate)) {
    return {
      status: 'non-linear-profile',
      params: null,
      message:
        'Active fitted Structural Model exhibits Non-Linear Elimination (Michaelis–Menten kinetics). Linear proportionality does not apply because clearance changes with concentration. Switch to Michaelis–Menten (Non-Linear) Target-to-Dose mode for this profile, or switch to Standalone mode for a linear drug.',
      sourceModelId: activeCandidate.modelId,
      sourceModelLabel: activeCandidate.label,
    };
  }

  const clBase = activeCandidate.parameters.cl.base;
  const vdBase = activeCandidate.parameters.vd.base;
  if (!isPositiveFinite(clBase) || !isPositiveFinite(vdBase)) {
    return {
      status: 'unfitted',
      params: null,
      message: 'Fitted model did not yield positive finite CL and Vd estimates.',
      sourceModelId: activeCandidate.modelId,
      sourceModelLabel: activeCandidate.label,
    };
  }

  const keBase = clBase / vdBase;
  const tHalfBase = Math.LN2 / keBase;
  const apparentParameters = activeCandidate.apparentParameters;
  const primaryDose = profile.dosingEvents[0];
  const explicitF = resolveValidBioavailability(primaryDose?.bioavailability);
  const bioavailability =
    activeCandidate.route === 'extravascular' && !apparentParameters && explicitF !== null
      ? explicitF
      : 1;

  const kaBase =
    activeCandidate.route === 'extravascular' && isPositiveFinite(activeCandidate.parameters.ka.base)
      ? activeCandidate.parameters.ka.base
      : null;

  const infusionDurationBase =
    activeCandidate.route === 'iv-infusion'
      ? getCandidateInfusionDurationBase(activeCandidate)
      : null;

  const approximatedFromTwoComp =
    activeCandidate.modelId === '2comp-iv-bolus' ||
    activeCandidate.modelId === '2comp-iv-infusion' ||
    isTwoCompExtravascularModelId(activeCandidate.modelId);
  const approximatedFromThreeComp = isThreeCompIvModelId(activeCandidate.modelId);
  const approximatedFromMultiComp = approximatedFromTwoComp || approximatedFromThreeComp;

  const notes: LinearDosingWarning[] = [];
  if (apparentParameters) {
    notes.push({
      code: 'APPARENT_PARAMETERS',
      severity: 'info',
      message:
        'Linked from Apparent Parameters (CL/F and Vd/F) because bioavailability F was not supplied. Extravascular doses are exact for the same formulation; enter F in Plot & Model ID to convert to true CL and Vd.',
    });
  }
  if (approximatedFromTwoComp) {
    notes.push({
      code: 'TWO_COMP_APPROXIMATION',
      severity: 'info',
      message:
        'Linked from a 2-Compartment Structural Model. Target-to-Dose calculations use systemic CL with terminal volume (Vd,β) and terminal half-life (t½,β) under a 1-compartment linear dosing approximation.',
    });
  }
  if (approximatedFromThreeComp) {
    notes.push({
      code: 'THREE_COMP_APPROXIMATION',
      severity: 'info',
      message:
        'Linked from a 3-Compartment Structural Model. Target-to-Dose calculations use systemic CL with terminal volume (Vd,γ) and terminal half-life (t½,γ) under a 1-compartment linear dosing approximation.',
    });
  }

  const displayUnits = getDerivedDisplayUnits(profile.units, {
    bodyWeightKg: profile.bodyWeightKg,
    molecularWeightGPerMol: profile.molecularWeightGPerMol ?? null,
  });

  return {
    status: 'ready',
    params: {
      source: 'linked',
      sourceLabel: `${profile.subjectId} · ${activeCandidate.shortLabel}`,
      sourceModelId: activeCandidate.modelId,
      route: activeCandidate.route,
      units: profile.units,
      bodyWeightKg: profile.bodyWeightKg,
      molecularWeightGPerMol: profile.molecularWeightGPerMol ?? null,
      displayUnits,
      apparentParameters,
      clBase,
      vdBase,
      keBase,
      tHalfBase,
      bioavailability,
      kaBase,
      infusionDurationBase,
      approximatedFromTwoComp,
      approximatedFromMultiComp,
      notes,
    },
    message: null,
    sourceModelId: activeCandidate.modelId,
    sourceModelLabel: activeCandidate.label,
  };
}

/**
 * Resolve manually entered standalone linear PK parameters across any of the four
 * supported parameterizations (CL & Vd, ke & Vd, t1/2 & Vd, CL & t1/2).
 */
export function resolveStandaloneLinearParameters(
  input: StandaloneLinearPkInput,
): StandaloneParameterResolutionResult {
  const errors: string[] = [];
  const bodyWeightKg = input.bodyWeightKg ?? null;
  const molecularWeightGPerMol = input.molecularWeightGPerMol ?? null;

  if (isWeightBasedDoseUnit(input.units.dose) && !isPositiveFinite(bodyWeightKg)) {
    errors.push(`A positive Body Weight (kg) is required when dose units are ${input.units.dose}.`);
  }

  if (errors.length > 0) {
    return { valid: false, params: null, errors };
  }

  const displayUnits = getDerivedDisplayUnits(input.units, {
    bodyWeightKg,
    molecularWeightGPerMol,
  });

  let clBase: number | null = null;
  let vdBase: number | null = null;
  let keBase: number | null = null;
  let tHalfBase: number | null = null;

  switch (input.paramMode) {
    case 'cl-vd': {
      if (!isPositiveFinite(input.clDisplay)) {
        errors.push(`Enter a positive Clearance CL (${displayUnits.clearance.label}).`);
      }
      if (!isPositiveFinite(input.vdDisplay)) {
        errors.push(`Enter a positive Volume of Distribution Vd (${displayUnits.volume.label}).`);
      }
      if (isPositiveFinite(input.clDisplay) && isPositiveFinite(input.vdDisplay)) {
        clBase = displayUnits.clearance.toBase(input.clDisplay);
        vdBase = displayUnits.volume.toBase(input.vdDisplay);
        keBase = clBase / vdBase;
        tHalfBase = Math.LN2 / keBase;
      }
      break;
    }
    case 'ke-vd': {
      if (!isPositiveFinite(input.keDisplay)) {
        errors.push(
          `Enter a positive Elimination Rate Constant ke (${displayUnits.rateConstant.label}).`,
        );
      }
      if (!isPositiveFinite(input.vdDisplay)) {
        errors.push(`Enter a positive Volume of Distribution Vd (${displayUnits.volume.label}).`);
      }
      if (isPositiveFinite(input.keDisplay) && isPositiveFinite(input.vdDisplay)) {
        keBase = displayUnits.rateConstant.toBase(input.keDisplay);
        vdBase = displayUnits.volume.toBase(input.vdDisplay);
        clBase = keBase * vdBase;
        tHalfBase = Math.LN2 / keBase;
      }
      break;
    }
    case 'thalf-vd': {
      if (!isPositiveFinite(input.tHalfDisplay)) {
        errors.push(`Enter a positive Elimination Half-Life t½ (${displayUnits.halfLife.label}).`);
      }
      if (!isPositiveFinite(input.vdDisplay)) {
        errors.push(`Enter a positive Volume of Distribution Vd (${displayUnits.volume.label}).`);
      }
      if (isPositiveFinite(input.tHalfDisplay) && isPositiveFinite(input.vdDisplay)) {
        tHalfBase = displayUnits.halfLife.toBase(input.tHalfDisplay);
        keBase = Math.LN2 / tHalfBase;
        vdBase = displayUnits.volume.toBase(input.vdDisplay);
        clBase = keBase * vdBase;
      }
      break;
    }
    case 'cl-thalf': {
      if (!isPositiveFinite(input.clDisplay)) {
        errors.push(`Enter a positive Clearance CL (${displayUnits.clearance.label}).`);
      }
      if (!isPositiveFinite(input.tHalfDisplay)) {
        errors.push(`Enter a positive Elimination Half-Life t½ (${displayUnits.halfLife.label}).`);
      }
      if (isPositiveFinite(input.clDisplay) && isPositiveFinite(input.tHalfDisplay)) {
        clBase = displayUnits.clearance.toBase(input.clDisplay);
        tHalfBase = displayUnits.halfLife.toBase(input.tHalfDisplay);
        keBase = Math.LN2 / tHalfBase;
        vdBase = clBase / keBase;
      }
      break;
    }
  }

  let bioavailability = 1;
  if (input.route === 'extravascular') {
    if (input.bioavailability !== undefined && input.bioavailability !== null) {
      const validF = resolveValidBioavailability(input.bioavailability);
      if (validF === null) {
        errors.push('Bioavailability F must be strictly greater than 0 and at most 1.');
      } else {
        bioavailability = validF;
      }
    }
  }

  let infusionDurationBase: number | null = null;
  if (
    input.route === 'iv-infusion' &&
    input.infusionDurationDisplay !== undefined &&
    input.infusionDurationDisplay !== null
  ) {
    const validTinf = resolveValidInfusionDuration(input.infusionDurationDisplay);
    if (validTinf === null) {
      errors.push(`Infusion duration T_inf must be positive (${displayUnits.time.label}).`);
    } else {
      infusionDurationBase = displayUnits.time.toBase(validTinf);
    }
  }

  let kaBase: number | null = null;
  if (
    input.route === 'extravascular' &&
    input.kaDisplay !== undefined &&
    input.kaDisplay !== null
  ) {
    if (!isPositiveFinite(input.kaDisplay)) {
      errors.push(
        `Absorption rate constant ka must be positive (${displayUnits.rateConstant.label}).`,
      );
    } else {
      kaBase = displayUnits.rateConstant.toBase(input.kaDisplay);
    }
  }

  if (
    errors.length > 0 ||
    clBase === null ||
    vdBase === null ||
    keBase === null ||
    tHalfBase === null
  ) {
    return { valid: false, params: null, errors };
  }

  return {
    valid: true,
    params: {
      source: 'standalone',
      sourceLabel: `Standalone · ${ADMINISTRATION_ROUTE_LABELS[input.route]}`,
      sourceModelId: null,
      route: input.route,
      units: input.units,
      bodyWeightKg,
      molecularWeightGPerMol,
      displayUnits,
      apparentParameters: false,
      clBase,
      vdBase,
      keBase,
      tHalfBase,
      bioavailability,
      kaBase,
      infusionDurationBase,
      approximatedFromTwoComp: false,
      approximatedFromMultiComp: false,
      notes: [],
    },
    errors: [],
  };
}

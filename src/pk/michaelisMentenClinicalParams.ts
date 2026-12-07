import {
  getCandidateInfusionDurationBase,
  isCandidateMichaelisMenten,
  type ModelCandidateResult,
} from './compartmentalTypes';
import { isPositiveFinite } from './linearClinicalParams';
import {
  type LinkedMmExtractionResult,
  type MmDosingWarning,
  type MmManualInput,
  type MmParameterResolutionResult,
} from './michaelisMentenDosingTypes';
import {
  ADMINISTRATION_ROUTE_LABELS,
  resolveValidBioavailability,
  resolveValidInfusionDuration,
  type AdministrationRoute,
  type ConcentrationTimeProfile,
  type DerivedDisplayUnits,
} from './types';
import { getDerivedDisplayUnits, isWeightBasedDoseUnit } from './units';

/** Validate salt factor S in (0, 1]. Returns null when missing or out of bounds. */
export function resolveValidSaltFactor(value: number | null | undefined): number | null {
  return resolveValidBioavailability(value ?? undefined);
}

export interface SharedStandaloneMmFields {
  readonly route: AdministrationRoute;
  readonly displayUnits: DerivedDisplayUnits;
  readonly saltFactor?: number | null;
  readonly bioavailability?: number | null;
  readonly vdDisplay?: number | null;
  readonly kaDisplay?: number | null;
  readonly infusionDurationDisplay?: number | null;
}

export interface ResolvedSharedMmFields {
  readonly saltFactor: number;
  readonly bioavailability: number;
  readonly vdBase: number | null;
  readonly kaBase: number | null;
  readonly infusionDurationBase: number | null;
}

export function resolveSharedStandaloneMmFields(
  input: SharedStandaloneMmFields,
  errors: string[],
): ResolvedSharedMmFields {
  const { route, displayUnits } = input;

  let saltFactor = 1;
  if (input.saltFactor !== undefined && input.saltFactor !== null) {
    const validS = resolveValidSaltFactor(input.saltFactor);
    if (validS === null) {
      errors.push(
        'Salt factor S must be strictly greater than 0 and at most 1 (e.g., 0.92 for sodium phenytoin).',
      );
    } else {
      saltFactor = validS;
    }
  }

  let bioavailability = 1;
  if (route === 'extravascular' && input.bioavailability !== undefined && input.bioavailability !== null) {
    const validF = resolveValidBioavailability(input.bioavailability);
    if (validF === null) {
      errors.push('Bioavailability F must be strictly greater than 0 and at most 1.');
    } else {
      bioavailability = validF;
    }
  }

  let vdBase: number | null = null;
  if (input.vdDisplay !== undefined && input.vdDisplay !== null) {
    if (!isPositiveFinite(input.vdDisplay)) {
      errors.push(`Volume of Distribution Vd must be positive (${displayUnits.volume.label}).`);
    } else {
      vdBase = displayUnits.volume.toBase(input.vdDisplay);
    }
  }

  let kaBase: number | null = null;
  if (route === 'extravascular' && input.kaDisplay !== undefined && input.kaDisplay !== null) {
    if (!isPositiveFinite(input.kaDisplay)) {
      errors.push(
        `Absorption rate constant ka must be positive (${displayUnits.rateConstant.label}).`,
      );
    } else {
      kaBase = displayUnits.rateConstant.toBase(input.kaDisplay);
    }
  }

  let infusionDurationBase: number | null = null;
  if (
    route === 'iv-infusion' &&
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

  return { saltFactor, bioavailability, vdBase, kaBase, infusionDurationBase };
}

/**
 * Extract resolved Michaelis–Menten PK parameters (Vmax, Km, Vd) from the active fitted
 * Concentration–Time Profile and its selected/recommended Structural Model candidate.
 */
export function extractLinkedMichaelisMentenParameters(
  profile: ConcentrationTimeProfile | null,
  activeCandidate: ModelCandidateResult | null,
  options?: { readonly saltFactor?: number | null },
): LinkedMmExtractionResult {
  if (!profile) {
    return {
      status: 'no-profile',
      params: null,
      message:
        'No Concentration–Time Profile is loaded. Use Standalone mode (2-Point Estimator or Manual Vmax/Km) or load a Non-Linear Elimination profile.',
      sourceModelId: null,
      sourceModelLabel: null,
    };
  }

  if (!activeCandidate || activeCandidate.status !== 'fitted' || !activeCandidate.parameters) {
    return {
      status: 'unfitted',
      params: null,
      message:
        'Active Concentration–Time Profile does not yet have a fitted Structural Model. Complete the Input & Dose stage or switch to Standalone mode.',
      sourceModelId: activeCandidate?.modelId ?? null,
      sourceModelLabel: activeCandidate?.shortLabel ?? null,
    };
  }

  if (!isCandidateMichaelisMenten(activeCandidate)) {
    return {
      status: 'linear-profile',
      params: null,
      message: `Active fitted Structural Model (${activeCandidate.label}) uses linear first-order elimination rather than Non-Linear Elimination. Switch to Standalone mode for 2-Point or Manual Michaelis–Menten dosing, or use a linear Target-to-Dose tab.`,
      sourceModelId: activeCandidate.modelId,
      sourceModelLabel: activeCandidate.label,
    };
  }

  const vmaxBase = activeCandidate.parameters.vmax.base;
  const kmBase = activeCandidate.parameters.km.base;
  const vdBase = activeCandidate.parameters.vd.base;

  if (!isPositiveFinite(vmaxBase) || !isPositiveFinite(kmBase)) {
    return {
      status: 'unfitted',
      params: null,
      message: 'Fitted Michaelis–Menten model did not yield positive finite Vmax and Km estimates.',
      sourceModelId: activeCandidate.modelId,
      sourceModelLabel: activeCandidate.label,
    };
  }

  const apparentParameters = activeCandidate.apparentParameters;
  const primaryDose = profile.dosingEvents[0];
  const explicitF = resolveValidBioavailability(primaryDose?.bioavailability);
  const bioavailability =
    activeCandidate.route === 'extravascular' && !apparentParameters && explicitF !== null
      ? explicitF
      : 1;

  const saltFactor =
    options?.saltFactor !== undefined && options.saltFactor !== null
      ? (resolveValidSaltFactor(options.saltFactor) ?? 1)
      : 1;

  const kaBase =
    activeCandidate.route === 'extravascular' && isPositiveFinite(activeCandidate.parameters.ka.base)
      ? activeCandidate.parameters.ka.base
      : null;

  const infusionDurationBase =
    activeCandidate.route === 'iv-infusion'
      ? getCandidateInfusionDurationBase(activeCandidate)
      : null;

  const notes: MmDosingWarning[] = [];
  if (apparentParameters) {
    notes.push({
      code: 'APPARENT_PARAMETERS',
      severity: 'info',
      message:
        'Linked from Apparent Parameters (Vmax/F and Vd/F) because bioavailability F was not supplied. Extravascular doses are exact for the same formulation; enter F in Plot & Model ID to convert to true Vmax and Vd.',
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
      estimationMethod: 'linked-curve',
      route: activeCandidate.route,
      units: profile.units,
      bodyWeightKg: profile.bodyWeightKg,
      molecularWeightGPerMol: profile.molecularWeightGPerMol ?? null,
      displayUnits,
      apparentParameters,
      vmaxBase,
      kmBase,
      vdBase: isPositiveFinite(vdBase) ? vdBase : null,
      saltFactor,
      bioavailability,
      kaBase,
      infusionDurationBase,
      referencePairs: null,
      notes,
    },
    message: null,
    sourceModelId: activeCandidate.modelId,
    sourceModelLabel: activeCandidate.label,
  };
}

/**
 * Resolve manually entered standalone Michaelis–Menten parameters (Vmax, Km, optional Vd).
 */
export function resolveStandaloneManualMmParameters(
  input: MmManualInput,
): MmParameterResolutionResult {
  const errors: string[] = [];
  const bodyWeightKg = input.bodyWeightKg ?? null;
  const molecularWeightGPerMol = input.molecularWeightGPerMol ?? null;

  if (isWeightBasedDoseUnit(input.units.dose) && !isPositiveFinite(bodyWeightKg)) {
    errors.push(`A positive Body Weight (kg) is required when dose units are ${input.units.dose}.`);
    return { valid: false, params: null, errors };
  }

  const displayUnits = getDerivedDisplayUnits(input.units, {
    bodyWeightKg,
    molecularWeightGPerMol,
  });

  const shared = resolveSharedStandaloneMmFields(
    {
      route: input.route,
      displayUnits,
      saltFactor: input.saltFactor,
      bioavailability: input.bioavailability,
      vdDisplay: input.vdDisplay,
      kaDisplay: input.kaDisplay,
      infusionDurationDisplay: input.infusionDurationDisplay,
    },
    errors,
  );

  const vmaxUnitLabel =
    input.vmaxPeriod === 'day' ? `${displayUnits.dose.label}/day` : displayUnits.vmax.label;

  if (!isPositiveFinite(input.vmaxDisplay)) {
    errors.push(`Enter a positive Maximum Elimination Rate Vmax (${vmaxUnitLabel}).`);
  }
  if (!isPositiveFinite(input.kmDisplay)) {
    errors.push(`Enter a positive Michaelis Constant Km (${displayUnits.concentration.label}).`);
  }

  if (errors.length > 0) {
    return { valid: false, params: null, errors };
  }

  const vmaxBase =
    input.vmaxPeriod === 'day'
      ? displayUnits.dose.toBase(input.vmaxDisplay!) / 24
      : displayUnits.vmax.toBase(input.vmaxDisplay!);
  const kmBase = displayUnits.concentration.toBase(input.kmDisplay!);

  return {
    valid: true,
    params: {
      source: 'standalone',
      sourceLabel: `Standalone MM · ${ADMINISTRATION_ROUTE_LABELS[input.route]}`,
      sourceModelId: null,
      estimationMethod: 'manual',
      route: input.route,
      units: input.units,
      bodyWeightKg,
      molecularWeightGPerMol,
      displayUnits,
      apparentParameters: false,
      vmaxBase,
      kmBase,
      vdBase: shared.vdBase,
      saltFactor: shared.saltFactor,
      bioavailability: shared.bioavailability,
      kaBase: shared.kaBase,
      infusionDurationBase: shared.infusionDurationBase,
      referencePairs: null,
      notes: [],
    },
    errors: [],
  };
}

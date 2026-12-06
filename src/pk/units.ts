import {
  CONCENTRATION_UNITS,
  DOSE_UNITS,
  TIME_UNITS,
  type CanonicalConcentrationUnit,
  type ConcentrationDimension,
  type ConcentrationUnit,
  type DerivedDisplayUnits,
  type DoseUnit,
  type ProfileUnits,
  type TimeUnit,
} from './types';

export { CONCENTRATION_UNITS, DOSE_UNITS, TIME_UNITS };

const TIME_TO_HOURS: Readonly<Record<TimeUnit, number>> = {
  min: 1 / 60,
  h: 1,
  day: 24,
};

const MASS_CONCENTRATION_TO_MG_PER_L: Readonly<
  Record<Exclude<ConcentrationUnit, 'nmol/L'>, number>
> = {
  'ng/mL': 1e-3,
  'µg/L': 1e-3,
  'µg/mL': 1,
  'mg/L': 1,
};

const FIXED_DOSE_TO_MG: Readonly<Record<Exclude<DoseUnit, 'mg/kg' | 'µg/kg'>, number>> = {
  µg: 1e-3,
  mg: 1,
  g: 1000,
};

function assertFiniteNumber(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number.`);
  }
}

export function isTimeUnit(value: unknown): value is TimeUnit {
  return typeof value === 'string' && (TIME_UNITS as readonly string[]).includes(value);
}

export function isConcentrationUnit(value: unknown): value is ConcentrationUnit {
  return typeof value === 'string' && (CONCENTRATION_UNITS as readonly string[]).includes(value);
}

export function isDoseUnit(value: unknown): value is DoseUnit {
  return typeof value === 'string' && (DOSE_UNITS as readonly string[]).includes(value);
}

export function isWeightBasedDoseUnit(unit: DoseUnit): boolean {
  return unit === 'mg/kg' || unit === 'µg/kg';
}

export function normalizeTimeToHours(value: number, unit: TimeUnit): number {
  assertFiniteNumber(value, 'Time');
  return value * TIME_TO_HOURS[unit];
}

export function fromHoursToTimeUnit(hours: number, unit: TimeUnit): number {
  assertFiniteNumber(hours, 'Time (hours)');
  return hours / TIME_TO_HOURS[unit];
}

export function convertTime(value: number, from: TimeUnit, to: TimeUnit): number {
  if (from === to) {
    assertFiniteNumber(value, 'Time');
    return value;
  }
  return fromHoursToTimeUnit(normalizeTimeToHours(value, from), to);
}

export function getConcentrationDimension(unit: ConcentrationUnit): ConcentrationDimension {
  return unit === 'nmol/L' ? 'molar' : 'mass-per-volume';
}

function hasPositiveMolecularWeight(molecularWeightGPerMol?: number | null): molecularWeightGPerMol is number {
  return (
    molecularWeightGPerMol !== undefined &&
    molecularWeightGPerMol !== null &&
    Number.isFinite(molecularWeightGPerMol) &&
    molecularWeightGPerMol > 0
  );
}

function assertPositiveMolecularWeight(molecularWeightGPerMol?: number | null): number {
  if (!hasPositiveMolecularWeight(molecularWeightGPerMol)) {
    throw new Error(
      'A positive molecular weight (g/mol) is required to convert between molar (nmol/L) and mass concentration units.',
    );
  }
  return molecularWeightGPerMol;
}

export function normalizeConcentration(
  value: number,
  unit: ConcentrationUnit,
  molecularWeightGPerMol?: number | null,
): { readonly value: number; readonly unit: CanonicalConcentrationUnit } {
  assertFiniteNumber(value, 'Concentration');

  if (unit === 'nmol/L') {
    if (hasPositiveMolecularWeight(molecularWeightGPerMol)) {
      // 1 nmol/L = 1e-9 mol/L * MW (g/mol) = MW * 1e-9 g/L = MW * 1e-6 mg/L
      return { value: value * molecularWeightGPerMol * 1e-6, unit: 'mg/L' };
    }
    return { value, unit: 'nmol/L' };
  }

  return {
    value: value * MASS_CONCENTRATION_TO_MG_PER_L[unit],
    unit: 'mg/L',
  };
}

export function convertConcentration(
  value: number,
  from: ConcentrationUnit,
  to: ConcentrationUnit,
  molecularWeightGPerMol?: number | null,
): number {
  assertFiniteNumber(value, 'Concentration');
  if (from === to) {
    return value;
  }

  const fromMolar = from === 'nmol/L';
  const toMolar = to === 'nmol/L';

  if (fromMolar && !toMolar) {
    const mw = assertPositiveMolecularWeight(molecularWeightGPerMol);
    const mgPerL = value * mw * 1e-6;
    return mgPerL / MASS_CONCENTRATION_TO_MG_PER_L[to];
  }

  if (!fromMolar && toMolar) {
    const mw = assertPositiveMolecularWeight(molecularWeightGPerMol);
    const mgPerL = value * MASS_CONCENTRATION_TO_MG_PER_L[from];
    return mgPerL / (mw * 1e-6);
  }

  // Both are mass-per-volume units
  const mgPerL =
    value * MASS_CONCENTRATION_TO_MG_PER_L[from as Exclude<ConcentrationUnit, 'nmol/L'>];
  return mgPerL / MASS_CONCENTRATION_TO_MG_PER_L[to as Exclude<ConcentrationUnit, 'nmol/L'>];
}

function assertPositiveBodyWeight(bodyWeightKg?: number | null): number {
  if (
    bodyWeightKg === undefined ||
    bodyWeightKg === null ||
    !Number.isFinite(bodyWeightKg) ||
    bodyWeightKg <= 0
  ) {
    throw new Error('A positive Body Weight (kg) is required for weight-based dose units.');
  }
  return bodyWeightKg;
}

export function normalizeDoseToMg(
  amount: number,
  unit: DoseUnit,
  bodyWeightKg?: number | null,
): number {
  assertFiniteNumber(amount, 'Dose');
  if (unit === 'mg/kg') {
    return amount * assertPositiveBodyWeight(bodyWeightKg);
  }
  if (unit === 'µg/kg') {
    return amount * assertPositiveBodyWeight(bodyWeightKg) * 1e-3;
  }
  return amount * FIXED_DOSE_TO_MG[unit];
}

export function fromMgToDoseUnit(
  mg: number,
  unit: DoseUnit,
  bodyWeightKg?: number | null,
): number {
  assertFiniteNumber(mg, 'Dose (mg)');
  if (unit === 'mg/kg') {
    return mg / assertPositiveBodyWeight(bodyWeightKg);
  }
  if (unit === 'µg/kg') {
    return (mg * 1e3) / assertPositiveBodyWeight(bodyWeightKg);
  }
  return mg / FIXED_DOSE_TO_MG[unit];
}

export function convertDose(
  amount: number,
  from: DoseUnit,
  to: DoseUnit,
  bodyWeightKg?: number | null,
): number {
  assertFiniteNumber(amount, 'Dose');
  if (from === to) {
    return amount;
  }
  return fromMgToDoseUnit(normalizeDoseToMg(amount, from, bodyWeightKg), to, bodyWeightKg);
}

export function getDerivedDisplayUnits(
  units: ProfileUnits,
  options?: {
    readonly bodyWeightKg?: number | null;
    readonly molecularWeightGPerMol?: number | null;
  },
): DerivedDisplayUnits {
  const timeFactorToHours = TIME_TO_HOURS[units.time];
  const hasMassConcentration =
    units.concentration !== 'nmol/L' ||
    hasPositiveMolecularWeight(options?.molecularWeightGPerMol);

  const concFactorToBase =
    units.concentration === 'nmol/L'
      ? hasMassConcentration
        ? (options?.molecularWeightGPerMol ?? 1) * 1e-6
        : 1
      : MASS_CONCENTRATION_TO_MG_PER_L[units.concentration];

  const doseFromBase = (mg: number): number =>
    fromMgToDoseUnit(mg, units.dose, options?.bodyWeightKg);

  const doseToBase = (displayDose: number): number =>
    normalizeDoseToMg(displayDose, units.dose, options?.bodyWeightKg);

  // Canonical AUC is (baseConc) * h; display AUC is (displayConc) * (displayTime)
  const aucBaseToDisplay = (1 / concFactorToBase) * (1 / timeFactorToHours);
  const aumcBaseToDisplay = (1 / concFactorToBase) * (1 / (timeFactorToHours * timeFactorToHours));

  // Base Vmax is mg/h. Display mass unit follows dose mass scale (mg/kg -> mg, µg/kg -> µg).
  const vmaxMassUnit: Exclude<DoseUnit, 'mg/kg' | 'µg/kg'> =
    units.dose === 'µg' || units.dose === 'µg/kg' ? 'µg' : units.dose === 'g' ? 'g' : 'mg';
  const vmaxMassFactorToMg = FIXED_DOSE_TO_MG[vmaxMassUnit];
  const vmaxBaseToDisplay = (1 / vmaxMassFactorToMg) * timeFactorToHours;

  return {
    time: {
      label: units.time,
      fromBase: (h) => h / timeFactorToHours,
      toBase: (t) => t * timeFactorToHours,
    },
    concentration: {
      label: units.concentration,
      fromBase: (baseConc) => baseConc / concFactorToBase,
      toBase: (displayConc) => displayConc * concFactorToBase,
    },
    dose: {
      label: units.dose,
      fromBase: doseFromBase,
      toBase: doseToBase,
    },
    auc: {
      label: `${units.concentration}·${units.time}`,
      fromBase: (baseAuc) => baseAuc * aucBaseToDisplay,
      toBase: (displayAuc) => displayAuc / aucBaseToDisplay,
    },
    aumc: {
      label: `${units.concentration}·${units.time}²`,
      fromBase: (baseAumc) => baseAumc * aumcBaseToDisplay,
      toBase: (displayAumc) => displayAumc / aumcBaseToDisplay,
    },
    clearance: hasMassConcentration
      ? {
          label: `L/${units.time}`,
          // Base CL is L/h. Display L/<timeUnit> = (L/h) * (hours per timeUnit)
          fromBase: (lPerHour) => lPerHour * timeFactorToHours,
          toBase: (lPerDisplayTime) => lPerDisplayTime / timeFactorToHours,
        }
      : {
          label: `mg/(${units.concentration}·${units.time})`,
          fromBase: (baseCl) => baseCl * timeFactorToHours,
          toBase: (displayCl) => displayCl / timeFactorToHours,
        },
    volume: hasMassConcentration
      ? {
          label: 'L',
          fromBase: (liters) => liters,
          toBase: (liters) => liters,
        }
      : {
          label: `mg/(${units.concentration})`,
          fromBase: (baseV) => baseV,
          toBase: (displayV) => displayV,
        },
    vmax: {
      label: `${vmaxMassUnit}/${units.time}`,
      fromBase: (mgPerHour) => mgPerHour * vmaxBaseToDisplay,
      toBase: (displayMassPerTime) => displayMassPerTime / vmaxBaseToDisplay,
    },
    rateConstant: {
      label: `${units.time}⁻¹`,
      // Base k is h^-1. Display <timeUnit>^-1 = (h^-1) * (hours per timeUnit)
      fromBase: (perHour) => perHour * timeFactorToHours,
      toBase: (perDisplayTime) => perDisplayTime / timeFactorToHours,
    },
    halfLife: {
      label: units.time,
      fromBase: (hours) => hours / timeFactorToHours,
      toBase: (displayTime) => displayTime * timeFactorToHours,
    },
  };
}

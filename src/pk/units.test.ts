import { describe, expect, it } from 'vitest';
import {
  CONCENTRATION_UNITS,
  DOSE_UNITS,
  TIME_UNITS,
  convertConcentration,
  convertDose,
  convertTime,
  getDerivedDisplayUnits,
  isWeightBasedDoseUnit,
  normalizeConcentration,
  normalizeDoseToMg,
  normalizeTimeToHours,
} from './units';

describe('PK Unit Normalization & Display Conversions (Seam 1)', () => {
  it('exposes the exact supported time, concentration, and dose unit vocabularies', () => {
    expect(TIME_UNITS).toEqual(['min', 'h', 'day']);
    expect(CONCENTRATION_UNITS).toEqual(['ng/mL', 'µg/mL', 'mg/L', 'µg/L', 'nmol/L']);
    expect(DOSE_UNITS).toEqual(['µg', 'mg', 'g', 'mg/kg', 'µg/kg']);
  });

  it('normalizes time units deterministically to hours and round-trips cleanly', () => {
    expect(normalizeTimeToHours(30, 'min')).toBeCloseTo(0.5, 12);
    expect(normalizeTimeToHours(12, 'h')).toBe(12);
    expect(normalizeTimeToHours(2, 'day')).toBe(48);

    expect(convertTime(1.5, 'h', 'min')).toBeCloseTo(90, 12);
    expect(convertTime(1440, 'min', 'day')).toBeCloseTo(1, 12);
    expect(convertTime(convertTime(3.25, 'day', 'min'), 'min', 'day')).toBeCloseTo(3.25, 12);
  });

  it('normalizes mass-based concentration units to mg/L and preserves exact identities', () => {
    // 1 µg/mL === 1 mg/L; 1 ng/mL === 1 µg/L === 0.001 mg/L
    expect(normalizeConcentration(12.5, 'mg/L')).toEqual({ value: 12.5, unit: 'mg/L' });
    expect(normalizeConcentration(12.5, 'µg/mL')).toEqual({ value: 12.5, unit: 'mg/L' });
    expect(normalizeConcentration(500, 'ng/mL')).toEqual({ value: 0.5, unit: 'mg/L' });
    expect(normalizeConcentration(500, 'µg/L')).toEqual({ value: 0.5, unit: 'mg/L' });

    expect(convertConcentration(2.5, 'µg/mL', 'ng/mL')).toBeCloseTo(2500, 10);
    expect(convertConcentration(750, 'ng/mL', 'µg/L')).toBeCloseTo(750, 10);
    expect(convertConcentration(1.25, 'mg/L', 'µg/mL')).toBeCloseTo(1.25, 10);
  });

  it('keeps nmol/L deterministically in molar space without molecular weight and converts when MW is provided', () => {
    expect(normalizeConcentration(400, 'nmol/L')).toEqual({ value: 400, unit: 'nmol/L' });
    expect(convertConcentration(400, 'nmol/L', 'nmol/L')).toBe(400);

    // Phenytoin MW = 252.27 g/mol: 1000 nmol/L = 252.27 µg/L = 0.25227 mg/L
    const normalized = normalizeConcentration(1000, 'nmol/L', 252.27);
    expect(normalized.unit).toBe('mg/L');
    expect(normalized.value).toBeCloseTo(0.25227, 10);

    expect(convertConcentration(0.25227, 'mg/L', 'nmol/L', 252.27)).toBeCloseTo(1000, 6);
    expect(() => convertConcentration(400, 'nmol/L', 'mg/L')).toThrow(/molecular weight/i);
  });

  it('normalizes fixed and weight-based dose units to canonical mg', () => {
    expect(isWeightBasedDoseUnit('mg')).toBe(false);
    expect(isWeightBasedDoseUnit('µg')).toBe(false);
    expect(isWeightBasedDoseUnit('g')).toBe(false);
    expect(isWeightBasedDoseUnit('mg/kg')).toBe(true);
    expect(isWeightBasedDoseUnit('µg/kg')).toBe(true);

    expect(normalizeDoseToMg(500, 'µg')).toBeCloseTo(0.5, 12);
    expect(normalizeDoseToMg(250, 'mg')).toBe(250);
    expect(normalizeDoseToMg(1.5, 'g')).toBe(1500);
    expect(normalizeDoseToMg(5, 'mg/kg', 70)).toBe(350);
    expect(normalizeDoseToMg(200, 'µg/kg', 75)).toBeCloseTo(15, 12);

    expect(() => normalizeDoseToMg(5, 'mg/kg')).toThrow(/body weight/i);
    expect(() => normalizeDoseToMg(5, 'mg/kg', 0)).toThrow(/body weight/i);

    expect(convertDose(350, 'mg', 'mg/kg', 70)).toBeCloseTo(5, 12);
    expect(convertDose(1, 'g', 'µg')).toBeCloseTo(1_000_000, 6);
  });

  it('derives explicit display-unit labels and base-to-display conversion factors for PK outputs', () => {
    const massDisplay = getDerivedDisplayUnits({
      time: 'min',
      concentration: 'ng/mL',
      dose: 'mg',
    });

    expect(massDisplay.auc.label).toBe('ng/mL·min');
    // 1 (mg/L)·h = 1000 (ng/mL) * 60 min = 60,000 ng/mL·min
    expect(massDisplay.auc.fromBase(1)).toBeCloseTo(60_000, 6);
    expect(massDisplay.clearance.label).toBe('L/min');
    // 1 L/h = 1/60 L/min
    expect(massDisplay.clearance.fromBase(6)).toBeCloseTo(0.1, 12);
    expect(massDisplay.volume.label).toBe('L');
    expect(massDisplay.volume.fromBase(42)).toBe(42);
    expect(massDisplay.vmax.label).toBe('mg/min');
    expect(massDisplay.vmax.fromBase(60)).toBeCloseTo(1, 12);
    expect(massDisplay.vmax.toBase(1)).toBeCloseTo(60, 12);
    expect(massDisplay.rateConstant.label).toBe('min⁻¹');
    // 0.6 h^-1 = 0.01 min^-1
    expect(massDisplay.rateConstant.fromBase(0.6)).toBeCloseTo(0.01, 12);
    expect(massDisplay.halfLife.label).toBe('min');
    expect(massDisplay.halfLife.fromBase(2)).toBeCloseTo(120, 12);

    const molarDisplay = getDerivedDisplayUnits({
      time: 'h',
      concentration: 'nmol/L',
      dose: 'mg',
    });
    expect(molarDisplay.auc.label).toBe('nmol/L·h');
    expect(molarDisplay.clearance.label).toBe('mg/(nmol/L·h)');
    expect(molarDisplay.volume.label).toBe('mg/(nmol/L)');
    expect(molarDisplay.vmax.label).toBe('mg/h');

    const weightBasedDisplay = getDerivedDisplayUnits(
      { time: 'day', concentration: 'mg/L', dose: 'mg/kg' },
      { bodyWeightKg: 70 },
    );
    expect(weightBasedDisplay.vmax.label).toBe('mg/day');
    expect(weightBasedDisplay.vmax.fromBase(10)).toBeCloseTo(240, 12);
  });
});

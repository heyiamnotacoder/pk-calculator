import { formatDisplayNumber } from './numericFormat';
import { type DerivedDisplayUnits, type WeightingScheme } from './types';

export type DerivationTraceStageId =
  | 'nca-terminal-phase'
  | 'nca-trapezoidal'
  | 'nca-parameters'
  | 'feathering'
  | 'model-identification'
  | 'compartmental-parameters'
  | 'linear-dosing'
  | 'mm-dosing';

export interface DerivationIntermediateValue {
  readonly label: string;
  readonly symbolLatex?: string;
  readonly value: number | string;
  readonly formatted: string;
  readonly unit?: string;
}

export interface DerivationStep {
  readonly id: string;
  readonly title: string;
  readonly symbolicLatex: string;
  readonly substitutedLatex: string;
  readonly resultValue?: number | null;
  readonly resultFormatted?: string | null;
  readonly resultUnit?: string;
  readonly intermediates: readonly DerivationIntermediateValue[];
  readonly notes: readonly string[];
}

export interface DerivationTraceSection {
  readonly id: string;
  readonly stage: DerivationTraceStageId;
  readonly title: string;
  readonly subtitle: string;
  readonly badges?: readonly string[];
  readonly steps: readonly DerivationStep[];
}

export interface DerivationTrace {
  readonly sections: readonly DerivationTraceSection[];
}

export const EMPTY_DERIVATION_TRACE: DerivationTrace = {
  sections: [],
};

/**
 * Format a numeric value for strict KaTeX LaTeX using the exact same precision as
 * formatDisplayNumber so Derivation Trace equations match parameter & dosing tables.
 */
export function formatLatexNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '\\text{N/A}';
  }
  const formatted = formatDisplayNumber(value);
  const expMatch = /^(-?\d+(?:\.\d+)?)e([+-]?\d+)$/i.exec(formatted);
  if (expMatch) {
    const mantissa = expMatch[1]!;
    const exponent = Number.parseInt(expMatch[2]!, 10);
    return `${mantissa} \\times 10^{${exponent}}`;
  }
  return formatted;
}

/**
 * Format a number with fixed decimals for LaTeX (e.g., R^2, AICc, BIC, percentages).
 */
export function formatLatexFixed(value: number, decimals: number): string {
  if (!Number.isFinite(value)) {
    return '\\text{N/A}';
  }
  return value.toFixed(decimals);
}

/**
 * Escape plain text for use inside LaTeX \text{...} without triggering KaTeX strict errors.
 */
export function escapeLatexText(text: string): string {
  return text
    .replace(/\\/g, '\\textbackslash ')
    .replace(/([%#$&_{}])/g, '\\$1')
    .replace(/\^/g, '\\^{}')
    .replace(/~/g, '\\~{}')
    .replace(/µ/g, 'u')
    .replace(/→/g, '->')
    .replace(/−/g, '-')
    .replace(/×/g, 'x')
    .replace(/·/g, '.')
    .replace(/∞/g, 'inf')
    .replace(/½/g, '1/2')
    .replace(/²/g, '^2')
    .replace(/⁻¹/g, '^-1');
}

/**
 * Convert a PK display unit string (e.g., "µg/mL", "mg/L·h²", "h⁻¹", "%", "L/h")
 * into strict, warning-free KaTeX math-mode unit markup.
 */
export function formatLatexUnit(unit: string): string {
  const trimmed = unit.trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed === '%') {
    return '\\%';
  }
  if (trimmed === 'rel.') {
    return '\\text{rel.}';
  }

  // Split by middle dot "·" so each multiplicative factor is cleanly joined with \cdot
  const factors = trimmed.split('·').map((part) => convertUnitFactor(part.trim()));
  return factors.filter(Boolean).join('\\cdot ');
}

function convertUnitFactor(factor: string): string {
  if (!factor) {
    return '';
  }
  if (factor === '%') {
    return '\\%';
  }

  let base = factor;
  let exponent = '';
  if (base.endsWith('⁻¹')) {
    base = base.slice(0, -2);
    exponent = '^{-1}';
  } else if (base.endsWith('²')) {
    base = base.slice(0, -1);
    exponent = '^{2}';
  } else if (base.endsWith('^½')) {
    base = base.slice(0, -2);
    exponent = '^{1/2}';
  }

  // Handle Greek micro prefix cleanly in math mode without triggering strict Unicode warnings
  if (base.includes('µ')) {
    const pieces = base.split('µ');
    const rendered = pieces
      .map((piece, idx) => {
        const textPart = piece ? `\\text{${escapeLatexText(piece)}}` : '';
        return idx === 0 ? textPart : `\\mu ${textPart}`;
      })
      .filter(Boolean)
      .join('');
    return `${rendered}${exponent}`;
  }

  return `\\text{${escapeLatexText(base)}}${exponent}`;
}

export function formatLatexQuantity(value: number, unit?: string): string {
  const num = formatLatexNumber(value);
  if (!unit) {
    return num;
  }
  const unitLatex = formatLatexUnit(unit);
  return unitLatex ? `${num}\\,${unitLatex}` : num;
}

export function formatWeightingLatex(scheme: WeightingScheme): {
  readonly label: string;
  readonly formulaLatex: string;
} {
  switch (scheme) {
    case '1/c2':
      return { label: '1/C² (Inverse-Squared)', formulaLatex: 'w_i = \\frac{1}{C_{\\text{obs},i}^2}' };
    case '1/c':
      return { label: '1/C (Inverse)', formulaLatex: 'w_i = \\frac{1}{C_{\\text{obs},i}}' };
    case '1':
      return { label: '1 (Uniform / Unweighted)', formulaLatex: 'w_i = 1' };
  }
}

export function makeNumericIntermediate(
  label: string,
  value: number,
  options?: {
    readonly symbolLatex?: string;
    readonly unit?: string;
    readonly formatted?: string;
  },
): DerivationIntermediateValue {
  return {
    label,
    symbolLatex: options?.symbolLatex,
    value,
    formatted: options?.formatted ?? formatDisplayNumber(value),
    unit: options?.unit,
  };
}

export function makeTextIntermediate(
  label: string,
  text: string,
  symbolLatex?: string,
): DerivationIntermediateValue {
  return {
    label,
    symbolLatex,
    value: text,
    formatted: text,
  };
}

/**
 * Shared dose numerator & concentration-to-base scale helper for NCA and compartmental
 * clearance / volume derivations (avoids duplicated scale logic across trace builders).
 */
export function buildDoseDenominatorScale(args: {
  readonly displayUnits: DerivedDisplayUnits;
  readonly rawDoseMg: number;
  readonly effectiveDoseMg: number;
  readonly bioavailability?: number | null;
  readonly applyBioavailabilityFactor: boolean;
}): {
  readonly numeratorLatex: string;
  readonly concScale: number;
  readonly hasConcScale: boolean;
  readonly scaleTerm: string;
} {
  const { displayUnits, rawDoseMg, effectiveDoseMg, bioavailability, applyBioavailabilityFactor } =
    args;
  const concScale = displayUnits.concentration.toBase(1);
  const hasConcScale = Math.abs(concScale - 1) > 1e-12;
  const numeratorLatex =
    applyBioavailabilityFactor && bioavailability !== undefined && bioavailability !== null
      ? `${formatLatexNumber(bioavailability)} \\times ${formatLatexNumber(rawDoseMg)}\\,\\text{mg}`
      : `${formatLatexNumber(effectiveDoseMg)}\\,\\text{mg}`;
  return {
    numeratorLatex,
    concScale,
    hasConcScale,
    scaleTerm: hasConcScale ? ` \\times ${formatLatexNumber(concScale)}` : '',
  };
}

/**
 * Shared dimensional conversion factor converting (displayVolume * displayConc) or
 * (displayClearance * displayConc * displayTime) into displayDose.
 * Returns "" when units are directly compatible (scale === 1), otherwise " \\times k".
 */
export function getDosingUnitScaleLatex(displayUnits: DerivedDisplayUnits): string {
  const scale = displayUnits.dose.fromBase(
    displayUnits.volume.toBase(1) * displayUnits.concentration.toBase(1),
  );
  return Math.abs(scale - 1) > 1e-12 ? ` \\times ${formatLatexNumber(scale)}` : '';
}

/**
 * Dimensional conversion factor converting (displayConc/displayTime * displayVolume) into displayVmax.
 */
export function getVmaxProductScaleLatex(displayUnits: DerivedDisplayUnits): string {
  const scale = displayUnits.vmax.fromBase(
    displayUnits.volume.toBase(1) *
      displayUnits.concentration.toBase(1) *
      displayUnits.rateConstant.toBase(1),
  );
  return Math.abs(scale - 1) > 1e-12 ? ` \\times ${formatLatexNumber(scale)}` : '';
}

/**
 * Dimensional conversion factor converting (displayVolume * displayConc / displayVmax) into displayTime.
 */
export function getMmTimeScaleLatex(displayUnits: DerivedDisplayUnits): string {
  const scale =
    (displayUnits.volume.toBase(1) * displayUnits.concentration.toBase(1)) /
    (displayUnits.vmax.toBase(1) * displayUnits.time.toBase(1));
  return Math.abs(scale - 1) > 1e-12 ? ` \\times ${formatLatexNumber(scale)}` : '';
}


import {
  getCandidateInfusionDurationDisplay,
  isCandidateFlipFlop,
  isCandidateMichaelisMenten,
  isHighUncertaintyParameter,
  type CompartmentalParameterKey,
  type ModelCandidateResult,
  type ParameterEstimate,
  type StructuralModelId,
  type TimeUnit,
} from '../../pk';
import { formatNumericValue } from '../format';

export type ModelSchematicTopology =
  | 'one-comp-iv'
  | 'two-comp-iv'
  | 'three-comp-iv'
  | 'one-comp-extravascular'
  | 'two-comp-extravascular';

export type SchematicInputKind = 'iv-bolus' | 'iv-infusion' | 'extravascular';

export interface SchematicParamAnnotation {
  readonly key: CompartmentalParameterKey;
  readonly symbol: string;
  readonly name: string;
  readonly formattedValue: string;
  readonly unit: string;
  readonly text: string;
  readonly highUncertainty: boolean;
}

export interface SchematicInputSpec {
  readonly kind: SchematicInputKind;
  readonly label: string;
  readonly badge: string;
  readonly detail: string;
}

export interface SchematicAbsorptionSpec {
  readonly rate: SchematicParamAnnotation;
  readonly halfLife: SchematicParamAnnotation | null;
  readonly lagTime: SchematicParamAnnotation | null;
  readonly flipFlop: boolean;
}

export interface SchematicCentralSpec {
  readonly indexLabel: string;
  readonly title: string;
  readonly volume: SchematicParamAnnotation;
}

export interface SchematicPeripheralSpec {
  readonly indexLabel: string;
  readonly title: string;
  readonly subtitle: string;
  readonly volume: SchematicParamAnnotation;
  readonly clearance: SchematicParamAnnotation;
  readonly k12: SchematicParamAnnotation;
  readonly k21: SchematicParamAnnotation;
}

export interface SchematicDeepPeripheralSpec {
  readonly indexLabel: string;
  readonly title: string;
  readonly subtitle: string;
  readonly volume: SchematicParamAnnotation;
  readonly clearance: SchematicParamAnnotation;
  readonly k13: SchematicParamAnnotation;
  readonly k31: SchematicParamAnnotation;
}

export type SchematicEliminationSpec =
  | {
      readonly kind: 'linear';
      readonly rate: SchematicParamAnnotation;
      readonly clearance: SchematicParamAnnotation;
      readonly halfLife: SchematicParamAnnotation | null;
    }
  | {
      readonly kind: 'michaelis-menten';
      readonly rateLaw: string;
      readonly vmax: SchematicParamAnnotation;
      readonly km: SchematicParamAnnotation;
    };

export interface ModelSchematicSpec {
  readonly modelId: StructuralModelId;
  readonly label: string;
  readonly shortLabel: string;
  readonly topology: ModelSchematicTopology;
  readonly apparentParameters: boolean;
  readonly input: SchematicInputSpec;
  readonly absorption: SchematicAbsorptionSpec | null;
  readonly central: SchematicCentralSpec;
  readonly peripheral: SchematicPeripheralSpec | null;
  readonly deepPeripheral: SchematicDeepPeripheralSpec | null;
  readonly elimination: SchematicEliminationSpec;
  readonly systemSummary: readonly SchematicParamAnnotation[];
}

export interface BuildModelSchematicOptions {
  readonly timeUnit?: TimeUnit;
}

export function schematicValueClass(
  annotation: SchematicParamAnnotation,
  baseClass: string,
): string {
  return annotation.highUncertainty ? `${baseClass} pk-schematic-value-warn` : baseClass;
}

function toAnnotation(param: ParameterEstimate): SchematicParamAnnotation {
  const formattedValue = param.display !== null ? formatNumericValue(param.display) : '—';
  const unitSuffix = param.unit ? ` ${param.unit}` : '';
  const text =
    param.display !== null ? `${param.symbol} = ${formattedValue}${unitSuffix}` : `${param.symbol} = —`;
  return {
    key: param.key,
    symbol: param.symbol,
    name: param.name,
    formattedValue,
    unit: param.unit,
    text,
    highUncertainty: isHighUncertaintyParameter(param),
  };
}

function resolveTopology(modelId: StructuralModelId): {
  readonly topology: ModelSchematicTopology;
  readonly inputKind: SchematicInputKind;
} {
  switch (modelId) {
    case '1comp-iv-bolus':
    case '1comp-mm-iv-bolus':
      return { topology: 'one-comp-iv', inputKind: 'iv-bolus' };
    case '1comp-iv-infusion':
    case '1comp-mm-iv-infusion':
      return { topology: 'one-comp-iv', inputKind: 'iv-infusion' };
    case '2comp-iv-bolus':
      return { topology: 'two-comp-iv', inputKind: 'iv-bolus' };
    case '2comp-iv-infusion':
      return { topology: 'two-comp-iv', inputKind: 'iv-infusion' };
    case '3comp-iv-bolus':
      return { topology: 'three-comp-iv', inputKind: 'iv-bolus' };
    case '3comp-iv-infusion':
      return { topology: 'three-comp-iv', inputKind: 'iv-infusion' };
    case '1comp-extravascular':
    case '1comp-extravascular-tlag':
    case '1comp-mm-extravascular':
    case '1comp-mm-extravascular-tlag':
      return { topology: 'one-comp-extravascular', inputKind: 'extravascular' };
    case '2comp-extravascular':
    case '2comp-extravascular-tlag':
      return { topology: 'two-comp-extravascular', inputKind: 'extravascular' };
  }
}

function buildInputSpec(
  candidate: ModelCandidateResult,
  inputKind: SchematicInputKind,
  timeUnit?: TimeUnit,
): SchematicInputSpec {
  switch (inputKind) {
    case 'iv-bolus':
      return {
        kind: 'iv-bolus',
        label: 'IV Bolus',
        badge: 'D',
        detail: 'Instantaneous',
      };
    case 'iv-infusion': {
      const tInf = getCandidateInfusionDurationDisplay(candidate);
      const unitSuffix = timeUnit ? ` ${timeUnit}` : '';
      return {
        kind: 'iv-infusion',
        label: 'IV Infusion',
        badge: 'R₀',
        detail: tInf !== null ? `Tinf = ${formatNumericValue(tInf)}${unitSuffix}` : 'Zero-order rate',
      };
    }
    case 'extravascular':
      return {
        kind: 'extravascular',
        label: 'Depot',
        badge: candidate.apparentParameters ? 'D' : 'F · D',
        detail: candidate.apparentParameters ? 'F unknown' : 'Absorption site',
      };
  }
}

export function buildModelSchematic(
  candidate: ModelCandidateResult | null,
  options?: BuildModelSchematicOptions,
): ModelSchematicSpec | null {
  if (!candidate || candidate.status !== 'fitted' || !candidate.parameters) {
    return null;
  }

  const params = candidate.parameters;
  const { topology, inputKind } = resolveTopology(candidate.modelId);
  const isMm = isCandidateMichaelisMenten(candidate);
  const isThreeComp = topology === 'three-comp-iv';
  const isTwoComp = topology === 'two-comp-iv' || topology === 'two-comp-extravascular';
  const isMultiComp = isTwoComp || isThreeComp;
  const isExtravascular =
    topology === 'one-comp-extravascular' || topology === 'two-comp-extravascular';

  const input = buildInputSpec(candidate, inputKind, options?.timeUnit);

  const absorption: SchematicAbsorptionSpec | null = isExtravascular
    ? {
        rate: toAnnotation(params.ka),
        halfLife: params.tHalfKa.display !== null ? toAnnotation(params.tHalfKa) : null,
        lagTime: params.tLag.display !== null ? toAnnotation(params.tLag) : null,
        flipFlop: isCandidateFlipFlop(candidate),
      }
    : null;

  const centralVolumeParam = isMultiComp ? params.vc : params.vd;
  const central: SchematicCentralSpec = {
    indexLabel: '1',
    title: 'Central',
    volume: toAnnotation(centralVolumeParam),
  };

  const peripheral: SchematicPeripheralSpec | null = isMultiComp
    ? {
        indexLabel: '2',
        title: isThreeComp ? 'Shallow Periph.' : 'Peripheral',
        subtitle: params.v2.name,
        volume: toAnnotation(params.v2),
        clearance: toAnnotation(isThreeComp ? params.q2 : params.q),
        k12: toAnnotation(params.k12),
        k21: toAnnotation(params.k21),
      }
    : null;

  const deepPeripheral: SchematicDeepPeripheralSpec | null = isThreeComp
    ? {
        indexLabel: '3',
        title: 'Deep Periph.',
        subtitle: params.v3.name,
        volume: toAnnotation(params.v3),
        clearance: toAnnotation(params.q3),
        k13: toAnnotation(params.k13),
        k31: toAnnotation(params.k31),
      }
    : null;

  const terminalHalfLifeParam =
    params.tHalfGamma.display !== null
      ? params.tHalfGamma
      : params.tHalfBeta.display !== null
        ? params.tHalfBeta
        : null;

  const elimination: SchematicEliminationSpec = isMm
    ? {
        kind: 'michaelis-menten',
        rateLaw: 'Vmax·C / (Km + C)',
        vmax: toAnnotation(params.vmax),
        km: toAnnotation(params.km),
      }
    : {
        kind: 'linear',
        rate: toAnnotation(params.k10),
        clearance: toAnnotation(params.cl),
        halfLife: terminalHalfLifeParam ? toAnnotation(terminalHalfLifeParam) : null,
      };

  const systemSummary: SchematicParamAnnotation[] = isThreeComp
    ? [params.vss, params.vd, params.tHalfAlpha, params.tHalfBeta, params.tHalfGamma]
        .filter((param) => param.display !== null)
        .map(toAnnotation)
    : isTwoComp
      ? [params.vss, params.vd, params.tHalfAlpha, params.tHalfBeta]
          .filter((param) => param.display !== null)
          .map(toAnnotation)
      : [];

  return {
    modelId: candidate.modelId,
    label: candidate.label,
    shortLabel: candidate.shortLabel,
    topology,
    apparentParameters: candidate.apparentParameters,
    input,
    absorption,
    central,
    peripheral,
    deepPeripheral,
    elimination,
    systemSummary,
  };
}

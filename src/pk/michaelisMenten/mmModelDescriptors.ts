import {
  MIN_MM_EXTRAVASCULAR_OBSERVATIONS,
  MIN_MM_EXTRAVASCULAR_TLAG_OBSERVATIONS,
  MIN_MM_IV_OBSERVATIONS,
} from '../compartmental/compartmentalTypes';
import { type AdministrationRoute, type StructuralModelId } from '../core/types';

/** The four 1-Compartment Michaelis–Menten Structural Models, shared by single- and multi-dose fitters. */
export type MmModelId = Extract<
  StructuralModelId,
  '1comp-mm-iv-bolus' | '1comp-mm-iv-infusion' | '1comp-mm-extravascular' | '1comp-mm-extravascular-tlag'
>;

export interface MmModelDescriptor {
  readonly route: AdministrationRoute;
  readonly label: string;
  readonly shortLabel: string;
  readonly paramCount: number;
  readonly minObservations: number;
  readonly withLag: boolean;
}

export const MM_MODEL_DESCRIPTORS: Readonly<Record<MmModelId, MmModelDescriptor>> = {
  '1comp-mm-iv-bolus': {
    route: 'iv-bolus',
    label: '1-Compartment Michaelis–Menten (IV Bolus)',
    shortLabel: '1-Comp MM IV Bolus',
    paramCount: 3,
    minObservations: MIN_MM_IV_OBSERVATIONS,
    withLag: false,
  },
  '1comp-mm-iv-infusion': {
    route: 'iv-infusion',
    label: '1-Compartment Michaelis–Menten (IV Infusion)',
    shortLabel: '1-Comp MM IV Infusion',
    paramCount: 3,
    minObservations: MIN_MM_IV_OBSERVATIONS,
    withLag: false,
  },
  '1comp-mm-extravascular': {
    route: 'extravascular',
    label: '1-Compartment Michaelis–Menten (Extravascular)',
    shortLabel: '1-Comp MM Extravascular',
    paramCount: 4,
    minObservations: MIN_MM_EXTRAVASCULAR_OBSERVATIONS,
    withLag: false,
  },
  '1comp-mm-extravascular-tlag': {
    route: 'extravascular',
    label: '1-Compartment Michaelis–Menten (Extravascular + t_lag)',
    shortLabel: '1-Comp MM Extravascular (+t_lag)',
    paramCount: 5,
    minObservations: MIN_MM_EXTRAVASCULAR_TLAG_OBSERVATIONS,
    withLag: true,
  },
};

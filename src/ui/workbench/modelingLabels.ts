import { type AdministrationRoute, type WeightingScheme } from '../../pk';

export const WEIGHTING_SCHEME_LABELS: Readonly<Record<WeightingScheme, string>> = {
  '1/c2': '1/C²',
  '1/c': '1/C',
  '1': 'Uniform (1)',
};

export const WEIGHTING_SCHEME_OPTIONS: readonly {
  readonly value: WeightingScheme;
  readonly label: string;
}[] = [
  { value: '1/c2', label: '1/C²' },
  { value: '1/c', label: '1/C' },
  { value: '1', label: '1 (Uniform)' },
];

export const ADMINISTRATION_ROUTE_LABELS: Readonly<Record<AdministrationRoute, string>> = {
  'iv-bolus': 'IV Bolus',
  'iv-infusion': 'IV Infusion',
  extravascular: 'Extravascular',
};

export const ADMINISTRATION_ROUTE_OPTIONS: readonly {
  readonly value: AdministrationRoute | null;
  readonly label: string;
}[] = [
  { value: null, label: 'Auto' },
  { value: 'iv-bolus', label: 'IV Bolus' },
  { value: 'iv-infusion', label: 'IV Infusion' },
  { value: 'extravascular', label: 'Extravascular' },
];

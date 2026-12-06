import {
  ADMINISTRATION_ROUTE_LABELS,
  type AdministrationRoute,
  type WeightingScheme,
} from '../../pk';

export { ADMINISTRATION_ROUTE_LABELS };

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

export const ADMINISTRATION_ROUTE_OPTIONS: readonly {
  readonly value: AdministrationRoute | null;
  readonly label: string;
}[] = [
  { value: null, label: 'Auto' },
  { value: 'iv-bolus', label: ADMINISTRATION_ROUTE_LABELS['iv-bolus'] },
  { value: 'iv-infusion', label: ADMINISTRATION_ROUTE_LABELS['iv-infusion'] },
  { value: 'extravascular', label: ADMINISTRATION_ROUTE_LABELS.extravascular },
];

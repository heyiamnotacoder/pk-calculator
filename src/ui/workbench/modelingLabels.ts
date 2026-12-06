import { type WeightingScheme } from '../../pk';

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

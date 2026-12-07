import {
  ADMINISTRATION_ROUTE_LABELS,
  type AdministrationRoute,
  type StructuralModelId,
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

export const STRUCTURAL_MODEL_EQUATIONS: Readonly<Record<StructuralModelId, string>> = {
  '1comp-iv-bolus': 'C(t) = C_0\\, e^{-k_e t}',
  '2comp-iv-bolus': 'C(t) = A e^{-\\alpha t} + B e^{-\\beta t}',
  '1comp-mm-iv-bolus': '\\frac{dC}{dt} = -\\frac{V_{\\max}\\, C}{K_m + C}',
  '1comp-iv-infusion':
    'C(t) = \\frac{R_0}{CL}\\left(1 - e^{-k_e t_{\\text{inf}}}\\right) e^{-k_e t_{\\text{post}}}',
  '2comp-iv-infusion':
    'C(t) = \\sum_{i \\in \\{\\alpha,\\beta\\}} \\frac{C_i}{\\lambda_i T_{\\inf}}\\left(1 - e^{-\\lambda_i t_{\\text{inf}}}\\right) e^{-\\lambda_i t_{\\text{post}}}',
  '1comp-mm-iv-infusion': 'V_d\\frac{dC}{dt} = R_0(t) - \\frac{V_{\\max}\\, C}{K_m + C}',
  '1comp-extravascular':
    'C(t) = \\frac{F\\, D\\, k_a}{V_d (k_a - k_e)}\\left(e^{-k_e t} - e^{-k_a t}\\right)',
  '1comp-mm-extravascular':
    'V_d\\frac{dC}{dt} = F D k_a e^{-k_a t} - \\frac{V_{\\max}\\, C}{K_m + C}',
};

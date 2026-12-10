import {
  ADMINISTRATION_ROUTES,
  ADMINISTRATION_ROUTE_LABELS,
  type AdministrationRoute,
  type LagTimeMode,
  type StructuralModelId,
  type WeightingScheme,
} from '../../../pk';
import { type ConnectedButtonGroupOption } from '../../components/ConnectedButtonGroup';

export { ADMINISTRATION_ROUTE_LABELS };

export const WEIGHTING_SCHEME_LABELS: Readonly<Record<WeightingScheme, string>> = {
  '1/c2': '1/C²',
  '1/c': '1/C',
  '1': 'Uniform (1)',
};

export const WEIGHTING_SCHEME_OPTIONS: readonly ConnectedButtonGroupOption<WeightingScheme>[] = [
  { value: '1/c2', label: '1/C²' },
  { value: '1/c', label: '1/C' },
  { value: '1', label: '1 (Uniform)' },
];

export const LAG_TIME_MODE_OPTIONS: readonly ConnectedButtonGroupOption<LagTimeMode>[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'include', label: 'Include' },
  { value: 'exclude', label: 'Exclude' },
];

/** Every administration route, for standalone route pickers. */
export const ADMINISTRATION_ROUTE_OPTIONS: readonly ConnectedButtonGroupOption<AdministrationRoute>[] =
  ADMINISTRATION_ROUTES.map((route) => ({ value: route, label: ADMINISTRATION_ROUTE_LABELS[route] }));

/** The routes plus "Auto" (null): let route inference decide, used after plotting. */
export const ROUTE_OVERRIDE_OPTIONS: readonly ConnectedButtonGroupOption<AdministrationRoute | null>[] = [
  { value: null, label: 'Auto' },
  ...ADMINISTRATION_ROUTE_OPTIONS,
];

export const STRUCTURAL_MODEL_EQUATIONS: Readonly<Record<StructuralModelId, string>> = {
  '1comp-iv-bolus': 'C(t) = C_0\\, e^{-k_e t}',
  '2comp-iv-bolus': 'C(t) = A e^{-\\alpha t} + B e^{-\\beta t}',
  '3comp-iv-bolus': 'C(t) = A e^{-\\alpha t} + B e^{-\\beta t} + C e^{-\\gamma t}',
  '1comp-mm-iv-bolus': '\\frac{dC}{dt} = -\\frac{V_{\\max}\\, C}{K_m + C}',
  '1comp-iv-infusion':
    'C(t) = \\frac{R_0}{CL}\\left(1 - e^{-k_e t_{\\text{inf}}}\\right) e^{-k_e t_{\\text{post}}}',
  '2comp-iv-infusion':
    'C(t) = \\sum_{i \\in \\{\\alpha,\\beta\\}} \\frac{C_i}{\\lambda_i T_{\\inf}}\\left(1 - e^{-\\lambda_i t_{\\text{inf}}}\\right) e^{-\\lambda_i t_{\\text{post}}}',
  '3comp-iv-infusion':
    'C(t) = \\sum_{i \\in \\{\\alpha,\\beta,\\gamma\\}} \\frac{C_i}{\\lambda_i T_{\\text{inf}}}\\left(1 - e^{-\\lambda_i t_{\\text{inf}}}\\right) e^{-\\lambda_i t_{\\text{post}}}',
  '1comp-mm-iv-infusion': 'V_d\\frac{dC}{dt} = R_0(t) - \\frac{V_{\\max}\\, C}{K_m + C}',
  '1comp-extravascular':
    'C(t) = \\frac{F\\, D\\, k_a}{V_d (k_a - k_e)}\\left(e^{-k_e t} - e^{-k_a t}\\right)',
  '1comp-extravascular-tlag':
    'C(t) = \\frac{F\\, D\\, k_a}{V_d (k_a - k_e)}\\left(e^{-k_e (t - t_{\\text{lag}})} - e^{-k_a (t - t_{\\text{lag}})}\\right)\\; (t > t_{\\text{lag}})',
  '2comp-extravascular':
    'C(t) = A e^{-\\alpha t} + B e^{-\\beta t} - (A + B) e^{-k_a t}',
  '2comp-extravascular-tlag':
    'C(t) = A e^{-\\alpha (t - t_{\\text{lag}})} + B e^{-\\beta (t - t_{\\text{lag}})} - (A + B) e^{-k_a (t - t_{\\text{lag}})}\\; (t > t_{\\text{lag}})',
  '1comp-mm-extravascular':
    'V_d\\frac{dC}{dt} = F D k_a e^{-k_a t} - \\frac{V_{\\max}\\, C}{K_m + C}',
  '1comp-mm-extravascular-tlag':
    'V_d\\frac{dC}{dt} = F D k_a e^{-k_a (t - t_{\\text{lag}})} - \\frac{V_{\\max}\\, C}{K_m + C}\\; (t > t_{\\text{lag}})',
};

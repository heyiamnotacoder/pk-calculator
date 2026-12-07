import {
  ADMINISTRATION_ROUTES,
  ADMINISTRATION_ROUTE_LABELS,
  type AdministrationRoute,
  type DosingRegimenStyle,
} from '../../pk';
import { type ConnectedButtonGroupOption } from '../components/ConnectedButtonGroup';

export const REGIMEN_STYLE_OPTIONS: readonly ConnectedButtonGroupOption<DosingRegimenStyle>[] = [
  { value: 'intermittent', label: 'Intermittent Dosing' },
  { value: 'continuous-infusion', label: 'Continuous IV Infusion' },
];

export const ADMINISTRATION_ROUTE_CHOICES: readonly ConnectedButtonGroupOption<AdministrationRoute>[] =
  ADMINISTRATION_ROUTES.map((route) => ({ value: route, label: ADMINISTRATION_ROUTE_LABELS[route] }));

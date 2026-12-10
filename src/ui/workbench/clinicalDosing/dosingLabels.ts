import { type DosingRegimenStyle, type DosingSourceKind } from '../../../pk';
import { type ConnectedButtonGroupOption } from '../../components/ConnectedButtonGroup';

/** Regimen type for new Target Css and Michaelis–Menten regimens. */
export const REGIMEN_STYLE_OPTIONS: readonly ConnectedButtonGroupOption<DosingRegimenStyle>[] = [
  { value: 'intermittent', label: 'Intermittent Dosing' },
  { value: 'continuous-infusion', label: 'Continuous IV Infusion' },
];

/** Regimen type of the patient's current regimen, in Dose Adjustment. */
export const CURRENT_REGIMEN_STYLE_OPTIONS: readonly ConnectedButtonGroupOption<DosingRegimenStyle>[] = [
  { value: 'intermittent', label: 'Intermittent Dose' },
  { value: 'continuous-infusion', label: 'Continuous IV Rate' },
];

const LINKED_SOURCE_OPTION: ConnectedButtonGroupOption<DosingSourceKind> = {
  value: 'linked',
  label: 'Linked to Fitted Profile',
};

export const LINEAR_SOURCE_OPTIONS: readonly ConnectedButtonGroupOption<DosingSourceKind>[] = [
  LINKED_SOURCE_OPTION,
  { value: 'standalone', label: 'Standalone (Manual PK)' },
];

export const MM_SOURCE_OPTIONS: readonly ConnectedButtonGroupOption<DosingSourceKind>[] = [
  LINKED_SOURCE_OPTION,
  { value: 'standalone', label: 'Standalone (2-Point / Manual)' },
];

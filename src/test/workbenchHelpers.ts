import { screen, within } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';

export async function selectObservationInputMode(
  user: UserEvent,
  modeName: RegExp,
): Promise<void> {
  const modeGroup = screen.getByRole('group', { name: /observation input method/i });
  await user.click(within(modeGroup).getByRole('button', { name: modeName }));
}

export async function selectPreset(user: UserEvent, presetName: RegExp): Promise<void> {
  await selectObservationInputMode(user, /presets/i);
  const presetGroup = screen.getByRole('group', { name: /textbook verification presets/i });
  await user.click(within(presetGroup).getByRole('button', { name: presetName }));
}

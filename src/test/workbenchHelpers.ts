import { screen, waitFor, within } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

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

/**
 * Waits for code-split content to finish loading: lazy workbench stages (behind the
 * "Loading stage" Suspense fallback) and KaTeX formulas (busy placeholders until KaTeX loads).
 * Call after any action that may open a lazy stage or reveal formulas for the first time.
 */
export async function waitForLazyContent(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole('region', { name: /loading stage/i })).not.toBeInTheDocument();
    expect(document.querySelector('[data-latex][aria-busy="true"]')).toBeNull();
  });
}

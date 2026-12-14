import { type Page } from '@playwright/test';

export async function selectPreset(page: Page, presetName: RegExp): Promise<void> {
  await page
    .getByRole('group', { name: /observation input method/i })
    .getByRole('button', { name: /presets/i })
    .click();
  await page.getByRole('button', { name: presetName }).click();
}

export async function openStage(page: Page, stageName: RegExp): Promise<void> {
  await page
    .getByRole('navigation', { name: /workbench stages/i })
    .getByRole('button', { name: stageName })
    .click();
}

import { expect, type Page } from '@playwright/test';

/** Wait out the intentional 450 ms double-press guard on each newly shown question. */
export async function chooseLook(page: Page, mode: '2D' | '3D', style?: string) {
  const world = page.getByRole('dialog', { name: '2D or 3D' });
  await expect(world).toBeVisible();
  const name = world.getByLabel('Name your game');
  if (!await name.inputValue()) {
    await expect(world.getByRole('button', { name: mode, exact: true })).toBeDisabled();
    await name.fill(mode === '3D' ? 'Box Parade' : 'Meteor Disco Rex');
  }
  await page.waitForTimeout(500);
  await world.getByRole('button', { name: mode, exact: true }).click();
  const look = page.getByRole('dialog', { name: 'What your game looks like' });
  await expect(look).toBeVisible();
  if (style) await look.getByLabel('Your own look, in your words').fill(style);
  await page.waitForTimeout(500);
  await look.getByRole('button', { name: style ? 'Next' : 'Amble picks' }).click();
  await expect(look).toBeHidden();
}

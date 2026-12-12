import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ page }) => {
  await page.route('**/api/config', route => route.fulfill({ json: { serverKey: true, hosted: true } }));
  await page.route('**/api/openai/**', route => route.fulfill({ status: 400, json: { error: { message: 'Test failure' } } }));
  await page.route('**/api/hub**', route => route.fulfill({ json: { projects: [] } }));
});

test('Cancel restores a named blank project and never deletes a resumed game', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  const title = page.getByLabel('Project title');
  await title.fill('My moon');
  const start = page.getByRole('region', { name: 'New project' });
  const ask = page.getByRole('dialog', { name: '2D or 3D' });
  const begin = async () => {
    await start.getByLabel('What do you want to make?').fill('collect stars');
    await start.getByRole('button', { name: 'Make my game' }).click();
    await expect(ask).toBeVisible();
  };
  await begin();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(start).toBeVisible();
  await expect(title).toHaveValue('My moon');
  await begin();
  // Wait for IndexedDB, then destroy all in-memory draft state.
  await page.evaluate(async () => {
    const games = '/src/games.ts';
    await (await import(games)).saveNow();
  });
  await page.reload();
  await expect(ask).toBeVisible();
  await page.keyboard.press('Escape');
  const saved = page.getByRole('button', { name: /^(In the editor|My game): My moon$/ });
  await expect(saved).toBeVisible();
  await saved.click();
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  await expect(saved).toBeVisible();
});

test('Cancel on a new Home idea leaves no draft in the library', async ({page}) => {
  await page.goto('/');
  const home = page.getByRole('region', {name:'Home'});
  await home.getByLabel('What do you want to make?').fill('collect stars');
  await home.getByRole('button', { name:'Make my game' }).click();
  await page.getByRole('dialog', {name:'2D or 3D'}).getByText('Cancel').click();
  await expect(home).toBeVisible();
  await expect(home.locator('.my-game')).toHaveCount(0);
});

test('a failed build cannot publish an old copy', async ({page}) => {
  let posts = 0;
  await page.route('**/api/hub**', async route => {
    if (route.request().method() !== 'GET') posts++;
    await route.fulfill({json:{projects:[]}});
  });
  await page.goto('/#play/demo-sky-whale');
  await expect(page.getByLabel('Project title')).toHaveValue('Sky Whale');
  await page.evaluate(async () => {
    const path = '/src/store.ts';
    const { useStore } = await import(path);
    const defaults = '/src/project/defaults.ts';
    const { block, workspace } = await import(defaults);
    useStore.getState().update((p: import('../src/project/types').Project) => {
      p.stage.blocks = workspace(block('ga_rule', { RULE: 'make the stars glow' }));
    });
  });
  await page.getByRole('button', { name:'Share', exact:true }).click();
  const dialog = page.getByRole('dialog', { name:'Share your game' });
  await dialog.getByRole('button', { name:'Share', exact:true }).click();
  await expect(dialog.locator('.share-error')).toContainText("wasn't shared");
  expect(posts).toBe(0);
});

test('Share rebuilds a local change and uploads the current game without a provider', async ({ page }) => {
  let uploaded = 0;
  let requests = 0;
  await page.route('**/api/openai/**', route => {
    requests++;
    return route.abort();
  });
  await page.route('**/api/hub**', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { projects: [] } });
    uploaded++;
    await route.fulfill({ json: { id: 'test-game', key: 'test-key' } });
  });
  await page.goto('/#play/demo-sky-whale');
  await expect(page.getByLabel('Project title')).toHaveValue('Sky Whale');
  await page.evaluate(async () => {
    const path = '/src/store.ts';
    const { useStore } = await import(path);
    useStore.getState().update((p: import('../src/project/types').Project) => {
      p.sprites[0].x += 12;
    });
  });
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog', { name: 'Share your game' }).getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByLabel('Link to your game')).toHaveValue(/#play\/test-game/);
  expect(uploaded).toBe(1);
  expect(requests).toBe(0);
});

test('Home refreshes public games, credits creators, and never mounts the old workspace', async ({ page }) => {
  const projects = [
    { id: 'a1234567', title: 'Sky Garden', author: 'Clover', updatedAt: 42 },
    { id: 'b1234567', title: 'Cloud Run', author: '', updatedAt: 43 },
  ];
  await page.route('**/api/hub**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/thumb')) return route.fulfill({ status: 404 });
    return route.fulfill({ json: { projects: url.searchParams.has('after') ? projects : [] } });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#home');
  await expect(page.getByText('No games here yet.', { exact: false })).toBeVisible();
  await expect(page.locator('.editor-wrapper, .blocklyMainBackground')).toHaveCount(0);
  expect(await page.locator('.home-art').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  await page.getByRole('button', { name: "Refresh everyone's games" }).click();
  const named = page.getByRole('button', { name: 'Sky Garden by Clover' });
  await expect(named.locator('.creator')).toContainText('by Clover');
  await expect(named.locator('.my-game-tile')).toBeVisible();
  const anonymous = page.getByRole('button', { name: 'Cloud Run by Anonymous' });
  await expect(anonymous.locator('.creator')).toContainText('by Anonymous');
  await page.getByRole('searchbox').fill('clover');
  await expect(named).toBeVisible();
  await expect(anonymous).toHaveCount(0);
});

import { expect, test, type Page } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] }, reducedMotion: 'reduce' });

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const card = (p: Page, name: string) => p.locator('.my-game .home-demo-title').filter({ hasText: name });
const title = (p: Page) => p.getByLabel('Project title', { exact: true });

test.beforeEach(async ({ context }) => {
  let loggedIn = true;
  await context.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/account') {
      if (url.searchParams.get('action') === 'library') return route.continue();
      if (url.searchParams.get('action') === 'logout') loggedIn = false;
      return route.fulfill({ json: loggedIn ? { name: 'Test User', backups: [], expires: Date.now() + 600_000 } : null });
    }
    if (url.pathname === '/api/config') return route.fulfill({ json: { serverKey: true, hosted: true, upstream: 'openai', models: ['gpt-6.2-sol'] } });
    if (url.pathname === '/api/hub') return route.fulfill({ json: { projects: [], likes: {} } });
    return route.fulfill({ status: url.pathname === '/api/events' ? 204 : 503 });
  });
});

async function rename(p: Page, text: string) {
  await title(p).fill(text);
  await title(p).blur();
}

async function saved(p: Page) {
  await p.goto('/#play/demo-sky-whale');
  await expect(title(p)).toHaveValue('Sky Whale');
  await rename(p, 'Shared desktop');
  await button(p, 'Back to your projects').click();
  await expect(button(p, 'In the editor: Shared desktop')).toBeVisible();
  await button(p, 'In the editor: Shared desktop').click();
  await expect(title(p)).toHaveValue('Shared desktop');
}

test('a stale save preserves both edits, including after another tab deletes a game', async ({ page, context }) => {
  await saved(page);
  const other = await context.newPage();
  await other.goto('/#home');
  await card(other, 'Shared desktop').click();
  await expect(title(other)).toHaveValue('Shared desktop');
  await rename(page, 'First edit');
  await button(page, 'Back to your projects').click();
  await expect(card(page, 'First edit')).toBeVisible();
  await rename(other, 'Other edit');
  await button(other, 'Save separate copy').click();
  await expect(title(other)).toHaveValue('Other edit (recovered)');
  await page.reload();
  await expect(card(page, 'Other edit (recovered)')).toBeVisible();
  await expect(card(page, 'First edit')).toBeVisible();
  await button(page, 'Delete Other edit (recovered)').click();
  await button(page, 'Delete').click();
  await expect(page.locator('.my-game')).toHaveCount(1);
  await rename(other, 'Stale edit');
  await expect(button(other, 'Save separate copy')).toBeVisible();
  await page.reload();
  await expect(card(page, 'First edit')).toBeVisible();
  await expect(page.locator('.my-game')).toHaveCount(1);
});

test('autosave and reload work when browser storage is full, with no project writes or downloads', async ({ page }) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = IDBObjectStore.prototype.add = () => { throw new DOMException('Storage full', 'QuotaExceededError'); };
  });
  await saved(page);
  await page.reload();
  await expect(title(page)).toHaveValue('Shared desktop');
  expect(await page.evaluate(async () => (await indexedDB.databases()).map(d => d.name))).not.toContain('keyval-store');
});

test('online save failure stays visible and retries the actual edit without downloading it', async ({ page }) => {
  await saved(page);
  const path = '**/api/account?action=library&op=save*';
  await page.route(path, route => route.fulfill({ status: 503, json: { error: 'Offline' } }));
  await rename(page, 'Unsaved revision');
  await expect(button(page, 'Retry save')).toBeVisible();
  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: 'Make a copy' }).click();
  await expect(title(page)).toHaveValue('Unsaved revision');
  await page.waitForTimeout(6500); // Past the lifetime of ordinary toasts.
  await expect(button(page, 'Download current file')).toHaveCount(0);
  await page.unroute(path);
  await button(page, 'Retry save').click();
  await expect(button(page, 'Retry save')).toHaveCount(0);
  await page.reload();
  await expect(title(page)).toHaveValue('Unsaved revision');
});

test('an outage keeps gallery refresh available', async ({ page }) => {
  await page.route('**/api/hub*', r => r.fulfill({ status: 503, json: { error: { message: 'Fixture outage' } } }));
  await page.goto('/#home');
  await expect(page.locator('.home-hub-empty')).toContainText("can't be reached");
  await page.unroute('**/api/hub*');
  await button(page, "Refresh everyone's games").click();
  await expect(page.locator('.home-hub-empty')).toContainText('No games here yet');
});

test('logout stops debug recording in both open tabs', async ({ page, context }) => {
  await saved(page);
  const other = await context.newPage();
  await other.goto('/#home');
  await card(other, 'Shared desktop').click();
  await expect(title(other)).toHaveValue('Shared desktop');
  for (const tab of [other, page]) {
    await button(tab, 'More').click();
    await tab.getByRole('menuitem', { name: 'Record a debug session' }).click();
    await button(tab, 'Start recording').click();
    await expect(button(tab, 'Stop recording')).toBeVisible();
  }
  await button(page, 'Save to account').click();
  await button(page, 'Log out').click();
  await expect(button(page, 'Log in to save')).toBeVisible();
  for (const tab of [page, other]) await expect(button(tab, 'Stop recording')).toHaveCount(0);
});

test('an older browser project transfers only on request and stays intact', async ({ page }) => {
  await page.goto('/#home');
  await expect(button(page, 'New project')).toBeVisible();
  await page.evaluate(async () => {
    const { newProject } = await import('/src/project/defaults.ts' as string);
    const p = { ...newProject(), id: 'old-project', title: 'Early skiff' };
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('keyval-store');
      req.onupgradeneeded = () => req.result.createObjectStore('keyval');
      req.onsuccess = () => {
        const tx = req.result.transaction('keyval', 'readwrite');
        tx.objectStore('keyval').put([ { id: p.id, title: p.title } ], 'amble:games');
        tx.objectStore('keyval').put(p, 'amble:game:' + p.id);
        tx.oncomplete = () => { req.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  });
  await page.reload();
  await page.getByText('Earlier projects on this device', { exact: false }).click();
  await expect(card(page, 'Early skiff')).toHaveCount(0);
  await button(page, 'Copy online · Early skiff').click();
  await expect(title(page)).toHaveValue('Early skiff');
  await rename(page, 'Cloud skiff');
  await button(page, 'Back to your projects').click();
  await expect(card(page, 'Cloud skiff')).toBeVisible();
  await page.reload();
  await page.getByText('Earlier projects on this device', { exact: false }).click();
  await expect(button(page, 'Copy online · Early skiff')).toBeVisible();
  await expect(card(page, 'Cloud skiff')).toBeVisible();
});

test('a project larger than one HTTP request round-trips through the online library', async ({ page }) => {
  const parts: number[] = [];
  page.on('request', r => {
    if (r.url().includes('action=library&op=part')) parts.push(r.postDataBuffer()?.length ?? 0);
  });
  await page.goto('/#home');
  await expect(button(page, 'New project')).toBeVisible();
  const result = await page.evaluate(async () => {
    const { newProject } = await import('/src/project/defaults.ts' as string);
    const { saveGame, loadGame, deleteGame } = await import('/src/project/myGames.ts' as string);
    const p = newProject();
    // Incompressible bytes in a synthetic inline asset exercise multipart writes.
    const bytes = Array.from({ length: 72 }, () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(60000))))).join('');
    p.stage.costumes[0].dataUrl = 'data:image/png;base64,' + bytes;
    await saveGame(p);
    const saved = await loadGame(p.id);
    await deleteGame(p.id);
    return saved?.stage.costumes[0].dataUrl === p.stage.costumes[0].dataUrl;
  });
  expect(result).toBe(true);
  expect(parts).toEqual([4_000_000]);
});

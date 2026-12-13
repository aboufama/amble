import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.use({ storageState: { cookies: [], origins: [] }, reducedMotion: 'reduce' });

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const card = (p: Page, name: string) => p.locator('.my-game .home-demo-title').filter({ hasText: name });
const title = (p: Page) => p.getByLabel('Project title', { exact: true });

test.beforeEach(async ({ context }) => {
  let loggedIn = true;
  await context.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/account') {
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

test('storage failure stays visible, permits a file download, and retries the actual edit', async ({ page }) => {
  await saved(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (String(key).startsWith('amble:game:') && !sessionStorage.getItem('resume-writes')) {
        throw new DOMException('Storage full', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
  });
  await rename(page, 'Unsaved revision');
  await expect(button(page, 'Retry save')).toBeVisible();
  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: 'Make a copy' }).click();
  await expect(title(page)).toHaveValue('Unsaved revision');
  await page.waitForTimeout(6500); // Past the lifetime of ordinary toasts.
  const download = page.waitForEvent('download');
  await button(page, 'Download current file').click();
  expect(JSON.parse(await readFile(await (await download).path(), 'utf8')).title).toBe('Unsaved revision');
  await page.evaluate(() => sessionStorage.setItem('resume-writes', '1'));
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

import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

test('a passkey saves a private copy, revokes logout and restores to a new project', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    },
  });
  await page.route('**/api/hub**', route => route.fulfill({ json: { projects: [] } }));
  await page.route('**/api/config', route => route.fulfill({ json: { serverKey: true, hosted: true } }));
  await page.route('**/api/openai/**', route => route.abort());
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/#home');
  await button('Log in').click();
  await button('Continue as guest').click();
  await button('New project').click();
  await page.getByLabel('Project title').fill('Lemon moon');
  await button('Log in to save').click();
  await button('Create account').click();
  const dialog = page.getByRole('dialog', { name: 'Saved projects' });
  await expect(dialog).toBeVisible();
  await expect.poll(async () => page.evaluate(async () => {
    const list = await fetch('/api/account?action=library&op=list', { method: 'POST', headers: { 'x-amble-account': '1' } });
    return (await list.json()).games.map((g: { title: string }) => g.title);
  })).toEqual(['Lemon moon']);
  await button('Save a copy').click();
  await expect(dialog.getByText('Saved a private copy of Lemon moon.')).toBeVisible();
  const account = await page.evaluate(() => fetch('/api/account', { headers: { 'x-amble-account': '1' } }).then(res => res.json()));
  expect(account.backups.length).toBe(1);
  const otherContext = await context.browser()!.newContext();
  try {
    const other = await otherContext.newPage();
    const device = await otherContext.newCDPSession(other);
    await device.send('WebAuthn.enable');
    await device.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    await other.goto(new URL('/#home', page.url()).href);
    await other.getByRole('button', { name: 'Log in', exact: true }).click();
    await other.getByRole('button', { name: 'Create account' }).click();
    await expect(other.getByText('No cloud saves yet.')).toBeVisible();
    const code = await other.evaluate(async id => (await fetch('/api/account?action=open&id=' + id, {
      method: 'POST', headers: { 'x-amble-account': '1' },
    })).status, account.backups[0].id);
    expect(code).toBe(404);
  } finally { await otherContext.close(); }
  const cookie = (await context.cookies()).find(c => c.name === 'amble-session')!;
  expect(cookie.httpOnly).toBe(true);
  await button('Log out').click();
  await expect(button('Log in to save')).toBeVisible();
  const revoked = await page.request.get('/api/account', { headers: { cookie: cookie.name + '=' + cookie.value, 'x-amble-account': '1' } });
  expect(await revoked.json()).toBeNull();
  await page.getByLabel('Project title').fill('Edited locally');
  await button('Log in to save').click();
  await button('Log in with a passkey').click();
  await expect(page.getByLabel('Project title')).toHaveValue('Lemon moon');
  await expect(dialog.getByText('Edited locally')).toHaveCount(0);
  await button('Open copy').click();
  await expect(page.getByLabel('Project title')).toHaveValue('Lemon moon');
  await button('Back to your projects').click();
  await expect(page.locator('.my-game')).toHaveCount(2);
  await button('Saved projects').click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await button('Delete save').click();
  await expect(dialog.getByText('No cloud saves yet.')).toBeVisible();
});

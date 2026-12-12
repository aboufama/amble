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
  expect(await page.locator('.home-doodles').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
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

test('public and local remixes are independent and Share targets the selected card', async ({ page }) => {
  const { gzipSync } = await import('node:zlib');
  const { readFileSync } = await import('node:fs');
  const data = JSON.parse(readFileSync('public/demos/sky-whale.amble', 'utf8'));
  const hub = { id: 'orbit123', title: data.title, author: 'Clover', updatedAt: 15 };
  const writes: string[] = [];
  await page.route('**/api/hub**', route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') {
      writes.push(req.method() + ' ' + path);
      return route.fulfill({ json: { id: 'copy1234', key: 'copyKey' } });
    }
    if (path.endsWith('/thumb')) return route.fulfill({ status: 404 });
    if (path.endsWith('/orbit123')) return route.fulfill({ body: gzipSync(JSON.stringify(data)) });
    return route.fulfill({ json: { projects: [hub] } });
  });
  await page.goto('/#home');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Remix Sky Whale').click();
  const title = page.getByLabel('Project title');
  await expect(title).toHaveValue('Remix of Sky Whale');
  await button('Back to your projects').click();
  await button('Remix Remix of Sky Whale').click();
  await expect(title).toHaveValue('Remix of Remix of Sky Whale');
  await title.fill('Moon');
  await button('Back to your projects').click();
  await expect(page.locator('.my-game')).toHaveCount(2);
  await button('Share Remix of Sky Whale').click();
  const dialog = page.getByRole('dialog', { name: 'Share your game' });
  await expect(dialog.getByLabel('Name of the game')).toHaveValue('Remix of Sky Whale');
  expect(writes).toEqual([]);
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByLabel('Link to your game')).toHaveValue(/#play\/copy1234/);
  expect(writes).toEqual(['POST /api/hub']);
  await button('Done').click();
  await button('Back to your projects').click();
  await button('Share Moon').click();
  await expect(dialog.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
  await button('Cancel').click();
  expect(writes).toHaveLength(1);
});

test('the plane stays on its dotted path and clear of the crown, ghost and composer', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 950});
  await page.goto('/#home');
  await page.locator('.home-doodles').waitFor();
  const issues = await page.evaluate(() => {
    const band = document.querySelector('.home-doodles')!;
    band.classList.remove('lite');
    band.classList.add('flying');
    const plane = band.querySelector('.doodle-plane svg')!;
    const trail = band.querySelector<SVGPathElement>('.doodle-trail')!;
    const obstacles = [...document.querySelectorAll('[data-shape="crown"], [data-shape="ghost"], .home-composer, .home-label')].map(el => el.getBoundingClientRect());
    const fly = band.getAnimations({subtree:true}).find(a => (a as CSSAnimation).animationName === 'doodle-fly')!;
    fly.pause();
    const length = trail.getTotalLength();
    for (let i = 0; i < 300; i++) {
      fly.currentTime = i / 300 * 6700;
      const pos = trail.getPointAtLength(i / 300 * length).matrixTransform(trail.getScreenCTM()!);
      const r = plane.getBoundingClientRect();
      if (Math.hypot(r.x + r.width / 2 - pos.x, r.y + r.height / 2 - pos.y) > 2) return 'off path at ' + i;
      const hit = obstacles.findIndex(o => r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top);
      if (hit >= 0) return 'overlap at ' + i + ' with obstacle ' + hit + ' at ' + pos.x + ', ' + pos.y;
    }
    return '';
  });
  expect(issues).toBe('');
  const crown = page.locator('[data-shape="crown"]');
  // This target drifts continuously. Point at it without waiting for it to stop.
  const rect = (await crown.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await expect(crown.locator('svg')).toHaveCSS('animation-name', 'crown-tip');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(crown.locator('svg')).toHaveCSS('animation-name', 'none');
});

test('debug recording requires confirmation, includes prompt, output and version, and stops', async ({ page }) => {
  const sent: Array<{ kind?: string; text?: string; session: string }> = [];
  await page.route('**/api/events', r => {
    sent.push(r.request().postDataJSON());
    return r.fulfill({status: 204});
  });
  await page.goto('/#home');
  await page.getByRole('button', {name: 'New project'}).click();
  await expect(page.locator('.new-start')).toHaveCSS('backdrop-filter', 'blur(5px)');
  const build = (word: string) => page.evaluate(async word => {
    const tracePath = '/src/project/traces.ts';
    const versions = '/src/project/versions.ts';
    const t = await import(tracePath);
    const project = (window as unknown as { __ambleStore: typeof import('../src/store').useStore }).__ambleStore.getState().project;
    const trace = t.beginTrace({ gameId: project.id, title: 'Game', words:[word], mode: '2d', settings:{}, harness:{}, options:{} });
    const request = t.traceRequest({ system:'mock', user:word, kind:'code', schema:'mock', model:'test', effort:'low', format:'text' });
    t.traceReply(request, {}, 'reply to ' + word);
    t.endTrace('done');
    await (await import(versions)).addVersion({ ...project, title: word }, word, { trace });
  }, word);
  await build('private text');
  await page.getByRole('button', { name: 'More', exact:true }).click();
  await page.getByRole('menuitem', { name: 'Record a debug session' }).click();
  await page.getByRole('button', { name: 'Start recording' }).click();
  await build('diagnostic example');
  await expect.poll(() => sent.filter(s => s.kind).map(s => s.kind)).toEqual(['idea','prompt','output','version']);
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await build('excluded text');
  const all = JSON.stringify(sent);
  expect(all).toContain('reply to diagnostic example');
  expect(all).not.toContain('private text');
  expect(all).not.toContain('excluded text');
  expect(new Set(sent.map(s => s.session)).size).toBe(1);
});

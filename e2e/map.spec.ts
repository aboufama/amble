import { expect, test, type Frame, type Page } from '@playwright/test';

/**
 * The map: a game's characters as pieces on a mat, joined by what happens when they meet. Picking one
 * aims the next change at it; every change that builds is a version, and going back keeps the rest.
 * (The model is a mock of the OpenAI API.)
 */

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    localStorage.setItem('amble:view', 'map');
    localStorage.setItem('amble:settings', JSON.stringify({ apiKey: 'sk-test' }));
  }),
);

const sse = (content: string) => [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: 'stop' }] })}\n\n`, 'data: [DONE]\n\n'].join('');

interface Call {
  name: string;
  user: string;
}

/** A model that answers a change with a little code, a note for the character it changed, and new ideas. */
async function mockModel(page: Page, calls: Call[]) {
  await page.route('https://api.openai.com/v1/**', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}');
    const name: string = body.response_format?.json_schema?.name ?? 'unknown';
    const user: string = body.messages?.[1]?.content ?? '';
    calls.push({ name, user });
    const tasks = [...user.matchAll(/^- (p\d+): (\w+)/gm)].map((m) => ({ id: m[1], kind: m[2] }));
    const reply = {
      edits: [],
      pieces: tasks.map((t) => ({ id: t.id, code: 'window.__wish = true;\nfor (;;) { yield; }' })),
      sprites: [],
      assets: [],
      warnings: [],
      questions: [],
      title: '',
      howToPlay: '',
      map: [{ name: 'Whale', role: 'you', does: ['glows in the dark'], meets: [] }],
      next: ['Add a moon', 'Make stars sing', 'Two whales'],
    };
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: sse(JSON.stringify(reply)) });
  });
}

async function openDemo(page: Page) {
  await page.goto('/#play/demo-sky-whale');
  await expect(page.getByLabel('Project title')).toHaveValue('Sky Whale');
}

async function gameFrame(page: Page): Promise<Frame> {
  const handle = await page.waitForSelector('iframe.player-frame');
  return (await handle.contentFrame())!;
}

const ruleCount = (page: Page) =>
  page.evaluate(() => {
    type S = { __ambleStore: { getState(): { project: { stage: { blocks: { blocks?: { blocks: Array<{ type: string }> } } | null } } } } };
    return ((window as unknown as S).__ambleStore.getState().project.stage.blocks?.blocks?.blocks ?? []).filter((b) => b.type === 'ga_rule').length;
  });

const node = (page: Page, name: string) => page.locator('.map-node', { has: page.locator('.map-node-name', { hasText: new RegExp(`^${name}$`) }) });

test("a game's characters are on the map, and picking one aims the next change at it", async ({ page }) => {
  await openDemo(page);
  // The world and each character: its drawing and its name (its part and what it does are in its name for screen readers).
  await expect(page.locator('.map-node')).toHaveCount(5);
  await expect(page.locator('.map-node.world')).toHaveAttribute('aria-label', /the world/);
  await expect(node(page, 'Whale')).toHaveAttribute('aria-label', /^Whale, you/);
  await expect(node(page, 'Whale').locator('.map-node-figure img')).toHaveAttribute('src', /^data:image\//);
  // What happens when they meet shows only for the picked character: hand-drawn arrows and words.
  await expect(page.locator('.map-sketch-line')).toHaveCount(0);
  // No blocks in sight.
  await expect(page.locator('.blocklyMainBackground')).toBeHidden();

  await node(page, 'Whale').click();
  await expect(page.locator('.map-sketch-line')).not.toHaveCount(0);
  await expect(page.locator('.map-note').first()).not.toBeEmpty();
  await expect(node(page, 'Whale')).toHaveAttribute('aria-pressed', 'true');
  // Its sheet opens in the panel under the stage (never over the map).
  const sheet = page.locator('.side-panel .sheet', { hasText: 'Whale' });
  await expect(sheet).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Whale' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Changing Whale: let go' })).toBeVisible();
  await expect(page.getByLabel('Change Whale')).toBeFocused();
  // Escape lets go.
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Versions/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Change something in the game')).toBeVisible();

  // Arrow keys move between characters; Enter picks one.
  await node(page, 'Whale').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.map-node:focus')).toHaveCount(1);
  await expect(node(page, 'Whale')).not.toBeFocused();

  // Look inside: its rules and its code, over the map.
  await node(page, 'Whale').click();
  await page.locator('.side-panel .sheet').getByRole('button', { name: 'Look inside' }).click();
  const inside = page.getByRole('dialog', { name: 'Inside Whale' });
  await expect(inside).toBeVisible();
  // Never the old blocks editor: its rules in words, and its code.
  await expect(page.locator('.blocklyMainBackground')).toBeHidden();
  await inside.getByRole('tab', { name: 'Code' }).click();
  await expect(inside.locator('.codeview-code')).toContainText('class Whale');
  await page.keyboard.press('Escape');
  await expect(inside).toHaveCount(0);
  // (Escape closed only the code: Whale is still picked.)
  await expect(node(page, 'Whale')).toHaveAttribute('aria-pressed', 'true');
});

test('every change is a version; going back to one keeps the others', async ({ page }) => {
  const calls: Call[] = [];
  await mockModel(page, calls);
  await openDemo(page);
  await expect(page.locator('.map-node')).toHaveCount(5);
  // No suggestions: the ideas are the author's.
  await expect(page.locator('.change-idea')).toHaveCount(0);
  // An empty change doesn't do anything but say what to do.
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(page.getByLabel('Change something in the game')).toHaveAttribute('placeholder', 'Type a change first');
  await expect(page.getByLabel('Change something in the game')).toBeFocused();
  const rulesBefore = await ruleCount(page);

  await node(page, 'Whale').click();
  await page.getByLabel('Change Whale').fill('make it glow in the dark');
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await expect.poll(() => calls.length, { timeout: 30_000 }).toBe(1);
  // The change goes to the picked character.
  expect(calls[0].user).toContain('rule: [Whale: make it glow in the dark]');
  expect(calls[0].user).toContain('The author picked "Whale" before typing this change');
  await expect.poll(async () => (await gameFrame(page)).evaluate(() => Boolean((window as unknown as { __wish?: boolean }).__wish)), { timeout: 30_000 }).toBe(true);

  // Two versions: the game as it was, and the change (marked with the character it went to).
  await page.getByRole('tab', { name: /Versions/ }).click();
  const versions = page.getByRole('region', { name: 'Versions' }).locator('.version');
  await expect(versions).toHaveCount(2);
  await expect(versions.nth(0)).toContainText('make it glow in the dark');
  await expect(versions.nth(0).locator('.version-aim')).toHaveText('Whale');
  await expect(versions.nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(versions.nth(1)).toContainText('Where it started');
  // The map has the new note.
  await expect(node(page, 'Whale')).toHaveAttribute('aria-label', /glows in the dark/);
  // Its stage is pictured a moment after it plays.
  await expect(versions.nth(0).locator('.version-thumb img')).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 10_000 });

  // Back to where it started: the change is gone from the game, but its version stays, and the map says so.
  await versions.nth(1).click();
  await expect(versions.nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.map-banner')).toContainText('Viewing an earlier version');
  await expect(versions).toHaveCount(2);
  await expect(node(page, 'Whale')).not.toHaveAttribute('aria-label', /glows in the dark/);
  expect(await ruleCount(page)).toBe(rulesBefore);
  // And forward again, to the change (from the banner).
  await page.locator('.map-banner').getByRole('button', { name: 'Back to latest' }).click();
  await expect(page.locator('.map-banner')).toHaveCount(0);
  await expect(versions.nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(node(page, 'Whale')).toHaveAttribute('aria-label', /glows in the dark/);
  expect(await ruleCount(page)).toBe(rulesBefore + 1);
  // No more requests: going back and forth builds nothing.
  expect(calls).toHaveLength(1);
});

test('arriving sprites do not change the viewport or scroll range, large casts still scroll', async ({page}) => {
  await openDemo(page);
  await page.locator('.map-node').first().waitFor();
  const sizes = await page.evaluate(async () => {
    const mat = document.querySelector<HTMLElement>('.map-mat')!;
    const store = (window as unknown as { __ambleStore: typeof import('../src/store').useStore }).__ambleStore;
    const show = (n: number) => store.getState().setCompile({
      status: 'running', progress: { stage: 'assets', message: 'Drawing', preview: {
        drawings: Array.from({length:n}, (_, i) => ({ target: 'New ' + i, name: 'icon', done: true, kind: 'costume' as const, svg: '<svg viewBox="0 0 10 10"><circle r="4" /></svg>' })),
      } },
    });
    const sizes = new Set<string>();
    const sample = () => sizes.add([mat.clientWidth, mat.clientHeight, mat.scrollWidth, mat.scrollHeight].join(','));
    const tick = () => new Promise(requestAnimationFrame);
    await tick(); await tick();
    sample();
    for (let n = 1; n <= 3; n++) {
      show(n);
      const start = performance.now();
      do { await tick(); sample(); } while (performance.now() - start < 550);
    }
    show(50);
    await tick(); await tick();
    mat.scrollTop = mat.scrollHeight;
    return { count: mat.querySelectorAll('.map-node').length, ranges: [...sizes], scroll: mat.scrollTop };
  });
  expect(sizes.count).toBeGreaterThanOrEqual(50);
  expect(sizes.ranges).toHaveLength(1);
  expect(sizes.scroll).toBeGreaterThan(0);
});

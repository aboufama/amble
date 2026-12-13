import { chooseLook } from './creation';
import { expect, test, type Frame, type Page } from '@playwright/test';

/**
 * A 3D game is a page the model writes whole (src/compiler/page.ts): one request for the page, which
 * then runs in the player's locked frame with Three.js from Amble; a change is a few edits to it.
 * (The model is a mock of the OpenAI API: it writes a small page with a spinning box.)
 */

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem('amble:view', 'map');
    localStorage.setItem('amble:settings', JSON.stringify({ apiKey: 'sk-test' }));
  }),
);

const sse = (content: string) => [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: 'stop' }] })}\n\n`, 'data: [DONE]\n\n'].join('');

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Box Parade</title>
<script type="application/json" id="amble-game">
{ "howToPlay": "Arrows to turn the box", "world": { "name": "Blue Room", "does": ["one light"] },
  "characters": [ { "name": "Box", "role": "you", "does": ["spins"], "meets": [{ "who": "Star", "then": "collects it: +1" }] }, { "name": "Star", "role": "the prize", "does": ["waits"], "meets": [] } ] }
</script>
<style>html, body { margin: 0; height: 100%; background: #123; } canvas { display: block; }</style>
</head>
<body>
<svg id="amble-icons" width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol data-name="Box" viewBox="0 0 64 64"><rect x="14" y="14" width="36" height="36" fill="#e9a23b"/></symbol>
  <symbol data-name="Star" viewBox="0 0 64 64"><circle cx="32" cy="32" r="18" fill="#ffe27a"/></symbol>
</svg>
<script type="module">
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
const renderer = new THREE.WebGLRenderer({ antialias: true });
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#2a5db0');
const camera = new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 50);
camera.position.z = 4;
const makeBox = () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new RoundedBoxGeometry(1.4, 1.4, 1.4, 4, 0.2), new THREE.MeshNormalMaterial())); return g; };
const makeStar = () => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), new THREE.MeshStandardMaterial({ color: '#ffe27a' })); m.position.y = 0.5; g.add(m); return g; };
window.ambleModels = { Box: makeBox, Star: makeStar };
const box = makeBox();
scene.add(box);
const speed = 1;
let frames = 0;
window.__keys = [];
window.addEventListener('keydown', (e) => window.__keys.push(e.code));
localStorage.setItem('best', '3');
function fit() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', fit);
fit();
function tick() {
  requestAnimationFrame(tick);
  frames++;
  window.__page = { frames, speed, three: THREE.REVISION, best: localStorage.getItem('best') };
  box.rotation.y += 0.02 * speed;
  renderer.render(scene, camera);
}
tick();
</script>
</body>
</html>`;

const EDIT = `<<<<<<< FIND
const speed = 1;
=======
const speed = 5;
>>>>>>> END`;

interface Call {
  kind: 'ask' | 'page' | 'edit' | 'other';
  system: string;
  user: string;
}

async function mockModel(page: Page, calls: Call[], editReply: (call: Call) => string = () => EDIT, asks: object = { questions: [], starters: [] }, built: string = PAGE) {
  await page.route('https://api.openai.com/v1/**', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}');
    const name: string = body.response_format?.json_schema?.name ?? '';
    const system: string = body.messages?.[0]?.content ?? '';
    const user: string = body.messages?.[1]?.content ?? '';
    const kind: Call['kind'] = name === 'amble_ask' ? 'ask' : name ? 'other' : /^You change a 3D game/.test(system) ? 'edit' : 'page';
    calls.push({ kind, system, user });
    const reply = kind === 'ask' ? JSON.stringify(asks) : kind === 'page' ? built : kind === 'edit' ? editReply({ kind, system, user }) : '{}';
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: sse(reply) });
  });
}

async function gameFrame(page: Page): Promise<Frame> {
  const handle = await page.waitForSelector('iframe.player-frame');
  return (await handle.contentFrame())!;
}

type Running = { frames: number; speed: number; three: string; best: string | null } | undefined;
const running = async (page: Page): Promise<Running> => (await gameFrame(page)).evaluate(() => (window as unknown as { __page?: Running }).__page).catch(() => undefined);
const editor = (page: Page) =>
  page.evaluate(() => {
    type S = { __ambleStore: { getState(): { compile: { status: string; error: string | null }; run: { state: string; errors: unknown[] }; project: { title: string; mode: string; compiled: { page?: string; sprites: Array<{ name: string }>; assets: unknown[]; map?: Array<{ name: string }> } | null } } } };
    const s = (window as unknown as S).__ambleStore.getState();
    return { build: s.compile.status, why: s.compile.error ?? '', run: s.run.state, errors: s.run.errors.length, title: s.project.title, mode: s.project.mode, page: s.project.compiled?.page ?? '', cast: s.project.compiled?.sprites.map((x) => x.name) ?? [], portraits: s.project.compiled?.assets.length ?? 0, map: s.project.compiled?.map?.map((n) => n.name) ?? [] };
  });

test("a page game can't take the stage to another site", async ({ page }) => {
  const calls: Call[] = [];
  await mockModel(page, calls);
  // (Nothing here reaches the real example.com: had the frame gone there, it would have got this page.)
  const reached: string[] = [];
  await page.route('https://example.com/**', async (route) => {
    reached.push(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Elsewhere</title><p>elsewhere</p>' });
  });
  let posts = 0;
  page.on('request', req => { if (req.method() === 'POST' && req.url().includes('/api/hub')) posts++; });
  const opened = await page.goto('/#home');
  // Amble's page says which frames it may hold (its own documents only), and that no other site may frame it.
  expect(opened!.headers()['content-security-policy']).toBe("frame-src 'self' blob: data:; frame-ancestors 'self'");
  expect(opened!.headers()['x-content-type-options']).toBe('nosniff');
  expect(opened!.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
  const home = page.getByRole('region', { name: 'Home' });
  await home.getByRole('button', { name: 'Public', exact: true }).click();
  await expect(home.getByRole('button', { name: 'Private', exact: true })).toBeVisible();
  await home.getByLabel('What do you want to make?').fill('a box that spins in a blue room');
  await home.getByRole('button', { name: 'Make my game' }).click();
  await chooseLook(page, '3D', 'felt clouds and copper trees');
  await expect.poll(async () => (await editor(page)).build, { timeout: 40_000 }).toBe('done');
  await expect.poll(async () => (await running(page))?.frames ?? 0, { timeout: 30_000 }).toBeGreaterThan(10);

  // The frame's own head comes first, with the lock at its top; the page's <html> and <head> fold into it.
  const frame = await gameFrame(page);
  const shape = await frame.evaluate(() => ({ url: location.href, heads: document.querySelectorAll('head').length, first: document.head.firstElementChild?.getAttribute('http-equiv') ?? '', title: document.title, lang: document.documentElement.lang }));
  expect(shape).toEqual({ url: 'about:srcdoc', heads: 1, first: 'Content-Security-Policy', title: 'Box Parade', lang: 'en' });

  // The game sends its own frame to another site: the frame doesn't get there.
  await frame.evaluate(() => void (location.href = 'https://example.com/')).catch(() => undefined);
  await page.waitForTimeout(1000);
  // (Chromium puts its own "blocked" page in the frame: the game is off the stage until Play, and nothing else is on it.)
  expect((await gameFrame(page)).url()).toMatch(/^(about:srcdoc|chrome-error:\/\/chromewebdata\/)$/);
  expect(reached).toEqual([]);
  expect(await (await gameFrame(page)).evaluate(() => document.title).catch(() => '')).not.toBe('Elsewhere');
  expect(page.url()).toContain('localhost');
  await expect(page.locator('.topbar .visibility-eye')).toHaveText('Private');
  expect(posts).toBe(0);

  // The editor is as it was, and Play puts the game back on the stage from its start.
  expect(await editor(page)).toMatchObject({ build: 'done', title: 'Box Parade' });
  await page.getByRole('button', { name: /^(Restart|Play)$/ }).click();
  await expect.poll(async () => (await running(page))?.frames ?? 0, { timeout: 30_000 }).toBeGreaterThan(10);
  expect((await gameFrame(page)).url()).toBe('about:srcdoc');
});

/** The player on its own (dev/engine3d-test.html keeps what it reports in __events), to hand it pages no model would write. */
type Lab = { __host: { load(pkg: unknown, start: boolean): void; greenFlag(): void; snapshot(): Promise<string | null> }; __events: Array<{ state?: string; loaded?: boolean; error?: { message: string; phase: string } }> };
async function openPlayer(page: Page) {
  await page.goto('/dev/engine3d-test.html');
  await page.waitForFunction(() => (window as unknown as Lab).__host);
}
/** Loads a page game there, and says what is noted in storage right then. */
const loadPage = (page: Page, html: string, start: boolean) =>
  page.evaluate(
    ([p, s]) => {
      (window as unknown as Lab).__host.load({ mode: '3d', title: 'Box Parade', targets: [], page: p }, s);
      return localStorage.getItem('amble:loading');
    },
    [html, start] as const,
  );
const reported = (page: Page) => page.evaluate(() => (window as unknown as Lab).__events);
const loads = async (page: Page) => (await reported(page)).filter((e) => e.loaded).length;

test('a page game that never finished loading last time waits for Play', async ({ page }) => {
  const noted = () => page.evaluate(() => localStorage.getItem('amble:loading'));
  // While the page loads it is noted in storage; once it has loaded, the note is gone.
  await openPlayer(page);
  const note = await loadPage(page, PAGE, false);
  expect(note).toBeTruthy();
  await expect.poll(() => loads(page), { timeout: 30_000 }).toBe(1);
  expect(await noted()).toBeNull();
  expect((await reported(page)).filter((e) => e.error)).toEqual([]);

  // A visit that never got that far (the page hung the editor) leaves its note. The next visit doesn't load the page.
  await page.evaluate((n) => localStorage.setItem('amble:loading', n), note!);
  await openPlayer(page);
  expect(await loadPage(page, PAGE, false)).toBeNull();
  expect((await reported(page)).filter((e) => e.error).map((e) => e.error)).toEqual([{ message: 'This game stopped responding last time. Ask for a fix, or go back to an earlier version.', phase: 'load' }]);
  expect((await reported(page)).filter((e) => e.state).at(-1)).toEqual({ state: 'stopped' });
  expect(await page.locator('iframe.player-frame').getAttribute('srcdoc')).not.toContain('Box Parade');
  // The stage showing it again by itself changes nothing.
  await loadPage(page, PAGE, false);
  expect(await page.locator('iframe.player-frame').getAttribute('srcdoc')).not.toContain('Box Parade');
  expect((await reported(page)).filter((e) => e.error)).toHaveLength(1);
  // Play tries once more.
  await page.evaluate(() => (window as unknown as Lab).__host.greenFlag());
  await expect.poll(() => loads(page), { timeout: 30_000 }).toBe(1);
  await expect.poll(async () => (await running(page))?.frames ?? 0, { timeout: 30_000 }).toBeGreaterThan(3);
  expect(await noted()).toBeNull();
});

test("a stranger's page game is locked from its first character, and only a picture comes back as its picture", async ({ page }) => {
  // (Nothing here reaches the real example.com: a request that got out of the frame would be answered here, and counted.)
  const reached: string[] = [];
  await page.route('https://example.com/**', async (route) => {
    reached.push(route.request().url());
    await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'text/plain', body: 'elsewhere' });
  });
  await openPlayer(page);
  // Its first <head> is in a comment, and a script follows at once: the lock is there before either.
  await loadPage(page, `<!--<head>--><script>window.__early = fetch('https://example.com/').then(() => 'reached', () => 'blocked');</script>\n${PAGE}`, true);
  await expect.poll(() => loads(page), { timeout: 30_000 }).toBe(1);
  expect(await (await gameFrame(page)).evaluate(() => (window as unknown as { __early: Promise<string> }).__early)).toBe('blocked');
  expect(reached).toEqual([]);
  // (And the game under it plays as ever.)
  await expect.poll(async () => (await running(page))?.frames ?? 0, { timeout: 30_000 }).toBeGreaterThan(3);

  // Its picture is a JPEG the frame drew. A page that answers with an address instead gets nothing shown.
  expect(await page.evaluate(() => (window as unknown as Lab).__host.snapshot())).toMatch(/^data:image\/jpeg;base64,/);
  await loadPage(page, PAGE.replace('const speed = 1;', "const speed = 1;\nHTMLCanvasElement.prototype.toDataURL = () => 'https://example.com/picture.jpg';"), true);
  await expect.poll(() => loads(page), { timeout: 30_000 }).toBe(2);
  expect(await page.evaluate(() => (window as unknown as Lab).__host.snapshot())).toBeNull();
});

// Check every mutation, including the interval before the page has rendered its models.
async function watchPortraits(page: Page) {
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      for (const img of document.querySelectorAll<HTMLImageElement>('.map-node:not(.world) .map-node-figure img')) {
        if (!img.src.startsWith('data:image/png;base64,')) document.body.dataset.flatPortrait = 'seen';
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  });
}

test('a 3D game is one page the model writes: it plays in the locked frame, its characters are on the map, and a change edits it', async ({ page }) => {
  const calls: Call[] = [];
  await mockModel(page, calls);
  await page.goto('/#home');
  const home = page.getByRole('region', { name: 'Home' });
  await home.getByLabel('What do you want to make?').fill('a box that spins in a blue room');
  await home.getByRole('button', { name: 'Make my game' }).click();
  await watchPortraits(page);
  await chooseLook(page, '3D', 'felt clouds and copper trees');

  // One request for the whole page (after the questions, of which there are none here), and nothing drawn apart.
  await expect.poll(async () => (await editor(page)).build, { timeout: 40_000 }).toBe('done');
  expect(calls.map((c) => c.kind)).toEqual(['ask', 'page']);
  expect(calls[1].system).toContain('ONE self-contained HTML page');
  expect(calls[1].user).toContain('a box that spins in a blue room');
  expect(calls[1].user).toContain('felt clouds and copper trees');
  expect(calls[1].user).toContain('Size: Wild');
  const built = await editor(page);
  expect(built).toMatchObject({ title: 'Box Parade', mode: '3d', cast: ['Box', 'Star'], portraits: 2, map: ['World: Blue Room', 'Box', 'Star'] });
  expect(built.page).toContain("import * as THREE from 'three';");

  // It runs: Three.js (and an add-on) came from Amble, storage has a stand-in, and nothing went wrong.
  await expect.poll(async () => (await running(page))?.frames ?? 0, { timeout: 30_000 }).toBeGreaterThan(10);
  const first = (await running(page))!;
  expect(first).toMatchObject({ speed: 1, best: '3' });
  expect(Number(first.three)).toBeGreaterThan(150);
  expect((await editor(page)).errors).toBe(0);
  // The frame is locked like every Amble game: nothing reaches the network from inside it.
  const frame = await gameFrame(page);
  expect(await frame.evaluate(() => fetch('https://example.com/').then(() => 'reached', () => 'blocked'))).toBe('blocked');
  // Keys pressed in the editor reach the game.
  await page.locator('.stage-shell').click();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => frame.evaluate(() => (window as unknown as { __keys: string[] }).__keys.includes('ArrowLeft'))).toBe(true);

  // Its characters are on the map, by their portraits; the world is there too.
  const node = (name: string) => page.locator('.map-node', { has: page.locator('.map-node-name', { hasText: new RegExp(`^${name}$`) }) });
  await expect(node('Box').locator('img')).toBeVisible();
  await expect(node('Star').locator('img')).toBeVisible();
  await expect(node('Blue Room')).toBeVisible();
  // Each one is the game's own 3D model, drawn alone by the page's frame (not the flat portrait the page came with): a
  // picture with the model in it, on a clear background.
  for (const name of ['Box', 'Star']) {
    await expect(node(name).locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
    const drawn = await node(name).locator('img').evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, c.width, c.height).data;
      let solid = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] > 200) solid++;
      return { size: c.width, corner: px[3], solid: solid / (px.length / 4) };
    });
    expect(drawn.size).toBe(320);
    expect(drawn.corner).toBe(0);
    expect(drawn.solid).toBeGreaterThan(0.08);
    expect(drawn.solid).toBeLessThan(0.9);
  }
  // The game on the stage is as it was: one box in it, and no errors.
  expect((await editor(page)).errors).toBe(0);

  // Stop holds it still; Play starts it over from its first frame.
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(async () => (await editor(page)).run).toBe('stopped');
  // (A page stopped while it plays draws the few frames it is let, about a tenth of a second, and then holds.)
  await page.waitForTimeout(400);
  const held = (await running(page))!.frames;
  await page.waitForTimeout(500);
  expect((await running(page))!.frames - held).toBeLessThan(3);

  // A change is a request for edits to the page, and the game plays again with it.
  const change = page.getByPlaceholder(/Change something/);
  await change.fill('make it spin much faster');
  await change.press('Enter');
  await expect.poll(async () => (await editor(page)).page.includes('const speed = 5;'), { timeout: 40_000 }).toBe(true);
  expect(calls.map((c) => c.kind)).toEqual(['ask', 'page', 'edit']);
  expect(calls[2].user).toContain('make it spin much faster');
  expect(calls[2].user).toContain('const speed = 1;');
  await expect.poll(async () => (await running(page))?.speed, { timeout: 30_000 }).toBe(5);
  expect((await editor(page)).errors).toBe(0);
  await expect(page.locator('body')).not.toHaveAttribute('data-flat-portrait', 'seen');
});

// A change that leaves the game unable to run: it calls something that isn't there.
const BREAKS = `<<<<<<< FIND
const speed = 1;
=======
const speed = 5;
explode();
>>>>>>> END`;

const MENDS = `<<<<<<< FIND
explode();
=======
>>>>>>> END`;

/** Makes the box game from Home and waits until it is built and playing. */
async function makeBoxGame(page: Page) {
  await page.goto('/#home');
  const home = page.getByRole('region', { name: 'Home' });
  await home.getByLabel('What do you want to make?').fill('a box that spins in a blue room');
  await home.getByRole('button', { name: 'Make my game' }).click();
  await chooseLook(page, '3D', 'felt clouds and copper trees');
  await expect.poll(async () => (await editor(page)).build, { timeout: 40_000 }).toBe('done');
  await expect.poll(async () => (await running(page))?.frames ?? 0, { timeout: 30_000 }).toBeGreaterThan(10);
}

test('a game is not handed over with an error in it: what goes wrong when it is tried is put right first', async ({ page }) => {
  const calls: Call[] = [];
  // The change breaks the game; told what went wrong, the model takes the bad line out.
  await mockModel(page, calls, (call) => (/goes wrong/.test(call.user) ? MENDS : BREAKS));
  await makeBoxGame(page);
  const change = page.getByPlaceholder(/Change something/);
  await change.fill('make it spin much faster');
  await change.press('Enter');
  await expect.poll(async () => (await editor(page)).page.includes('const speed = 5;'), { timeout: 60_000 }).toBe(true);
  // Tried out of sight, it failed; the fix was asked for with what went wrong and the line it happened on.
  const edits = calls.filter((c) => c.kind === 'edit');
  expect(edits).toHaveLength(2);
  expect(edits[1].user).toContain('explode is not defined');
  expect(edits[1].user).toContain('(at: explode();)');
  // The game that reached the stage is the mended one: it plays, and nothing went wrong on the way.
  const built = await editor(page);
  expect(built.page).not.toContain('explode()');
  await expect.poll(async () => (await running(page))?.speed, { timeout: 30_000 }).toBe(5);
  expect((await editor(page)).errors).toBe(0);
});

test("a change that can't be made to work is not kept: the game stays as it was", async ({ page }) => {
  const calls: Call[] = [];
  // The change breaks the game, and nothing that comes back for the fix can be used.
  await mockModel(page, calls, (call) => (/goes wrong/.test(call.user) ? 'I am not sure how to fix that.' : BREAKS));
  await makeBoxGame(page);
  const change = page.getByPlaceholder(/Change something/);
  await change.fill('make it spin much faster');
  await change.press('Enter');
  await expect.poll(async () => (await editor(page)).build, { timeout: 90_000 }).toBe('error');
  const after = await editor(page);
  expect(after.why).toBe("That change broke the game, so it wasn't kept. Try saying it another way.");
  // Asked to be put right three times over (each asked twice, as no edits came back), then given up on.
  expect(calls.filter((c) => c.kind === 'edit')).toHaveLength(7);
  // The game is the one from before, still playing, with nothing wrong.
  expect(after.page).toContain('const speed = 1;');
  expect(after.page).not.toContain('explode()');
  expect((await running(page))?.speed).toBe(1);
  expect(after.errors).toBe(0);
});

// The author's answer, added to the game that was written while they answered.
const ANSWERED = `<<<<<<< FIND
const speed = 1;
=======
const speed = 2; // Boxy spins
>>>>>>> END`;

test('a 3D game is written while its questions are answered, and the answers are added to it', async ({ page }) => {
  await page.addInitScript(() => {
    if (window === window.top) (window as unknown as { __ambleHarness: object }).__ambleHarness = { writeAhead: true };
  });
  const calls: Call[] = [];
  const modelsOnly = PAGE.replace(/<svg id="amble-icons"[\s\S]*?<\/svg>/, '');
  await mockModel(page, calls, () => ANSWERED, { questions: [{ ask: 'What is the box called?', choices: [] }], starters: [] }, modelsOnly);
  await page.goto('/#home');
  const home = page.getByRole('region', { name: 'Home' });
  await home.getByLabel('What do you want to make?').fill('a box that spins in a blue room');
  await home.getByRole('button', { name: 'Make my game' }).click();
  await watchPortraits(page);
  await chooseLook(page, '3D', 'felt clouds and copper trees');

  // The question is up and nothing is answered, and the game is already being written, from the idea alone.
  const dialog = page.getByRole('dialog', { name: 'Questions about your game' });
  await expect(dialog).toContainText('What is the box called?');
  await expect.poll(() => calls.map((c) => c.kind)).toEqual(['ask', 'page']);
  expect(calls[1].user).toContain('a box that spins in a blue room');
  expect(calls[1].user).toContain('felt clouds and copper trees');
  expect(calls[1].user).toContain('Size: Wild');
  expect(calls[1].user).toContain('## Their answers come later');
  expect(calls[1].user).toContain('- What is the box called?');
  // Its characters land on the map behind the question, and then their own 3D models, drawn from the page.
  const node = (name: string) => page.locator('.map-node', { has: page.locator('.map-node-name', { hasText: new RegExp(`^${name}$`) }) });
  await expect(node('Box')).toBeVisible();
  await expect(node('Star')).toBeVisible();
  for (const name of ['Box', 'Star']) await expect(node(name).locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/, { timeout: 20_000 });
  await expect(dialog).toBeVisible();
  expect((await editor(page)).build).toBe('running');
  expect((await editor(page)).page).toBe('');

  // The answer is in: it is added to the page that is already written, as a change. Nothing is written twice.
  await dialog.getByLabel('What is the box called?').fill('Boxy');
  await dialog.getByRole('button', { name: 'Build my game' }).click();
  await expect.poll(async () => (await editor(page)).build, { timeout: 60_000 }).toBe('done');
  expect(calls.map((c) => c.kind)).toEqual(['ask', 'page', 'edit']);
  expect(calls[2].user).toContain('its author answered these questions');
  expect(calls[2].user).toContain('What is the box called? Boxy.');
  expect(calls[2].user).toContain('const speed = 1;');
  const built = await editor(page);
  expect(built.portraits).toBe(0);
  expect(built.page).toContain('const speed = 2; // Boxy spins');
  expect(built.cast).toEqual(['Box', 'Star']);
  await expect.poll(async () => (await running(page))?.speed, { timeout: 30_000 }).toBe(2);
  expect((await editor(page)).errors).toBe(0);
  for (const name of ['Box', 'Star']) await expect(node(name).locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect(page.locator('body')).not.toHaveAttribute('data-flat-portrait', 'seen');
});

// A game with a fault no trial finds: it only goes wrong when X is pressed.
const FAULTY = PAGE.replace("window.addEventListener('keydown', (e) => window.__keys.push(e.code));", "window.addEventListener('keydown', (e) => { window.__keys.push(e.code); if (e.code === 'KeyX') explode(); });");
const MENDS_X = `<<<<<<< FIND
if (e.code === 'KeyX') explode();
=======
if (e.code === 'KeyX') window.__mended = true;
>>>>>>> END`;

test('a 3D game that goes wrong while it is played is put right by itself, and starts again', async ({ page }) => {
  const calls: Call[] = [];
  await mockModel(page, calls, () => MENDS_X, undefined, FAULTY);
  expect(FAULTY).toContain('explode()');
  await makeBoxGame(page);
  // Tried before it was handed over, and nothing went wrong then: no fix was asked for.
  expect(calls.map((c) => c.kind)).toEqual(['ask', 'page']);
  expect((await editor(page)).errors).toBe(0);

  // The player presses X: the game breaks. Nobody presses Fix.
  await page.locator('.stage-shell').click();
  await page.keyboard.press('x');
  await expect.poll(() => calls.filter((c) => c.kind === 'edit').length, { timeout: 20_000 }).toBe(1);
  const fix = calls.find((c) => c.kind === 'edit')!;
  expect(fix.user).toContain('explode is not defined');
  expect(fix.user).toContain("(at: window.addEventListener('keydown'");
  // Mended, it plays again, with nothing wrong.
  await expect.poll(async () => (await editor(page)).page.includes('window.__mended = true;'), { timeout: 60_000 }).toBe(true);
  await expect.poll(async () => (await editor(page)).build, { timeout: 30_000 }).toBe('done');
  await expect.poll(async () => (await editor(page)).run, { timeout: 30_000 }).toBe('running');
  expect((await editor(page)).errors).toBe(0);
  expect((await editor(page)).page).not.toContain('explode()');
});

test('a silent blank page fails the trial and a working canvas passes without taking focus', async ({ page }) => {
  await page.goto('/#home');
  await expect(page.getByRole('region', { name: 'Home' })).toBeVisible();
  const result = await page.evaluate(async () => {
    const { pageTrial } = await import('/src/compiler/trial.ts' as string);
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    const trial = (script: string) => pageTrial('<html><body><canvas></canvas><script>' + script + '</script></body></html>', undefined, 250);
    const blank = await trial('const ready = true;');
    const visible = await trial("document.querySelector('canvas').getContext('2d').fillRect(0,0,50,50);");
    return { blank, visible, focused: document.activeElement === input };
  });
  expect(result.blank).toEqual([expect.stringContaining('No visible game canvas')]);
  expect(result.visible).toEqual([]);
  expect(result.focused).toBe(true);
});

test('a new game is public by default and making it private retires its link and cover', async ({ page }) => {
  await mockModel(page, []);
  await page.goto('/#home');
  const home = page.getByRole('region', { name: 'Home' });
  await expect(home.getByRole('button', { name: 'Public', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const upload = page.waitForResponse(r => r.url().endsWith('/api/hub') && r.request().method() === 'POST');
  await home.getByLabel('What do you want to make?').fill('a box that spins in a blue room');
  await home.getByRole('button', { name: 'Make my game' }).click();
  await chooseLook(page, '3D', 'felt clouds and copper trees');
  const published = await upload;
  expect(published.status()).toBe(201);
  const { id } = await published.json();
  const url = '/api/hub/' + id;
  await expect(page.locator('.topbar .visibility-eye')).toHaveText('Public');
  expect((await page.request.get(url)).status()).toBe(200);
  expect((await page.request.get(url + '/thumb')).status()).toBe(200);
  await page.getByRole('button', { name: 'Back to your projects' }).click();
  const eye = home.locator('.my-game .visibility-eye');
  await expect(eye).toHaveText('Public');
  await eye.click();
  await page.getByRole('button', { name: 'Make private', exact: true }).click();
  await expect(eye).toHaveText('Private');
  expect((await page.request.get(url)).status()).toBe(404);
  expect((await page.request.get(url + '/thumb')).status()).toBe(404);
  await page.reload();
  await expect(eye).toHaveText('Private');
});

test('fullscreen replay uses the existing game and repeated errors never queue a repair', async ({ page }) => {
  const calls: Call[] = [];
  await mockModel(page, calls, () => MENDS_X, undefined, FAULTY);
  await makeBoxGame(page);
  await page.getByRole('button', { name: 'Full screen', exact: true }).click();
  await page.evaluate(() => {
    const store = (window as unknown as { __ambleStore: typeof import('../src/store').useStore }).__ambleStore;
    store.getState().update(p => { p.compiled!.pieces = []; });
  });
  for (let i = 0; i < 2; i++) {
    await page.locator('.full-screen .play').click();
    await expect.poll(async () => (await running(page))?.frames ?? 0).toBeGreaterThan(3);
    await page.locator('.stage-shell').click();
    await page.keyboard.press('x');
    await page.keyboard.press('x');
    await expect.poll(async () => (await editor(page)).errors).toBe(1);
    await page.waitForTimeout(900);
    expect(calls.map(c => c.kind)).toEqual(['ask', 'page']);
  }
});

test('a real 3D model reaches the map before the rest of the page arrives', async ({ page }) => {
  const registered = PAGE.replace('window.ambleModels = { Box: makeBox, Star: makeStar };',
    'window.ambleModels = {};\nwindow.ambleModels["Box"] = makeBox;\nwindow.ambleModels["Star"] = makeStar;');
  const split = registered.indexOf('window.ambleModels["Star"]');
  await mockModel(page, [], undefined, undefined, registered);
  await page.addInitScript(({ first, last }) => {
    const send = window.fetch;
    window.fetch = async (...args) => {
      const response = await send(...args);
      if (!String(args[0]).endsWith('/chat/completions') || !String(args[1]?.body).includes('self-contained HTML page')) return response;
      const part = (content: string) => new TextEncoder().encode('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content } }] }) + '\n\n');
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(part(first));
          window.addEventListener('finish-page', () => {
            controller.enqueue(part(last));
            controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
            controller.close();
          }, { once: true });
        },
      }), { headers: { 'content-type': 'text/event-stream' } });
    };
  }, { first: registered.slice(0, split), last: registered.slice(split) });
  await page.goto('/#home');
  const home = page.getByRole('region', { name: 'Home' });
  await home.getByLabel('What do you want to make?').fill('box and star');
  await home.getByRole('button', { name: 'Make my game' }).click();
  await watchPortraits(page);
  await chooseLook(page, '3D');
  const mat = page.locator('.map-mat');
  await expect(mat.locator('.map-node').filter({ hasText: 'Box' }).locator('img')).toHaveAttribute('src', /^data:image\/png/);
  expect((await editor(page)).build).toBe('running');
  await expect(mat.locator('.map-node').filter({ hasText: 'Star' }).locator('img')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('finish-page')));
  await expect.poll(async () => (await editor(page)).build, { timeout: 40000 }).toBe('done');
  await expect(mat.locator('.map-node').filter({ hasText: 'Star' }).locator('img')).toBeVisible();
  expect(await page.evaluate(() => document.body.dataset.flatPortrait)).toBeUndefined();
});

test('the menu trial catches clutter, keyboard dead ends and overflow while preserving requested options', async ({ page }) => {
  await page.goto('/#home');
  await expect(page.getByRole('region', { name: 'Home' })).toBeVisible();
  const checks = await page.evaluate(async () => {
    const { pageTrial } = await import('/src/compiler/trial.ts' as string);
    const trial = (extra = '', mode = '', start = true, play = '') => pageTrial(`<html><title>River</title><style>canvas{position:absolute;z-index:-1}</style>
      <body><canvas></canvas><div data-amble-menu="${mode}"><h1>River</h1><button data-amble-start>Ride</button>${extra}</div>${play}
      <script>document.querySelector('canvas').getContext('2d').fillRect(0,0,50,50);
      if(${start}) addEventListener('keydown',e=>{if(e.code==='Enter')document.querySelector('div').hidden=true})</script></body></html>`, undefined, 1050);
    return {
      reward: await pageTrial('<canvas></canvas><script type="module">window.ambleCheck=()=>"A clean landing did not award a heart"</script>', undefined, 800),
      unmarked: await pageTrial('<html><body><h1>River</h1><button>Play</button></body></html>', undefined, 950, undefined, true),
      simple: await trial(), custom: await trial('<button>Practice</button>', 'custom'),
      clutter: await trial('<p>A magical adventure awaits</p><button>Shop</button>'),
      overflow: await trial('<style>h1 {position:absolute;left:500px}</style>'),
      stuck: await trial('', '', false),
      cropped: await trial('', '', true, '<aside hidden><kbd style="position:absolute;left:465px">Space</kbd></aside><script>addEventListener("keydown",()=>document.querySelector("aside").hidden=false)</script>'),
      hidden: await trial('<kbd hidden>Space</kbd><span role="status" class="reader" style="position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden">Controls available</span>'),
    };
  });
  expect(checks.reward.join()).toContain('A clean landing did not award a heart');
  expect(checks.unmarked.join()).toContain('Mark the title');
  expect(checks.simple).toEqual([]);
  expect(checks.custom).toEqual([]);
  expect(checks.clutter.join()).toContain('one action');
  expect(checks.clutter.join()).toContain('subtitles');
  expect(checks.overflow.join()).toContain('inside');
  expect(checks.stuck.join()).toContain('Enter');
  expect(checks.cropped.join()).toContain('entire kbd');
  expect(checks.hidden).toEqual([]);
});

test('a sandbox loads only the requested engine capabilities and exports those independently', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/lib/amble/')) requests.push(url.pathname.split('/').at(-1)!);
  });
  await page.goto('/#home');
  await expect(page.getByRole('region', { name: 'Home' })).toBeVisible();
  const source = await page.evaluate(async () => {
    const { pageDocument } = await import('/src/player/pageFrame.ts' as string);
    const code = '<script type="module">import {fixed} from "amble/1/core";' +
      'const clock=fixed(()=>{},()=>{});clock.frame(0);clock.frame(1000/30);' +
      'document.body.textContent="ticks "+clock.ticks;</script>';
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox','allow-scripts');
    iframe.id = 'runtime';
    iframe.srcdoc = pageDocument('<body>' + code, { origin:location.origin, base:location.origin+'/', run:true });
    document.body.append(iframe);
    return '<body>' + code;
  });
  const frame = page.frameLocator('#runtime');
  await expect(frame.locator('body')).toHaveText('ticks 2');
  expect(requests).toEqual(['core.js']);
  await page.evaluate(async source => {
    const { exportRuntime } = await import('/src/runtime/modules.ts' as string);
    const { standalonePage } = await import('/src/player/pageFrame.ts' as string);
    const html = standalonePage(source.replace('ticks ', 'file '), await exportRuntime(source,'/'));
    (document.getElementById('runtime') as HTMLIFrameElement).srcdoc = html;
  }, source);
  await expect(frame.locator('body')).toHaveText('file 2');
  expect(requests).not.toContain('rigid.js');
  await page.evaluate(async () => {
    const { pageDocument } = await import('/src/player/pageFrame.ts' as string);
    const code = '<body><script type="module">import {physics} from "amble/1/rigid";' +
      'const {world,R,step,dispose}=await physics();const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,4,0));' +
      'world.createCollider(R.ColliderDesc.ball(.25),body);for(let i=0;i<15;i++)step(1/60);document.body.textContent=body.translation().y<4?"falling":"stuck";dispose();</script>';
    (document.getElementById('runtime') as HTMLIFrameElement).srcdoc = pageDocument(code, {origin:location.origin,base:location.origin+'/',run:true});
  });
  await expect(frame.locator('body')).toHaveText('falling', { timeout: 15000 });
  expect(requests.filter(r => r === 'rigid.js')).toHaveLength(1);
  expect(requests).not.toContain('rig.js');
  const exported = await page.evaluate(async () => {
    const { exportRuntime } = await import('/src/runtime/modules.ts' as string);
    return Object.keys(await exportRuntime('import {physics} from "amble/1/rigid"', '/'));
  });
  expect(exported).toEqual(['amble/1/rigid']);
  expect(requests).not.toContain('rig.js');
  await page.evaluate(async () => {
    const { pageDocument } = await import('/src/player/pageFrame.ts' as string);
    const code = '<body><script type="module">import {footPlant} from "amble/1/rig";' +
      'document.body.textContent=footPlant().planted?"pinned":"free";</script>';
    (document.getElementById('runtime') as HTMLIFrameElement).srcdoc = pageDocument(code, {origin:location.origin,base:location.origin+'/',run:true});
  });
  await expect(frame.locator('body')).toHaveText('free');
  expect(requests.filter(r => r === 'rig.js')).toHaveLength(1);
  expect(requests).not.toContain('particles.js');
});

test('a stage expansion takes a separate opt-in, and dismissing a later offer costs no build', async ({ page }) => {
  const calls: Call[] = [];
  let speed = 1;
  await mockModel(page, calls, ({ system }) => {
    const offer = system.includes('@@ OFFER') ? '\n@@ OFFER ' + (speed === 2 ? 'JOURNEY' : 'SELECT') : '';
    const from = speed++;
    return EDIT.replace('speed = 5', 'speed = ' + speed).replace('speed = 1', 'speed = ' + from) + offer;
  });
  await page.goto('/#home');
  const home = page.getByRole('region', { name: 'Home' });
  await home.getByLabel('What do you want to make?').fill('a spinning box puzzle');
  await home.getByRole('button', { name: 'Make my game' }).click();
  await chooseLook(page, '3D', 'copper');
  const change = page.getByPlaceholder(/Change something/);
  const suggest = page.getByRole('group', { name: 'Suggested change' });
  const revise = async (words: string, n: number) => {
    await change.fill(words);
    await change.press('Enter');
    await expect.poll(async () => (await editor(page)).page, { timeout: 45_000 }).toContain('const speed = ' + n);
  };
  await expect.poll(async () => (await editor(page)).build, { timeout: 45_000 }).toBe('done');
  await revise('Smoother motion', 2);
  await expect(suggest).toHaveCount(0);
  await revise('A little faster, it feels like a journey beyond here', 3);
  await expect(suggest).toBeVisible();
  expect(speed).toBe(3);
  await suggest.getByRole('button', { name: 'Build stages' }).click();
  await expect.poll(async () => (await editor(page)).page, { timeout: 45_000 }).toContain('const speed = 4');
  expect(calls.at(-1)?.user).toContain('Build a three-stage journey');
  await expect(suggest).toHaveCount(0);
  await revise('Give the box more weight', 5);
  await expect(suggest).toContainText('revisit unlocked stages');
  const before = (await editor(page)).page;
  await suggest.getByRole('button', { name: 'No thanks' }).click();
  await expect(suggest).toHaveCount(0);
  await expect(change).toBeFocused();
  expect((await editor(page)).page).toBe(before);
  expect(speed).toBe(5);
  await revise('Warm up the lights', 6);
  await expect(suggest).toHaveCount(0);
});

test('a moving camera sees the same solid platform lid from the very first draw', async ({ page }) => {
  await openPlayer(page);
  const warnings: string[] = [];
  page.on('console', message => { if (message.text().includes('PCFSoftShadowMap')) warnings.push(message.text()); });
  await loadPage(page, `<body><script type="module">
    import * as T from 'three';
    const scene = new T.Scene(), camera = new T.PerspectiveCamera(48,1,.1,1900);
    const renderer = new T.WebGLRenderer();
    renderer.setSize(96,96);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    const light = new T.DirectionalLight();
    light.castShadow = true;
    scene.add(light);
    document.body.append(renderer.domElement);
    const base = new T.MeshBasicMaterial({color:0xff0000});
    const plate = new T.MeshBasicMaterial({color:0x00ff00});
    function add(material, w, h, d) {
      const mesh = new T.Mesh(new T.BoxGeometry(w,h,d),material);
      mesh.position.y = .58 - h/2;
      scene.add(mesh);
      return mesh;
    }
    add(base,.7,4,.75);
    add(base,4,.32,3);
    const lid = add(plate,4.1,.086,3.1);
    const gl = renderer.getContext(), pixels = new Uint8Array(16*16*4);
    let wrong = 0;
    for (let i=0; i<10; i++) {
      camera.position.set(1+i*.045,4,2-i*.08);
      camera.lookAt(0,.58,0);
      lid.visible = i !== 5;
      renderer.render(scene,camera);
      gl.readPixels(40,40,16,16,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      for(let j=lid.visible?1:0;j<pixels.length;j+=4) if (pixels[j] !== 255) wrong++;
    }
    document.body.dataset.wrong = String(wrong);
    renderer.dispose();
  </script>`, true);
  await expect.poll(() => loads(page)).toBe(1);
  expect((await reported(page)).filter(e => e.error)).toEqual([]);
  expect(await (await gameFrame(page)).evaluate(() => document.body.dataset.wrong)).toBe('0');
  expect(warnings).toEqual([]);
});

test('the cover uses the visible stage even with larger hidden canvases and a high-DPI minimap', async ({ page }) => {
  await openPlayer(page);
  await loadPage(page, `<body style="margin:0"><script>
    function add(size,css,color) {
      const c=document.createElement('canvas');
      c.width=c.height=size;
      c.style.cssText='position:absolute;top:0;left:0;'+css;
      document.body.append(c);
      const ctx=c.getContext('2d');
      ctx.fillStyle=color;
      ctx.fillRect(0,0,size,size);
    }
    add(120,'width:100%;height:100%','lime');
    add(1024,'display:none','red');
    add(950,'visibility:hidden','red');
    add(800,'opacity:0','red');
    add(700,'left:-900px','red');
    add(512,'width:48px;height:48px','red');
  </script>`, true);
  await expect.poll(() => loads(page)).toBe(1);
  const pixel = await page.evaluate(async () => {
    const img = new Image();
    img.src = (await (window as unknown as Lab).__host.snapshot())!;
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.drawImage(img, 0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  });
  expect(pixel[1]).toBeGreaterThan(245);
  expect(pixel[0]).toBeLessThan(10);
});

test('a public 3D link mounts one playing page and only an explicit restart replaces it', async ({ page }) => {
  const { gzipSync } = await import('node:zlib');
  const { readFileSync } = await import('node:fs');
  const game = JSON.parse(readFileSync('public/demos/sky-whale.amble', 'utf8'));
  Object.assign(game, { mode: '3d', engine3d: 1, title: 'Box Parade', sprites: [] });
  game.stage.blocks = { blocks: { blocks: [] } };
  game.compiled = { mode: '3d', code: [], sprites: [], assets: [], pieces: [], warnings: [], page: PAGE };
  const requests: Call[] = [];
  await mockModel(page, requests);
  await page.route('**/api/hub**', route => new URL(route.request().url()).pathname.endsWith('/box12345')
    ? route.fulfill({ body: gzipSync(JSON.stringify(game)) })
    : route.fulfill({ json: { projects: [] } }));
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const stages: boolean[] = [];
    Object.assign(window, { stages });
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof HTMLIFrameElement && node.matches('.player-frame') && node.srcdoc.includes('window.__page =')) {
          stages.push(node.srcdoc.includes('let running = true;'));
        }
      }
    }).observe(document, { childList:true, subtree:true });
  });
  const stages = () => page.evaluate(() => (window as unknown as { stages:boolean[] }).stages);
  await page.goto('/#play/box12345');
  await expect.poll(stages).toContain(true);
  await expect.poll(async () => (await running(page))?.frames ?? 0).toBeGreaterThan(8);
  expect(await stages()).toEqual([true]);
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await gameFrame(page)).evaluate(() => (window as unknown as { __keys:string[] }).__keys)).toContain('ArrowUp');
  await page.getByRole('button', { name:'Restart', exact:true }).click();
  await expect.poll(stages).toEqual([true, true]);
  expect(requests).toHaveLength(0);

  // A model response for the previous project can still be in flight.
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let editing = false;
  await page.route('https://api.openai.com/v1/**', async route => {
    editing = true;
    await pending;
    await route.fallback();
  });
  const change = page.getByPlaceholder(/Change something/);
  await change.fill('spin faster');
  await change.press('Enter');
  try {
    await expect.poll(() => editing, { timeout: 7000 }).toBe(true);
    await page.evaluate(() => { location.hash = '#play/box12345'; });
    await expect.poll(stages, { timeout: 7000 }).toEqual([true, true, true]);
    await expect.poll(async () => (await running(page))?.frames ?? 0).toBeGreaterThan(8);
  } finally {
    release();
  }
});

test('the writer gets a geometric diagnosis even for a room outside the trial route', async ({ page }) => {
  const calls: Call[] = [];
  // A music game builds the next room up front. Each piano key has an
  // opaque inset underneath its enamel. Only the shared builder needs editing.
  const source = PAGE.replace('const speed = 1;', `const speed = 1;
const recital = new THREE.Group();
recital.visible = false;
scene.add(recital);
function pianoKey(x) {
  const enamel = new THREE.Mesh(new THREE.BoxGeometry(1,.1,4), new THREE.MeshBasicMaterial({color:'white'}));
  const core = new THREE.Mesh(new THREE.BoxGeometry(.92,.5,3.9), new THREE.MeshBasicMaterial({color:'black'}));
  enamel.position.set(x, .45, 0);
  core.position.set(x, .25, 0);
  recital.add(enamel, core);
}
for (let i=0; i<7; i++) pianoKey(i*1.1);`);
  const old = source.slice(source.indexOf('  const core = new THREE.Mesh'), source.indexOf('  recital.add')).trimEnd();
  const corrected = old.replace('(.92,.5,3.9)', '(.92,.4,3.9)').replace('x, .25, 0', 'x, .2, 0');
  const fix = ['<<<<<<< FIND', old, '=======', corrected, '>>>>>>> END'].join('\n');
  await mockModel(page, calls, () => fix, { questions: [], starters: [] }, source);
  await makeBoxGame(page);
  const repairs = calls.filter(c => c.kind === 'edit');
  expect(repairs).toHaveLength(1);
  expect(repairs[0].system).toContain('Give each exposed boundary one visible surface');
  expect(repairs[0].user).toContain('Overlapping opaque faces');
  expect(repairs[0].user).toContain('local position (0, 0.25, 0)');
  expect((await editor(page)).page).toContain('core.position.set(x, .2, 0)');
});

test('first-person look captures only on click, aims through the camera and releases on Escape and stop', async ({ page }) => {
  await page.goto('/#home');
  await expect(page.getByRole('region', { name: 'Home' })).toBeVisible();
  await page.evaluate(async () => {
    const { PlayerHost } = await import('/src/player/host.ts' as string);
    const box = document.createElement('div');
    box.id = 'look-test';
    box.style.cssText = 'position:fixed;inset:0;z-index:999999;background:white';
    document.body.append(box);
    const host = new PlayerHost(box, { onEscape() { box.dataset.escape = 'yes'; } });
    Object.assign(window, { stopLook: () => host.stop() });
    host.load({ title:'Look', targets:[], mode:'3d', page:`<body style="margin:0"><canvas></canvas>
      <script type="module">
      import {mouseLook} from 'amble/1/look';
      import {PerspectiveCamera,Vector3} from 'three';
      const c=document.querySelector('canvas'), camera=new PerspectiveCamera(), look=mouseLook(c,camera);
      let actions=0;
      // Headless Chromium has no system cursor to confine. Drive its
      // native event contract while keeping the real sandbox, camera and input.
      let locked=null;
      Object.defineProperty(document,'pointerLockElement',{get:()=>locked});
      const change=el=>{locked=el;document.dispatchEvent(new Event('pointerlockchange'))};
      c.requestPointerLock=async()=>{if(!navigator.userActivation.isActive)throw Error('gesture required');change(c)};
      document.exitPointerLock=()=>change(null);
      function sample(){
        if(look.take()) actions++;
        const dir=camera.getWorldDirection(new Vector3());
        c.dataset.fallback=String(look.fallback);c.dataset.locked=String(look.locked);c.dataset.actions=String(actions);
        c.dataset.x=String(dir.x);c.dataset.y=String(dir.y);
        requestAnimationFrame(sample)
      }
      document.addEventListener('pointerlockchange',()=>c.dataset.actual=String(document.pointerLockElement===c));
      sample();
      </script>` }, true);
  });
  const box = page.locator('#look-test');
  const c = page.frameLocator('#look-test iframe').locator('canvas');
  await expect(c).toHaveAttribute('data-locked', 'false');
  await c.click();
  await expect(c).toHaveAttribute('data-locked', 'true', { timeout: 3500 });
  await expect(c).toHaveAttribute('data-actions', '0');
  await c.evaluate(el => el.ownerDocument.dispatchEvent(new MouseEvent('mousemove', {movementX:100, movementY:-50})));
  await expect.poll(async () => Number(await c.getAttribute('data-x'))).toBeGreaterThan(0.15);
  await expect.poll(async () => Number(await c.getAttribute('data-y'))).toBeGreaterThan(0.08);
  await page.mouse.down();
  await page.mouse.up();
  await expect(c).toHaveAttribute('data-actions', '1');
  await page.keyboard.press('Escape');
  await expect(c).toHaveAttribute('data-locked', 'false');
  await expect(box).not.toHaveAttribute('data-escape', 'yes');
  await box.evaluate(el => el.requestFullscreen());
  await c.click();
  await expect(c).toHaveAttribute('data-locked', 'true');
  await expect(c).toHaveAttribute('data-actions', '1');
  await page.evaluate(() => (window as unknown as {stopLook():void}).stopLook());
  await expect(c).toHaveAttribute('data-actual', 'false');
  await page.evaluate(() => document.exitFullscreen());
});

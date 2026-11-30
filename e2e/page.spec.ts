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
const box = new THREE.Mesh(new RoundedBoxGeometry(1.4, 1.4, 1.4, 4, 0.2), new THREE.MeshNormalMaterial());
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

async function mockModel(page: Page, calls: Call[]) {
  await page.route('https://api.openai.com/v1/**', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}');
    const name: string = body.response_format?.json_schema?.name ?? '';
    const system: string = body.messages?.[0]?.content ?? '';
    const user: string = body.messages?.[1]?.content ?? '';
    const kind: Call['kind'] = name === 'amble_ask' ? 'ask' : name ? 'other' : /^You change a 3D game/.test(system) ? 'edit' : 'page';
    calls.push({ kind, system, user });
    const reply = kind === 'ask' ? JSON.stringify({ questions: [], starters: [] }) : kind === 'page' ? PAGE : kind === 'edit' ? EDIT : '{}';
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
    type S = { __ambleStore: { getState(): { compile: { status: string }; run: { state: string; errors: unknown[] }; project: { title: string; mode: string; compiled: { page?: string; sprites: Array<{ name: string }>; assets: unknown[]; map?: Array<{ name: string }> } | null } } } };
    const s = (window as unknown as S).__ambleStore.getState();
    return { build: s.compile.status, run: s.run.state, errors: s.run.errors.length, title: s.project.title, mode: s.project.mode, page: s.project.compiled?.page ?? '', cast: s.project.compiled?.sprites.map((x) => x.name) ?? [], portraits: s.project.compiled?.assets.length ?? 0, map: s.project.compiled?.map?.map((n) => n.name) ?? [] };
  });

test('a 3D game is one page the model writes: it plays in the locked frame, its characters are on the map, and a change edits it', async ({ page }) => {
  const calls: Call[] = [];
  await mockModel(page, calls);
  await page.goto('/#home');
  const home = page.getByRole('region', { name: 'Home' });
  await home.getByLabel('What do you want to make?').fill('a box that spins in a blue room');
  await home.getByRole('radio', { name: '3D' }).click();
  await home.getByRole('button', { name: 'Make my game' }).click();

  // One request for the whole page (after the questions, of which there are none here), and nothing drawn apart.
  await expect.poll(async () => (await editor(page)).build, { timeout: 40_000 }).toBe('done');
  expect(calls.map((c) => c.kind)).toEqual(['ask', 'page']);
  expect(calls[1].system).toContain('ONE self-contained HTML page');
  expect(calls[1].user).toContain('a box that spins in a blue room');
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

  // Stop holds it still; Play starts it over from its first frame.
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(async () => (await editor(page)).run).toBe('stopped');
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
});

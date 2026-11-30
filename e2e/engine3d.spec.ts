import { expect, test, type Frame, type Page } from '@playwright/test';

/**
 * The 3D player: a hand-built farm (dev/engine3d-package.ts) loads in the sandboxed player, the
 * hen walks while an arrow is held, picking up an egg works (touching, and the egg breaks into
 * pieces), and the player swaps back to 2D for a 2D package.
 */

type Hen = { x: number; y: number; z: number; onGround: boolean; heading: number; eggs: number };

async function open(page: Page): Promise<Frame> {
  await page.goto('/dev/engine3d-test.html');
  await page.waitForFunction(() => (window as unknown as { __host?: unknown }).__host);
  await page.evaluate(() => {
    const w = window as unknown as { __host: { load(p: unknown, start: boolean): void }; __pkgs: Record<string, unknown> };
    w.__host.load(w.__pkgs.farm, true);
  });
  await page.waitForFunction(() => (window as unknown as { __events: Array<{ loaded?: boolean }> }).__events.some((e) => e.loaded), null, { timeout: 30_000 });
  const frame = page.frames().find((f) => f !== page.mainFrame())!;
  await frame.waitForFunction(() => (window as unknown as { __hen?: unknown }).__hen);
  return frame;
}

const hen = (frame: Frame) => frame.evaluate(() => (window as unknown as { __hen: Hen }).__hen);
const key = (page: Page, phase: 'down' | 'up', k: string) =>
  page.evaluate(([p, name]) => (window as unknown as { __host: { key(p: string, k: string, c: string): void } }).__host.key(p, name, name), [phase, k] as const);

test('the 3D player runs a game: the hero walks while an arrow is held, and touching works', async ({ page }) => {
  const frame = await open(page);
  // The 3D player, not the 2D one.
  expect(await page.locator('#stage iframe').getAttribute('srcdoc')).toContain('amble-player-3d.js');
  expect(await frame.evaluate(() => Boolean((window as unknown as { __amble3d?: unknown }).__amble3d))).toBe(true);

  const start = await hen(frame);
  expect(start.onGround).toBe(true);
  // (Software WebGL in CI draws slowly, and the game's clock slows with it: wait on the game, not the wall.)
  await key(page, 'down', 'ArrowRight');
  await expect.poll(async () => (await hen(frame)).x - start.x, { timeout: 20_000 }).toBeGreaterThan(1.5);
  await key(page, 'up', 'ArrowRight');
  await page.waitForTimeout(300);
  const moved = await hen(frame);
  // Right on the screen is +x (the camera looks from +z).
  expect(Math.abs(moved.z - start.z)).toBeLessThan(0.3);
  expect(moved.heading).toBeGreaterThan(45);

  // Standing still, it stays.
  const still = await hen(frame);
  await page.waitForTimeout(300);
  expect((await hen(frame)).x).toBeCloseTo(still.x, 3);

  // Walking onto an egg: the hen touches it, picks it up, and it breaks into pieces.
  const pieces = await frame.evaluate(() => {
    const g = (window as unknown as { __ambleGame: { sprites(n: string): Array<{ x: number; z: number; visible: boolean }>; sprite(n: string): { setPosition(x: number, z: number): void }; effects: { live: { pieces: number } } } }).__ambleGame;
    const egg = g.sprites('Egg').find((e) => e.visible)!;
    g.sprite('Hen').setPosition(egg.x + 0.1, egg.z);
    return new Promise<number>((resolve) => {
      const check = () => (g.effects.live.pieces > 0 ? resolve(g.effects.live.pieces) : setTimeout(check, 16));
      check();
    });
  });
  expect(pieces).toBeGreaterThan(5);
  await expect.poll(async () => (await hen(frame)).eggs).toBeGreaterThan(0);

  // It drew a world (not a blank canvas): the sky, ground and characters differ.
  // (Software WebGL shares one machine with the other tests' stages: a frame can be caught before it is drawn, so look again.)
  await expect.poll(async () => (await page.locator('#stage').screenshot()).length, { timeout: 20_000 }).toBeGreaterThan(20_000);

  const errors = await page.evaluate(() => (window as unknown as { __events: Array<{ error?: unknown }> }).__events.filter((e) => e.error));
  expect(errors).toEqual([]);
});

test('the player goes back to 2D for a 2D game', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const w = window as unknown as { __host: { load(p: unknown, start: boolean): void }; __events: unknown[] };
    w.__events.length = 0;
    w.__host.load({ mode: '2d', title: '2D', targets: [{ kind: 'stage', name: 'Stage', className: null, code: null, costumes: [], sounds: [], costumeNumber: 1, x: 0, y: 0, z: 0, size: 100, direction: 0, visible: true, rotationStyle: 'all around', layerOrder: 0 }] }, false);
  });
  await page.waitForFunction(() => (window as unknown as { __events: Array<{ loaded?: boolean }> }).__events.some((e) => e.loaded), null, { timeout: 30_000 });
  const src = await page.locator('#stage iframe').getAttribute('srcdoc');
  expect(src).toContain('amble-player.js');
  expect(src).not.toContain('amble-player-3d.js');
  await expect(page.locator('#stage iframe')).toHaveCount(1);
});

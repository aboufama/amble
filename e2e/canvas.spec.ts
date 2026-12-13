import { test, expect } from '@playwright/test';
import { chooseLook } from './creation';

test.use({ storageState: { cookies: [], origins: [] } });

test('a Canvas game repairs a runtime warning, replays, then accepts a change without losing its art', async ({ page }) => {
  await page.addInitScript(() => {
    if (window === window.top) localStorage.setItem('amble:settings', JSON.stringify({ apiKey: 'sk-test' }));
  });
  const prompts: string[] = [];
  await page.route('**/api/hub**', route => route.fulfill({ json: { projects: [] } }));
  await page.route('https://api.openai.com/v1/**', async route => {
    const { messages } = route.request().postDataJSON();
    const canvas = messages[0].content.includes('class Play extends Stage');
    if (canvas) prompts.push(messages[1].content);
    const reply = canvas ? {
      howToPlay: 'Arrows to move',
      cast: [{ name: 'Robin', role: 'you', width: 30, height: 30, svg: prompts.length > 2 ? '' : '<svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="12" fill="#5f1"/></svg>' }],
      code: `class Play extends Stage {
        start(){this.hero=this.spawn('Robin',200,200);this.hud('${prompts.length > 2 ? 'Glowing' : 'Ready'}')}
        update(){this.control(this.hero);if(this.held('right'))this.hud('Moving');${prompts.length === 1 ? "if(this.time>0.1)console.warn('Missing perch');" : ''}}
        draw(c){c.fillStyle='#262041';c.fillRect(0,0,480,360)}
      }`,
    } : { questions: [], starters: [] };
    const content = JSON.stringify(reply);
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
      body: 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n' });
  });
  await page.goto('/?engine=canvas#home');
  const home = page.getByRole('region', { name: 'Home' });
  await home.getByLabel('What do you want to make?').fill('a robin flapping through the forest');
  await home.getByRole('button', { name: 'Make my game' }).click();
  await chooseLook(page, '2D', 'pixel art');
  const stage = page.frameLocator('.stage-frame iframe, iframe.stage-frame').first();
  const hud = stage.locator('.amble-ui__text');
  await expect(hud).toHaveText('Ready', { timeout: 42000 });
  expect(prompts).toHaveLength(2);
  expect(prompts[1]).toContain('Missing perch');
  await stage.locator('canvas').click();
  await page.keyboard.down('ArrowRight');
  await expect(hud).toHaveText('Moving');
  await page.keyboard.up('ArrowRight');
  await page.getByLabel('Change something in the game').fill('Make it glow');
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(hud).toHaveText('Glowing', {timeout: 30000});
  expect(prompts).toHaveLength(3);
  expect(prompts[2]).toContain('Make it glow');
});

for (const runtime of ['engine', 'canvas']) {
  test(`${runtime} finishes clear of the scene and can replay by click and Enter after the loop stops`, async ({ page }) => {
    const code = runtime === 'canvas'
      ? "class Round extends Stage { start(){this.hint('Space to dock')} update(){if(this.pressed('space')) this.end('Ship docked')} }"
      : "class Round extends Stage { start(){this.game.ui.showHint('Space to dock')} onKeyDown(key){if(key==='space') this.game.win('Ship docked')} }";
    const pkg = { title: 'Dock', artStyle: 'pixel', mode: '2d', targets: [{ kind: 'stage', className: 'Round',
      name: 'Stage', costumes: [], sounds: [], costumeNumber: 1, code, x: 0, y: 0, z: 0, size: 100, direction: 90, visible: true, layerOrder: 0 }] };
    await page.setViewportSize({ width: 480, height: 360 });
    await page.route('**/dock.html', route => route.fulfill({ contentType: 'text/html',
      body: `<!doctype html><body><script type="application/json" id="amble-package">${JSON.stringify(pkg)}</script><script type="module" src="/src/${runtime}/index.ts"></script>` }));
    await page.goto('/dock.html');
    if (runtime === 'engine') await page.locator('.amble-start button').click();
    const hint = page.getByText('Space to dock', { exact: true });
    const replay = page.getByRole('button', { name: 'Play again', exact: true });
    for (const method of ['click', 'enter']) {
      await expect(hint).toBeVisible();
      await page.keyboard.press('Space');
      await expect(page.getByRole('status')).toContainText('Ship docked');
      await expect(hint).toHaveCount(0);
      await expect(replay).toBeVisible();
      const bounds = await page.locator('.amble-ui__banner').boundingBox();
      expect(bounds!.y).toBeGreaterThan(235);
      expect(bounds!.x).toBeGreaterThan(0);
      expect(bounds!.x + bounds!.width).toBeLessThan(480);
      if (method === 'click') await replay.click();
      else await page.keyboard.press('Enter');
      await expect(replay).toHaveCount(0);
      await expect(hint).toBeVisible();
    }
  });
}

test('Phaser trial flags a duplicate movement step and accepts the corrected version in the same game', async ({ page }) => {
  await page.goto('/#home');
  await expect(page.getByRole('region', { name: 'Home' })).toBeVisible();
  const result = await page.evaluate(async () => {
    const { newProject } = await import('/src/project/defaults.ts' as string);
    const { trialRun } = await import('/src/compiler/trial.ts' as string);
    const p = newProject(), hero = p.sprites[0];
    const play = async (extra: string) => {
      const runSource = 'class Player extends Sprite {start(){this.velocity.x=120} update(dt){' + extra + '}}';
      p.compiled = { code: [{targetId:hero.id, className:'Player', runSource}], sprites:[], assets:[] };
      return await trialRun(p, 1);
    };
    return { broken: await play('this.x += this.velocity.x*dt'), fixed: await play('') };
  });
  expect(result.broken).toHaveLength(1);
  expect(result.broken[0]).toContain('Velocity applied twice on x');
  expect(result.fixed).toEqual([]);
});

test('Phaser turns moving artwork, emits along the path, and leaves no stream after a stop', async ({ page }) => {
  await page.goto('/#home');
  await expect(page.getByRole('region', { name: 'Home' })).toBeVisible();
  const result = await page.evaluate(async () => {
    const { newProject } = await import('/src/project/defaults.ts' as string);
    const { trialRun } = await import('/src/compiler/trial.ts' as string);
    const p = newProject(), hero = p.sprites[0];
    hero.facing = 'travel';
    const runSource = `class Sail extends Sprite {
      start() {
        this.velocity.y = 90;
        this.wake = this.game.effects.trail(this, { spacing: 3, offset: 8, speed: 20, spread: 0, lifetime: 0.15 });
        this.t = 0;
      }
      update(dt) {
        this.t += dt;
        if (this.t > 0.15 && !this.turned) {
          if (Math.abs(this.angle - 90) > 1) throw Error("failed to face travel");
          const emitters = this.game.scene.children.list.filter(c => c.type === 'ParticleEmitter');
          if (!emitters.some(e => e.getAliveParticleCount() > 0)) throw Error("no wake");
          this.turned = true;
          this.velocity.set(-110, 0);
        }
        if (this.t > 0.35 && !this.stoppedWake) {
          if (Math.abs(Math.abs(this.angle) - 180) > 1) throw Error("failed to turn");
          this.stoppedWake = true;
          this.wake.stop();
          this.game.effects.burst({x: this.x, y: this.y, direction: 90, spread: 40, lifetime: 0.08});
        }
        if (this.t > 0.82 && this.game.scene.children.list.some(c => c.type === 'ParticleEmitter')) throw Error("leaked emitter");
      }
    }`;
    p.compiled = { code: [{ targetId: hero.id, className: 'Sail', runSource }], sprites: [], assets: [] };
    return await trialRun(p, 1.1);
  });
  expect(result).toEqual([]);
});

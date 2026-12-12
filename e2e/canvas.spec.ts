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

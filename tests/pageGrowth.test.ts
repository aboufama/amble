import { expect, it } from 'vitest';
import * as THREE from 'three';
import { checkPage } from '../src/compiler/page';
import { gameCheck } from '../src/compiler/gameCheck';
import { expandSelection, pageContext } from '../src/compiler/pageContext';
import { designHistory } from '../src/compiler/gameUI';
import { rangePatch } from '../src/compiler/pageRanges';
import { renderTitle } from '../src/player/titleShot';
import { standalonePage } from '../src/player/pageFrame';

it('keeps a long game in order, preserves hidden code and refuses edits across gaps', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => 'const piece' + i + ' = ' + i + ';');
  rows[440] = 'function fireflyDance() { return 1; }';
  rows[2300] = 'function undoHit() { return 0; }';
  const page = rows.join('\n');
  const view = pageContext(page, 'speed up the fireflies and firefly dance [line 2301]');
  expect(view.text.length).toBeLessThanOrEqual(32_000);
  expect(view.text).toContain('441|function fireflyDance');
  expect(view.text).toContain('2301|function undoHit');
  expect(view.text).toContain('… omitted lines');
  const changed = rangePatch(page, '@@ REPLACE 441 441\nfunction fireflyDance() { return 2; }\n@@ END', view.visible);
  expect(changed.page).toBe(page.replace('return 1;', 'return 2;'));
  expect(rangePatch(page, '@@ REPLACE 441 2301\nthrow 1\n@@ END', view.visible).page).toBe(page);
  expect(rangePatch(page, '@@ AFTER 444\n… omitted lines 2–8\n@@ END', view.visible).page).toBe(page);
  expect(pageContext(page, 'unrelated words').visible).toBeUndefined();
});

it('preserves design intent across many changes, bounded by the reminder budget', () => {
  const requests = Array.from({ length: 30 }, (_, i) => 'choice ' + i + ' ' + 'a'.repeat(310));
  const reminder = designHistory(requests);
  expect(reminder.length).toBeLessThanOrEqual(4000);
  requests.forEach((_, i) => expect(reminder).toContain('choice ' + i + ' '));
  expect(reminder.endsWith(requests.at(-1)!)).toBe(true);
});

it('keeps thirty successive patches isolated as the page grows and line numbers move', () => {
  let game = '<html>\n<script>\nfunction animate() {}\n</script>\n</html>';
  const saved: string[] = [];
  for (let i = 1; i <= 30; i++) {
    const code = 'function district' + i + '() { return ' + i + '; }\n//' + 'X'.repeat(3000);
    const view = pageContext(game, 'animate');
    const edited = rangePatch(game, '@@ AFTER 2\n' + code + '\n@@ END', view.visible);
    expect(edited.error).toBeUndefined();
    saved.push(code);
    game = edited.page;
    expect(game.split('function district')).toHaveLength(i + 1);
  }
  for (const code of saved) expect(game).toContain(code);
});

it.each([480/360, 16/9, 21/9])('keeps a moving title character inside the stage at aspect %s', aspect => {
  const scene = new THREE.Scene();
  const hero = new THREE.Group();
  const part = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 4));
  hero.add(part);
  scene.add(hero);
  const camera = new THREE.PerspectiveCamera(58, aspect, .1, 100);
  camera.position.set(-2.6, 2, 5);
  camera.lookAt(-2.6, 1.6, 0);
  camera.setViewOffset(aspect * 480, 480, -100, 0, aspect * 480, 480);
  const original = camera.projectionMatrix.clone();
  const renderer = { render() {
    // An axis-aligned world box would add empty corners to a rotated model.
    const vertices = part.geometry.getAttribute('position');
    const bounds = new THREE.Box3();
    for (let i = 0; i < vertices.count; i++) {
      bounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(vertices, i).applyMatrix4(part.matrixWorld).project(camera));
    }
    expect(bounds.min.x).toBeGreaterThan(.07);
    expect(bounds.max.x).toBeLessThan(.91);
    expect(bounds.max.y).toBeLessThan(.7);
    expect(bounds.min.y).toBeGreaterThan(-.8);
  } } as unknown as THREE.WebGLRenderer;
  for (const angle of [-.75, 0, .45]) {
    hero.rotation.y = angle;
    part.position.x = Math.sin(angle);
    renderTitle(renderer, scene, camera, hero);
    expect(camera.projectionMatrix.equals(original)).toBe(true);
  }
  expect(standalonePage('<html><head></head><script>window.ambleFrameTitle()</script></html>')).toContain('window.ambleFrameTitle=');
});


it('flags a discarded reward condition after a counter reset, without rejecting the page', () => {
  const page = `<canvas></canvas>
<script type="module">
function land(touching){
 const bonus = this.count===3 && this.turns===2;
 if(touching && this.count){score(); this.count=this.turns=0}
 if(touching) award(this.count===3 && this.turns===2);
}
</script>`;
  const warnings = new Set<string>();
  expect(checkPage(page, warnings)).toEqual([]);
  expect([...warnings]).toEqual([expect.stringMatching(/\[line 6\].*saved value bonus/)]);
  warnings.clear();
  for (const safe of [
    page.replace('award(this.count===3 && this.turns===2)', 'award(bonus)'),
    page.replace('this.count=this.turns=0', 'this.timer=0'),
    page.replace('score()', 'score(bonus)'),
  ]) expect(checkPage(safe, warnings)).toEqual([]);
  expect(warnings.size).toBe(0);
});

it('keeps complete matching methods and lists the interfaces of omitted systems', () => {
  const src = ['<html>', '<script type="module">', 'const Garden={', ' draw(){return "}"}', '};',
    ...Array.from({ length: 700 }, (_,i) => 'const unrelated'+i+' = "'+'y'.repeat(100)+'";'),
    'class WeatherParticles {', ' reset(){', ...Array.from({length:80},()=> '   this.count = 0;'),
    ' }', ' step(dt){this.time+=dt}', '}', '</script></html>'].join('\n');
  const ctx = pageContext(src, 'improve weather particles');
  expect(ctx.text).toContain('Garden.draw');
  expect(ctx.text).toContain('WeatherParticles.reset,step');
  expect(ctx.text.length).toBeLessThanOrEqual(32000);
  for(let i=705;i<=789;i++) expect(ctx.visible!.has(i)).toBe(true);
});

it('catches a late reward using a branch-local variable and respects outer bindings', () => {
  const check = (code: string) => checkPage('<canvas></canvas><script type="module">' + code + '</script>', new Set());
  const code = 'function link(quiet, won) { if (!quiet) {const freq=220; play(freq)} if(won)play(freq * 2) }';
  expect(check(code)[0]).toMatch(/freq is declared in another scope/);
  expect(check('const freq=110;'+code)).toEqual([]);
  expect(check(code.replace('won)', 'won, {freq})'))).toEqual([]);
  expect(check(code.replace('const freq', 'var freq'))).toEqual([]);
  expect(check(code.replace('freq * 2', 'item.freq'))).toEqual([]);
  expect(check('function a(){for (const i of list){show(i)}}')).toEqual([]);
  expect(check('class A{go(t){return ()=>t}}')).toEqual([]);
});

it('recognizes a real game check, ignoring declarations in strings and comments', () => {
  const check = 'window.ambleCheck = () => score() === 3 || "3 points expected";';
  expect(gameCheck('<script type="module">' + check + '</script>')).toBe(check);
  expect(gameCheck('<script>/* ' + check + ' */</script>')).toBeUndefined();
  expect(gameCheck('<script type="application/json">{"name":"ambleCheck"}</script>')).toBeUndefined();
});

it('bounds a targeted read and never grants write access to neighboring hidden lines', () => {
  const page = Array.from({length: 1000}, (_, i) => i + ' ' + 'x'.repeat(124)).join('\n');
  const view = { visible: new Set([0]), text: '1|first' };
  for (const req of ['@@ MORE 2-999', '@@ MORE 0-1', '@@ MORE 8-5', '@@ MORE 4-1001', '@@ MORE 3-4\n@@ END']) {
    expect(expandSelection(page, view, req)).toBeUndefined();
  }
  const more = expandSelection(page, view, '@@ MORE 6-8 7-9')!;
  expect([...more.visible!]).toEqual([0,5,6,7,8]);
  expect(rangePatch(page, '@@ REPLACE 5 6\nskip\n@@ END', more.visible).page).toBe(page);
  expect([...view.visible]).toEqual([0]);
});

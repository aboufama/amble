#!/usr/bin/env node
/**
 * The asset gauntlet: the same subjects, drawn round after round by the model Amble builds with,
 * each round from a better prompt. A round is a prompt file per kind (bench/assets/prompts/3d-r2.md,
 * 2d-r2.md); its results land in bench/results-assets/<round>/.
 *
 *   node bench/assets/gauntlet.mjs gen 3d r2 [subject]   ask for each subject's 3D model (a function that builds it)
 *   node bench/assets/gauntlet.mjs gen 2d r2 [subject]   ask for each subject's drawing (SVG)
 *   node bench/assets/gauntlet.mjs render r2             draw them (views, animation, joints moved), measure them, make the round's sheet
 *   node bench/assets/gauntlet.mjs progression r0 r1 ... one picture of every round side by side (design/asset-progression.png)
 *
 * Needs the dev server on :5199 (it serves Three.js) and the key in .env.local.
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const out = join(root, 'bench', 'results-assets');
const SITE = process.env.URL || 'http://localhost:5199';
const MODEL = process.env.MODEL || 'openai/gpt-6.2-sol';

/** What is drawn every round. `tall` is meters (3D) and `px` the drawing's size (2D). */
export const SUBJECTS = [
  { id: 'fox', name: 'Fox', looks: 'A fox riding a skateboard: orange fur, white chest and tail tip, a big bushy tail.', tall: 1.2, px: 96 },
  { id: 'jet', name: 'Fighter Jet', looks: 'A fighter jet: swept wings, twin tail fins, a glass cockpit, missiles under the wings.', tall: 1.4, px: 110 },
  { id: 'knight', name: 'Knight', looks: 'A knight in silver armour with a red plume, holding a sword and a round shield.', tall: 1.6, px: 96 },
  { id: 'dragon', name: 'Dragon', looks: 'A green dragon on four legs with big wings, a long tail and small horns.', tall: 2.2, px: 120 },
];

const key = () => {
  const line = readFileSync(join(root, '.env.local'), 'utf8').split('\n').find((l) => /^OPENAI_API_KEY=/.test(l)) ?? '';
  return line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
};

async function ask(system, user) {
  const t0 = Date.now();
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], reasoning: { effort: 'low' }, max_tokens: 9000, usage: { include: true }, provider: { only: ['azure', 'openai'], order: ['azure', 'openai'], allow_fallbacks: true } }),
  });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`model: ${JSON.stringify(json.error ?? json).slice(0, 300)}`);
  return { text: json.choices?.[0]?.message?.content ?? '', ms: Date.now() - t0, tokens: json.usage?.completion_tokens ?? 0, usd: json.usage?.cost ?? 0 };
}

const unfence = (s) => s.trim().replace(/^```[a-z]*[ \t]*\n/i, '').replace(/\n```\s*$/, '').trim();

async function gen(kind, round, only) {
  const system = readFileSync(join(here, 'prompts', `${kind}-${round}.md`), 'utf8').trim();
  const dir = join(out, round);
  mkdirSync(dir, { recursive: true });
  const todo = SUBJECTS.filter((s) => !only || s.id === only);
  // (A few at a time: the account allows only so many requests a minute.)
  await Promise.all(
    todo.map(async (s) => {
      const user = kind === '3d' ? `The game: a child's action game.\nYour model: "${s.name}". ${s.looks} About ${s.tall} units tall.` : `Game: Gauntlet\nSprite: ${s.name}\nDraw a costume of ${s.px} x ${s.px} px: ${s.looks} Side view.`;
      try {
        const r = await ask(system.replaceAll('{NAME}', s.name), user);
        let body = unfence(r.text);
        if (kind === '2d') {
          // (Today's artist replies with JSON; later rounds may reply with the SVG itself.)
          try { body = JSON.parse(body).svg ?? body; } catch { /* the SVG itself */ }
          const a = body.search(/<svg\b/i);
          const b = body.lastIndexOf('</svg>');
          body = a >= 0 && b > a ? body.slice(a, b + 6) : body;
        } else body = body.replace(/^<script\b[^>]*>\s*/i, '').replace(/\s*<\/script>\s*$/i, '');
        writeFileSync(join(dir, `${kind}-${s.id}.${kind === '3d' ? 'js' : 'svg'}`), body);
        writeFileSync(join(dir, `${kind}-${s.id}.json`), JSON.stringify({ ms: r.ms, tokens: r.tokens, usd: r.usd, chars: body.length }));
        console.log(`${round} ${kind} ${s.id}: ${(r.ms / 1000).toFixed(1)} s, ${r.tokens} tokens, $${r.usd.toFixed(4)}, ${body.length} chars`);
      } catch (err) {
        console.log(`${round} ${kind} ${s.id}: FAILED ${err.message}`);
      }
    }),
  );
}

// ---------- drawing them ----------

const HARNESS = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/lib/three@0.187.0/build/three.module.js","three/addons/":"/lib/three@0.187.0/examples/jsm/"}}</script>
<style>html,body{margin:0;background:#ece8df}</style></head><body><script type="module">
import * as THREE from 'three';
const TILE = 300;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(TILE, TILE, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const boxOf = (model) => {
  const box = new THREE.Box3(), part = new THREE.Box3();
  model.updateMatrixWorld(true);
  const grow = (o) => { if (!o.visible) return; if (o.geometry && o.isMesh) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); part.copy(o.geometry.boundingBox); if (!part.isEmpty()) box.union(part.applyMatrix4(o.matrixWorld)); } for (const c of o.children) grow(c); };
  grow(model);
  return box;
};
const shot = (model, yaw, frame) => {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  const box = frame;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const r = Math.max(size.x, size.y, size.z);
  sun.position.set(center.x - r * 1.2, center.y + r * 2.2, center.z + r * 1.6);
  sun.target.position.copy(center); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -r * 1.6, right: r * 1.6, top: r * 1.6, bottom: -r * 1.6, near: 0.01, far: r * 8 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0005;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(r * 12, r * 12), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = Math.min(0, box.min.y); ground.receiveShadow = true;
  scene.add(sun, sun.target, ground, model);
  model.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const fov = 26, t = Math.tan((fov * Math.PI) / 360);
  const dir = new THREE.Vector3(Math.sin(yaw), 0.34, Math.cos(yaw)).normalize();
  const cam = new THREE.PerspectiveCamera(fov, 1, 0.01, 1000);
  cam.position.copy(center).add(dir); cam.lookAt(center); cam.updateMatrixWorld(true);
  const view = cam.matrixWorld.clone().invert();
  let d = 0;
  for (let i = 0; i < 8; i++) { const v = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(view); d = Math.max(d, Math.abs(v.x) / t + v.z + 1, Math.abs(v.y) / t + v.z + 1); }
  d *= 1.03; cam.position.copy(center).addScaledVector(dir, d); cam.near = d / 50; cam.far = d * 20; cam.updateProjectionMatrix(); cam.lookAt(center);
  renderer.render(scene, cam);
  scene.remove(model);
  const c = document.createElement('canvas'); c.width = c.height = TILE; c.getContext('2d').drawImage(renderer.domElement, 0, 0);
  return c;
};
window.draw3d = async (code, name) => {
  const info = { ok: false, error: '', meshes: 0, triangles: 0, height: 0, minY: 0, animate: false, moves: 0, rig: null, joints: [], badJoints: [] };
  let make;
  try {
    delete window.ambleModels;
    await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    make = window.ambleModels && (window.ambleModels[name] || Object.values(window.ambleModels)[0]);
    if (typeof make !== 'function') throw new Error('no model named in window.ambleModels');
  } catch (e) { info.error = String(e.message || e).slice(0, 200); return { info, strip: null }; }
  const tiles = [];
  try {
    const model = make();
    const rest = boxOf(model);
    model.traverse((o) => { if (o.isMesh) { info.meshes++; const g = o.geometry; info.triangles += Math.round((g.index ? g.index.count : g.attributes.position.count) / 3); } });
    info.height = +(rest.max.y - rest.min.y).toFixed(2); info.minY = +rest.min.y.toFixed(2);
    const frame = rest.clone().expandByScalar((rest.max.y - rest.min.y) * 0.06);
    for (const yaw of [0.6, Math.PI / 2, Math.PI + 0.7]) tiles.push(shot(model, yaw, frame));
    // Its own animation, at full speed, at two moments.
    const animate = model.userData && model.userData.animate;
    info.animate = typeof animate === 'function';
    if (info.animate) {
      const before = JSON.stringify(boxOf(model));
      for (const t of [0.35, 0.85]) { try { animate(t, 1); } catch (e) { info.error = 'animate: ' + String(e.message || e).slice(0, 160); } tiles.push(shot(model, 0.6, frame)); }
      info.moves = JSON.stringify(boxOf(model)) === before ? 0 : 1;
      try { animate(0, 0); } catch (e) {}
    }
    // Its joints, each turned on its own: what turns with it, and is the joint where the part is attached?
    const rig = model.userData && model.userData.rig;
    if (rig && typeof rig === 'object') {
      const joints = rig.joints && typeof rig.joints === 'object' ? rig.joints : rig;
      info.rig = rig.type || 'named';
      const fresh = make();
      const fj = (fresh.userData.rig && (fresh.userData.rig.joints || fresh.userData.rig)) || {};
      const all = []; fresh.traverse((o) => { if (o.isMesh) all.push(o); });
      for (const [jn, j] of Object.entries(fj)) {
        if (!j || !j.isObject3D) { if (jn !== 'type') info.badJoints.push(jn + ' (not an object)'); continue; }
        info.joints.push(jn);
        if (j === fresh) continue;
        const own = []; j.traverse((o) => { if (o.isMesh) own.push(o); });
        if (!own.length) { info.badJoints.push(jn + ' (moves nothing)'); continue; }
        if (own.length === all.length && !/^(root|hips|body|chassis|hull|fuselage)$/i.test(jn)) info.badJoints.push(jn + ' (moves everything)');
        // The joint should sit at an end of what it moves, not in its middle (an arm swings from the shoulder).
        fresh.updateMatrixWorld(true);
        const b = new THREE.Box3(); for (const m of own) b.expandByObject(m);
        const p = j.getWorldPosition(new THREE.Vector3());
        const s = b.getSize(new THREE.Vector3()); const c = b.getCenter(new THREE.Vector3());
        const long = Math.max(s.x, s.y, s.z);
        if (!/wheel|prop|rotor|spin|body|hips|chest|root|torso|hand|foot|head|shield/i.test(jn) && long > rest.getSize(new THREE.Vector3()).y * 0.15 && p.distanceTo(c) < long * 0.18) info.badJoints.push(jn + ' (pivot in the middle of its part)');
      }
      // A pose from the joints alone: every limb joint turned a little.
      let k = 0;
      for (const [jn, j] of Object.entries(fj)) { if (!j || !j.isObject3D || j === fresh) continue; if (/wheel|prop|rotor/i.test(jn)) j.rotation.x += 0.9; else if (!/body|hips|chest|root|torso/i.test(jn)) { j.rotation.x += (k % 2 ? -1 : 1) * 0.55; j.rotation.z += (k % 2 ? 1 : -1) * 0.18; k++; } }
      tiles.push(shot(fresh, 0.6, frame));
    }
    info.ok = true;
  } catch (e) { info.error = String(e.message || e).slice(0, 200); }
  if (!tiles.length) return { info, strip: null };
  const strip = document.createElement('canvas'); strip.width = TILE * tiles.length; strip.height = TILE;
  tiles.forEach((c, i) => strip.getContext('2d').drawImage(c, i * TILE, 0));
  return { info, strip: strip.toDataURL('image/png'), tiles: tiles.length };
};
// A drawing: as it is, then posed from its own parts (each part with a pivot turned a little about it).
window.draw2d = async (svg) => {
  const info = { ok: false, error: '', bytes: svg.length, shapes: (svg.match(/<(path|rect|circle|ellipse|polygon|polyline|line)\\b/g) || []).length, parts: [], badParts: [] };
  const TILE = 300;
  const paint = (text) => new Promise((res, rej) => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = TILE; const x = c.getContext('2d'); const k = Math.min(TILE * 0.86 / img.width, TILE * 0.86 / img.height); x.drawImage(img, (TILE - img.width * k) / 2, (TILE - img.height * k) / 2, img.width * k, img.height * k); res(c); }; img.onerror = () => rej(new Error('the SVG does not draw')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text); });
  const tiles = [];
  try {
    tiles.push(await paint(svg));
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    if (doc.querySelector('parsererror')) throw new Error('not well-formed');
    const parts = [...doc.querySelectorAll('g[id][data-pivot]')];
    for (const g of parts) {
      const p = (g.getAttribute('data-pivot') || '').trim().split(/[ ,]+/).map(Number);
      if (p.length !== 2 || p.some((n) => !Number.isFinite(n))) { info.badParts.push(g.id + ' (pivot not "x y")'); continue; }
      if (!g.querySelector('path,rect,circle,ellipse,polygon,polyline,line')) { info.badParts.push(g.id + ' (empty)'); continue; }
      info.parts.push(g.id);
    }
    if (parts.length) {
      for (const sign of [1, -1]) {
        const d = new DOMParser().parseFromString(svg, 'image/svg+xml');
        let k = 0;
        for (const g of d.querySelectorAll('g[id][data-pivot]')) {
          const [px, py] = g.getAttribute('data-pivot').trim().split(/[ ,]+/).map(Number);
          if (!Number.isFinite(px) || !Number.isFinite(py) || /^(body|torso|root)$/i.test(g.id)) continue;
          const a = /wheel/i.test(g.id) ? 60 * sign : (k++ % 2 ? -1 : 1) * 22 * sign;
          g.setAttribute('transform', ((g.getAttribute('transform') || '') + ' rotate(' + a + ' ' + px + ' ' + py + ')').trim());
        }
        tiles.push(await paint(new XMLSerializer().serializeToString(d)));
      }
    }
    info.ok = true;
  } catch (e) { info.error = String(e.message || e).slice(0, 200); }
  if (!tiles.length) return { info, strip: null };
  const strip = document.createElement('canvas'); strip.width = TILE * tiles.length; strip.height = TILE;
  const x = strip.getContext('2d'); x.fillStyle = '#ece8df'; x.fillRect(0, 0, strip.width, TILE);
  tiles.forEach((c, i) => x.drawImage(c, i * TILE, 0));
  return { info, strip: strip.toDataURL('image/png'), tiles: tiles.length };
};
window.ready = true;
</script></body></html>`;

async function withPage(fn) {
  const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    page.on('pageerror', (e) => console.log('  page error:', String(e).slice(0, 200)));
    await page.route(`${SITE}/__asset_gauntlet`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: HARNESS }));
    await page.goto(`${SITE}/__asset_gauntlet`);
    await page.waitForFunction(() => window.ready === true, null, { timeout: 30_000 });
    return await fn(page, browser);
  } finally {
    await browser.close();
  }
}

const png = (dataUrl) => Buffer.from(dataUrl.split(',')[1], 'base64');

async function render(round) {
  const dir = join(out, round);
  await withPage(async (page) => {
    for (const s of SUBJECTS) {
      for (const kind of ['3d', '2d']) {
        const file = join(dir, `${kind}-${s.id}.${kind === '3d' ? 'js' : 'svg'}`);
        if (!existsSync(file)) continue;
        const body = readFileSync(file, 'utf8');
        const r = kind === '3d' ? await page.evaluate(([c, n]) => window.draw3d(c, n), [body, s.name]) : await page.evaluate((c) => window.draw2d(c), body);
        if (r.strip) writeFileSync(join(dir, `${kind}-${s.id}.png`), png(r.strip));
        const meta = { ...JSON.parse(readFileSync(join(dir, `${kind}-${s.id}.json`), 'utf8')), ...r.info, tiles: r.tiles ?? 0 };
        writeFileSync(join(dir, `${kind}-${s.id}.json`), JSON.stringify(meta));
        const facts = kind === '3d' ? `meshes ${meta.meshes}, tris ${meta.triangles}, tall ${meta.height} (min y ${meta.minY}), animate ${meta.animate ? (meta.moves ? 'moves' : 'does nothing') : 'none'}, rig ${meta.rig ?? 'none'} joints ${meta.joints.length}${meta.badJoints.length ? ` BAD: ${meta.badJoints.join('; ')}` : ''}` : `shapes ${meta.shapes}, ${meta.bytes} bytes, parts ${meta.parts.length}${meta.badParts.length ? ` BAD: ${meta.badParts.join('; ')}` : ''}`;
        console.log(`${round} ${kind} ${s.id}: ${meta.ok ? 'ok' : 'FAILED'} ${meta.error ? `[${meta.error}] ` : ''}${facts}; ${meta.tokens} tokens $${(meta.usd ?? 0).toFixed(4)} ${((meta.ms ?? 0) / 1000).toFixed(1)} s`);
      }
    }
    // The round's sheet: every strip, one under the other.
    const rows = ['3d', '2d'].flatMap((kind) => SUBJECTS.filter((s) => existsSync(join(dir, `${kind}-${s.id}.png`))).map((s) => `<div class="row"><b>${kind} ${s.id}</b><img src="data:image/png;base64,${readFileSync(join(dir, `${kind}-${s.id}.png`)).toString('base64')}"></div>`));
    await page.setContent(`<style>body{margin:12px;background:#ece8df;font:13px system-ui}.row{display:flex;align-items:center;gap:10px;margin-bottom:6px}.row b{width:90px}img{height:${process.env.SHEET_TILE || 190}px}</style><h3 style="margin:0 0 8px">${round}</h3>${rows.join('')}`);
    await page.waitForTimeout(300);
    await page.locator('body').screenshot({ path: join(dir, 'sheet.png') });
  });
  console.log(`sheet: ${join(dir, 'sheet.png')}`);
}

/** One picture of the rounds side by side: each subject's first view, round by round, with what was measured under it. */
async function progression(rounds) {
  const cell = (round, kind, s) => {
    const p = join(out, round, `${kind}-${s.id}.png`);
    const j = join(out, round, `${kind}-${s.id}.json`);
    if (!existsSync(p)) return '<td class="none">–</td>';
    const m = JSON.parse(readFileSync(j, 'utf8'));
    const last = Math.max(0, (m.tiles ?? 1) - 1);
    const facts = kind === '3d' ? `${m.meshes} parts · ${m.joints?.length ? `${m.joints.length} joints` : 'no rig'}${m.animate && m.moves ? ' · animated' : ''}` : `${m.shapes} shapes · ${m.parts?.length ? `${m.parts.length} movable parts` : 'one piece'}`;
    // (Its first tile, and its last: the model as built, and posed from its own joints or parts where it has them.)
    const img = `data:image/png;base64,${readFileSync(p).toString('base64')}`;
    const tile = (i) => `<span class="tile" style="background-image:url(${img});background-position:${-i * 150}px 0;background-size:${(m.tiles ?? 1) * 150}px 150px"></span>`;
    return `<td>${tile(0)}${last > 0 ? tile(last) : '<span class="tile blank"></span>'}<div class="facts">${facts}</div></td>`;
  };
  const notes = existsSync(join(here, 'rounds.json')) ? JSON.parse(readFileSync(join(here, 'rounds.json'), 'utf8')) : {};
  const table = (kind, title) => `<h2>${title}</h2><table><tr><th></th>${rounds.map((r) => `<th>${notes[r]?.[kind] ?? r}</th>`).join('')}</tr>${SUBJECTS.map((s) => `<tr><th class="side">${s.name}</th>${rounds.map((r) => cell(r, kind, s)).join('')}</tr>`).join('')}</table>`;
  const html = `<style>body{margin:20px;background:#f4f1ea;font:13px/1.35 Inter,system-ui,sans-serif;color:#2a2622;width:max-content}h1{font-size:20px;margin:0 0 2px}h2{font-size:15px;margin:18px 0 6px}p{margin:0 0 6px;color:#6b645a}table{border-collapse:collapse}th{font-weight:600;font-size:12px;padding:4px 8px;text-align:left;max-width:300px;vertical-align:bottom}th.side{vertical-align:middle;width:80px}td{padding:4px 6px;vertical-align:top}td.none{color:#b9b2a6;text-align:center}.tile{display:inline-block;width:150px;height:150px;background-color:#ece8df;background-repeat:no-repeat;border-radius:6px;margin-right:2px}.tile.blank{background:repeating-linear-gradient(45deg,#ece8df,#ece8df 6px,#e4dfd4 6px,#e4dfd4 12px)}.facts{font-size:11px;color:#6b645a;margin-top:2px}</style>
<h1>Amble asset gauntlet</h1><p>The same four subjects, round after round, from ${MODEL} at low reasoning. Each cell: as made, then posed from its own joints or parts (striped where it has none).</p>${table('3d', '3D models')}${table('2d', '2D drawings')}`;
  await withPage(async (page) => {
    await page.setContent(html);
    await page.waitForTimeout(500);
    mkdirSync(join(root, 'design'), { recursive: true });
    await page.locator('body').screenshot({ path: join(root, 'design', 'asset-progression.png') });
  });
  console.log(`progression: ${join(root, 'design', 'asset-progression.png')}`);
}

const [, , cmd, a, b, c] = process.argv;
if (cmd === 'gen') await gen(a, b, c);
else if (cmd === 'render') await render(a);
else if (cmd === 'progression') await progression(process.argv.slice(3));
else if (cmd === 'spent') {
  let usd = 0;
  for (const r of readdirSync(out)) for (const f of readdirSync(join(out, r))) if (f.endsWith('.json')) usd += JSON.parse(readFileSync(join(out, r, f), 'utf8')).usd ?? 0;
  console.log(`spent so far: $${usd.toFixed(3)}`);
} else console.log('gen <3d|2d> <round> [subject] | render <round> | progression <round...> | spent');

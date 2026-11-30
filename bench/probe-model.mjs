#!/usr/bin/env node
/**
 * The 3D artist's probe: sends the real model request (src/model3d/prompt.ts) for 12 varied
 * subjects, measures each reply (tokens out, time to its first part line, total time), and renders
 * every recipe twice: in real 3D (Three.js in a headless Chromium, three views) and as the flat
 * sketch (src/model3d/sketch.ts), side by side, so the prompt can be judged by eye.
 *
 *   node bench/probe-model.mjs [round-name] [--only hen,fox] [--effort low]
 *   node bench/probe-model.mjs --render <recipe.txt | dir> ...     (render recipes already written, no requests)
 *
 * Uses OPENAI_API_KEY and OPENAI_BASE_URL from .env.local. Pictures and recipes go to
 * $PROBE_OUT (default: the session scratchpad's model3d/ folder), one folder per round.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { homedir } from 'node:os';
import { build } from 'esbuild';

const root = new URL('..', import.meta.url).pathname;
const OUT = process.env.PROBE_OUT || '/private/tmp/claude-501/-Users-andreboufama-Downloads/7dc51bb1-6143-41df-b8a3-825cfa73d2f0/scratchpad/model3d';
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const only = flag('--only')?.split(',');
const effort = flag('--effort') || 'low';
const parallelFlag = flag('--parallel');
const renderOnly = args[0] === '--render' ? args.slice(1) : null;
const round = renderOnly ? 'render' : args[0] || `r${Date.now().toString(36)}`;

export const SUBJECTS = [
  { name: 'Hen', description: 'a plump farmyard hen, white with a red comb', moves: ['flap'] },
  { name: 'Fox', description: 'a clever orange fox with a bushy white-tipped tail', moves: ['run', 'jump'] },
  { name: 'Dragon', description: 'a small friendly green dragon with wings and a belly', moves: ['flap', 'attack'] },
  { name: 'Robot', description: 'a boxy retro robot with an antenna and a glowing chest light', moves: ['attack'] },
  { name: 'Mushroom House', description: 'a little red-and-white toadstool cottage with a door and windows', moves: [] },
  { name: 'Rocket', description: 'a chunky cartoon rocket with fins and a round window', moves: ['jump'] },
  { name: 'Pirate Cat', description: 'a cat pirate with an eye patch, a hat and a cutlass', moves: ['attack', 'jump'] },
  { name: 'Snowman', description: 'a jolly snowman with a carrot nose, a scarf and a top hat', moves: ['hurt'] },
  { name: 'Jellyfish', description: 'a glowing pink jellyfish with wavy tentacles', moves: [] },
  { name: 'Knight', description: 'a small brave knight in shiny armour with a sword and a shield', moves: ['attack', 'hurt'] },
  { name: 'Tree', description: 'a round leafy cartoon tree, a prop for the scenery', moves: [] },
  { name: 'Race Car', description: 'a red race car with big wheels and a spoiler', moves: [] },
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

async function bundles() {
  const dir = join(OUT, '.build');
  mkdirSync(dir, { recursive: true });
  await build({ entryPoints: [join(root, 'src/model3d/index.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'model3d.mjs'), logLevel: 'error' });
  await build({ entryPoints: [join(root, 'dev/model-view.ts')], bundle: true, format: 'iife', platform: 'browser', outfile: join(dir, 'view.js'), logLevel: 'error' });
  return { lib: await import(`${join(dir, 'model3d.mjs')}?${Date.now()}`), view: join(dir, 'view.js') };
}

function env() {
  const e = Object.fromEntries(
    readFileSync(join(root, '.env.local'), 'utf8')
      .split('\n')
      .map((l) => /^([A-Z_]+)=(.*)$/.exec(l.trim()))
      .filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
  );
  const base = (e.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  return { key: e.OPENAI_API_KEY, base, routed: base.includes('openrouter') };
}

/** One model request, streamed: its recipe text and its numbers. */
async function request(lib, subject, api) {
  const body = {
    model: api.routed ? 'openai/gpt-6.2-sol' : 'gpt-6.2-sol',
    messages: [
      { role: 'system', content: lib.modelSystem('') },
      { role: 'user', content: lib.modelUser({ ...subject, gameTitle: 'Probe Park', height: 1 }) },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'model3d', strict: true, schema: lib.MODEL_SCHEMA } },
    reasoning_effort: effort,
    stream: true,
    stream_options: { include_usage: true },
    ...(api.routed ? { provider: { only: ['azure', 'openai'], order: ['azure', 'openai'] } } : {}),
  };
  const t0 = performance.now();
  const res = await fetch(`${api.base}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.key}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  let text = '';
  let usage = null;
  let firstPart = null;
  let firstToken = null;
  let provider = '';
  const watch = lib.watchModel((recipe) => {
    if (firstPart === null && recipe.parts.length) firstPart = performance.now() - t0;
  });
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let json;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.provider) provider = json.provider;
      if (json.usage) usage = json.usage;
      const delta = json.choices?.[0]?.delta?.content;
      if (delta) {
        if (firstToken === null) firstToken = performance.now() - t0;
        text += delta;
        watch(text);
      }
    }
  }
  const total = performance.now() - t0;
  let model = '';
  try {
    model = JSON.parse(text).model;
  } catch {
    model = lib.modelSoFar(text)?.text ?? text;
  }
  return {
    model,
    tokens: usage?.completion_tokens ?? null,
    reasoning: usage?.completion_tokens_details?.reasoning_tokens ?? null,
    promptTokens: usage?.prompt_tokens ?? null,
    cached: usage?.prompt_tokens_details?.cached_tokens ?? null,
    cost: usage?.cost ?? null,
    firstToken: firstToken && Math.round(firstToken),
    firstPart: firstPart && Math.round(firstPart),
    total: Math.round(total),
    provider,
  };
}

async function browser() {
  const { chromium } = await import(join(root, 'node_modules/playwright/index.mjs'));
  const base = join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1243');
  const sub = readdirSync(base).find((d) => d.startsWith('chrome-headless-shell'));
  // The headless shell now and then never answers its first launch: give it a minute, then try again.
  for (let attempt = 0; ; attempt++) {
    try {
      return await chromium.launch({ executablePath: join(base, sub, 'chrome-headless-shell'), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], timeout: 60_000 });
    } catch (e) {
      if (attempt >= 3) throw e;
      console.log(`browser launch failed (${e.message.split('\n')[0]}), trying again`);
    }
  }
}

/** Renders each { name, model, note } to <dir>/<slug>.png (3D views and the sketch side by side) and a contact sheet. */
async function render(items, viewJs, dir, sheetName = 'sheet.png') {
  if (!items.length) return;
  const b = await browser();
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.addScriptTag({ content: readFileSync(viewJs, 'utf8') });
  const cards = [];
  for (const item of items) {
    const shots = await page.evaluate((t) => {
      const r = globalThis.amble3d.look(t, 300);
      return { front: r.front, side: r.side, back: r.back, sketch: r.sketch, parts: r.recipe.parts.length, clips: r.recipe.clips.map((c) => c.name) };
    }, item.model);
    writeFileSync(join(dir, `${slug(item.name)}.svg`), shots.sketch);
    const sketchUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shots.sketch)}`;
    cards.push({ ...item, ...shots, sketchUrl });
  }
  // Pictures are put together on a 2D canvas in the page and saved from there: screenshots of the
  // page wait on the compositor, which a backgrounded run may never get.
  const compose = (layout, path) =>
    page
      .evaluate(async ({ cells, cols, size, caption }) => {
        const load = (src) => new Promise((ok) => {
          const img = new Image();
          img.onload = () => ok(img);
          img.onerror = () => ok(null);
          img.src = src;
        });
        const rows = Math.ceil(cells.length / cols);
        const cellW = size * cells[0].images.length;
        const cellH = size + caption;
        const canvas = document.createElement('canvas');
        canvas.width = cols * (cellW + 8) + 8;
        canvas.height = rows * (cellH + 8) + 8;
        const g = canvas.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, canvas.width, canvas.height);
        for (const [i, cell] of cells.entries()) {
          const [x0, y0] = [8 + (i % cols) * (cellW + 8), 8 + Math.floor(i / cols) * (cellH + 8)];
          for (const [k, src] of cell.images.entries()) {
            const img = await load(src);
            g.fillStyle = k === cell.images.length - 1 ? '#f6f3ee' : '#dfe9f3';
            g.fillRect(x0 + k * size, y0, size, size);
            if (img) g.drawImage(img, x0 + k * size, y0, size, size);
          }
          g.fillStyle = '#222';
          g.font = '13px sans-serif';
          g.fillText(cell.caption, x0 + 6, y0 + size + caption - 8, cellW - 12);
        }
        return canvas.toDataURL('image/png');
      }, layout)
      .then((url) => writeFileSync(path, Buffer.from(url.split(',')[1], 'base64')));
  for (const c of cards) {
    await compose({ cells: [{ images: [c.front, c.side, c.back, c.sketchUrl], caption: `${c.name}  ${c.note || ''} · ${c.parts} parts · clips ${c.clips.join(' ')}` }], cols: 1, size: 300, caption: 24 }, join(dir, `${slug(c.name)}.png`));
  }
  // The contact sheet: the front view, the walking side view and the sketch of each, three to a row.
  await compose({ cells: cards.map((c) => ({ images: [c.front, c.side, c.sketchUrl], caption: `${c.name}  ${c.note || ''}` })), cols: 3, size: 210, caption: 22 }, join(dir, sheetName));
  await b.close();
  if (errors.length) console.log('page errors:', errors.slice(0, 5));
}

const median = (xs) => {
  const s = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  if (!s.length) return null;
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const { lib, view } = await bundles();
if (renderOnly) {
  // A round's folder is drawn again in place, with its numbers; loose recipes go to render/.
  const roundDir = renderOnly.length === 1 && statSync(renderOnly[0]).isDirectory() && existsSync(join(renderOnly[0], 'results.json')) ? renderOnly[0] : null;
  const files = renderOnly.flatMap((p) => (statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.txt')).map((f) => join(p, f)) : [p]));
  const dir = roundDir ?? join(OUT, 'render');
  mkdirSync(dir, { recursive: true });
  const notes = roundDir ? Object.fromEntries(JSON.parse(readFileSync(join(roundDir, 'results.json'), 'utf8')).results.filter((r) => !r.error).map((r) => [slug(r.name), { name: r.name, note: `${r.tokens} tok · ${r.lines} lines · ${(r.firstPart / 1000).toFixed(1)}s first part · ${(r.total / 1000).toFixed(1)}s` }])) : {};
  await render(files.map((f) => ({ name: notes[basename(f, '.txt')]?.name ?? basename(f, '.txt'), note: notes[basename(f, '.txt')]?.note, model: readFileSync(f, 'utf8') })), view, dir);
  console.log(`rendered ${files.length} into ${dir}`);
} else {
  const api = env();
  const dir = join(OUT, round);
  mkdirSync(dir, { recursive: true });
  const subjects = SUBJECTS.filter((s) => !only || only.some((o) => slug(s.name).startsWith(slug(o))));
  // A few at a time: a dozen streams at once get cut off.
  const parallel = Number(parallelFlag || 4);
  let next = 0;
  const results = [];
  const one = async (s) => {
      try {
        let r;
        for (let attempt = 0; ; attempt++) {
          try {
            r = await request(lib, s, api);
            break;
          } catch (e) {
            if (attempt >= 2) throw e;
            console.log(`${s.name}: retrying after ${e.message.slice(0, 80)} (${e.cause?.code ?? e.cause?.message ?? ''})`);
            await new Promise((ok) => setTimeout(ok, 1500 * (attempt + 1)));
          }
        }
        writeFileSync(join(dir, `${slug(s.name)}.txt`), r.model);
        const lines = r.model.split('\n').filter((l) => l.trim()).length;
        console.log(`${s.name.padEnd(15)} ${String(r.tokens).padStart(5)} tok (${r.reasoning ?? '?'} reasoning)  first part ${r.firstPart} ms  total ${r.total} ms  ${lines} lines  ${r.provider}`);
        return { subject: s, ...r, lines };
      } catch (e) {
        console.log(`${s.name}: FAILED ${e.message.slice(0, 300)} ${e.cause?.code ?? e.cause?.message ?? ''}`);
        return { subject: s, error: e.message };
      }
  };
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      while (next < subjects.length) {
        const i = next++;
        results[i] = await one(subjects[i]);
      }
    }),
  );
  // A round run again for some subjects (--only) keeps the others' results.
  const before = existsSync(join(dir, 'results.json')) ? JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8')).results : [];
  for (const old of before) {
    if (old.error) continue;
    const i = results.findIndex((r) => r.subject.name === old.name);
    const subject = SUBJECTS.find((x) => x.name === old.name);
    if (i < 0 && subject) results.push({ subject, ...old });
    else if (i >= 0 && results[i].error && subject) results[i] = { subject, ...old };
  }
  results.sort((a, b) => SUBJECTS.indexOf(a.subject) - SUBJECTS.indexOf(b.subject));
  const ok = results.filter((r) => !r.error);
  const summary = {
    round,
    effort,
    n: ok.length,
    medianTokens: median(ok.map((r) => r.tokens)),
    medianReasoning: median(ok.map((r) => r.reasoning)),
    medianFirstPart: median(ok.map((r) => r.firstPart)),
    medianTotal: median(ok.map((r) => r.total)),
    medianLines: median(ok.map((r) => r.lines)),
    promptTokens: ok[0]?.promptTokens,
    cost: ok.reduce((s, r) => s + (r.cost || 0), 0),
  };
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ summary, results: results.map(({ subject, ...r }) => ({ name: subject.name, ...r })) }, null, 2));
  console.log(JSON.stringify(summary));
  await render(ok.map((r) => ({ name: r.subject.name, model: r.model, note: `${r.tokens} tok · ${r.lines} lines · ${(r.firstPart / 1000).toFixed(1)}s first part · ${(r.total / 1000).toFixed(1)}s` })), view, dir);
  console.log(`pictures in ${dir}`);
}

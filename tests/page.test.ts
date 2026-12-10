import { describe, expect, it } from 'vitest';
import { applyEdits, checkPage, mendPage, pageNotes, pageOf, parseEdits, readPage, watchPage } from '../src/compiler/page';
import { PAGE_LINE_OFFSET, pageDocument, standalonePage } from '../src/player/pageFrame';
import { ideaProject } from '../src/project/idea';
import { buildRunPackage, packageKey } from '../src/player/package';
import { gameMap } from '../src/project/gameMap';

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Cluck Kart</title>
<script type="application/json" id="amble-game">
{ "howToPlay": "Arrows to drive, Space to fling eggs",
  "world": { "name": "Farmyard Cup", "does": ["3 laps", "hay bales"] },
  "characters": [
    { "name": "Hen", "role": "you", "does": ["drives a kart"], "meets": [{ "who": "Egg Basket", "then": "refills: +3 eggs" }, { "who": "Nobody", "then": "x: y" }] },
    { "name": "Egg Basket", "role": "the prize", "does": ["sits on the track"], "meets": [] }
  ] }
</script>
<style>body { margin: 0 }</style>
</head>
<body>
<svg id="amble-icons" width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol data-name="Hen" viewBox="0 0 64 64"><circle cx="32" cy="36" r="20" fill="#fff8ee"/><script>alert(1)</script></symbol>
  <symbol data-name="Egg Basket" viewBox="0 0 64 64"><rect x="12" y="30" width="40" height="22" fill="#c98a4b"/></symbol>
</svg>
<canvas id="c"></canvas>
<script type="module">
import * as THREE from 'three';
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') });
  let speed = 4;
  function tick() { requestAnimationFrame(tick); }
tick();
</script>
</body>
</html>`;

describe('a page game', () => {
  it('says what it is at its start: its name, how to play, its world, its characters and their portraits', () => {
    const info = readPage(PAGE);
    expect(info).toMatchObject({ title: 'Cluck Kart', howToPlay: 'Arrows to drive, Space to fling eggs', world: { name: 'Farmyard Cup', does: ['3 laps', 'hay bales'] } });
    expect(info.characters.map((c) => [c.name, c.role])).toEqual([
      ['Hen', 'you'],
      ['Egg Basket', 'the prize'],
    ]);
    // A portrait is a picture and nothing else.
    expect(info.characters[0].icon).toContain('<circle');
    expect(info.characters[0].icon).not.toContain('script');
    // The map: the world first; a meeting with someone who isn't in the game is left out.
    const notes = pageNotes(info);
    expect(notes[0]).toMatchObject({ name: 'World: Farmyard Cup', role: 'the world' });
    expect(notes[1].meets).toEqual([{ who: 'Egg Basket', then: 'refills: +3 eggs' }]);
  });

  it('is read as it streams: each part as soon as it is whole, once', () => {
    const seen: string[] = [];
    const watch = watchPage({ title: (t) => seen.push(`title ${t}`), game: (g) => seen.push(`game ${g.characters.length}`), icon: (name) => seen.push(`icon ${name}`) });
    for (let i = 0; i <= PAGE.length; i += 40) watch(PAGE.slice(0, i));
    watch(PAGE);
    expect(seen).toEqual(['title Cluck Kart', 'game 2', 'icon Hen', 'icon Egg Basket']);
  });

  it('comes out of a reply whole, without a fence or an import map of its own', () => {
    const reply = '```html\n' + PAGE.replace('<style>', '<script type="importmap">{"imports":{"three":"https://elsewhere.example/three.js"}}</script>\n<style>') + '\n```';
    const page = pageOf(reply);
    expect(page.startsWith('<!doctype html>')).toBe(true);
    expect(page).not.toContain('importmap');
    expect(page).not.toContain('```');
    expect(checkPage(page)).toEqual([]);
    expect(checkPage(page.replace('let speed = 4;', 'let speed = ;'))[0]).toMatch(/doesn't parse/);
    expect(checkPage('<!doctype html><html><body><p>hi</p></body></html>').length).toBeGreaterThan(0);
  });

  it('is changed by edits: exact text, or the same lines whatever their indent; what is not there is handed back', () => {
    const reply = `Here you go.
<<<<<<< FIND
  let speed = 4;
=======
  let speed = 9;
  let boost = 2;
>>>>>>> END
<<<<<<< FIND
function tick() { requestAnimationFrame(tick); }
=======
function tick() { requestAnimationFrame(tick); speed += boost; }
>>>>>>> END
<<<<<<< FIND
let nothingLikeThis = 1;
=======
let x = 2;
>>>>>>> END`;
    const edits = parseEdits(reply);
    expect(edits).toHaveLength(3);
    const { page, failed } = applyEdits(PAGE, edits);
    expect(page).toContain('  let speed = 9;\n  let boost = 2;');
    // (Found by its lines, though the page indents them: the new line takes the page's indent.)
    expect(page).toContain('  function tick() { requestAnimationFrame(tick); speed += boost; }');
    expect(failed.map((e) => e.find)).toEqual(['let nothingLikeThis = 1;']);
    expect(checkPage(page)).toEqual([]);
  });

  it("never lets an edit's own punctuation into the page", () => {
    const small = '<!doctype html>\n<html><head><title>T</title></head><body><canvas></canvas>\n<script type="module">\nlet speed = 9;\nlet lives = 3;\n</script>\n</body></html>';
    // A second ======= written just before END is punctuation, not code.
    const doubled = '<<<<<<< FIND\nlet speed = 9;\n=======\nlet speed = 3;\n=======\n>>>>>>> END';
    expect(parseEdits(doubled)).toEqual([{ find: 'let speed = 9;', replace: 'let speed = 3;' }]);
    expect(applyEdits(small, parseEdits(doubled)).page).toContain('\nlet speed = 3;\nlet lives = 3;');
    // A block left open runs into the next one: it is not placed (and is asked for again), and the page stays as it was.
    const open = '<<<<<<< FIND\nlet speed = 9;\n=======\nlet speed = 3;\n<<<<<<< FIND\nlet lives = 3;\n=======\nlet lives = 5;\n>>>>>>> END';
    const { page, failed } = applyEdits(small, parseEdits(open));
    expect(page).toBe(small);
    expect(failed).toHaveLength(1);
    // Left in a page all the same, it is named as what is wrong with it.
    const left = small.replace('let speed = 9;', 'let speed = 9;\n=======');
    expect(checkPage(left).join(' ')).toMatch(/doesn't parse/);
    expect(checkPage(left).join(' ')).toMatch(/edit punctuation/);
    // (A row of ===== in a comment of a page that runs is nobody's problem.)
    expect(checkPage(small.replace('let speed = 9;', '/*\n=======\n*/\nlet speed = 9;'))).toEqual([]);
  });

  it('keeps what the editor reads of it whole: a portrait or a manifest an edit broke is put back as it was', () => {
    // An edit cut the Hen's portrait in half, and added a character with a portrait of its own.
    const cut = PAGE.replace('<symbol data-name="Hen" viewBox="0 0 64 64">', ' viewBox="0 0 64 64">')
      .replace('"characters": [', '"characters": [ { "name": "Fox", "role": "chases you", "does": [], "meets": [] },')
      .replace('</svg>', '<symbol data-name="Fox" viewBox="0 0 64 64"><circle cx="32" cy="32" r="9" fill="#f07a2b"/></symbol>\n</svg>');
    expect(readPage(cut).characters.find((c) => c.name === 'Hen')!.icon).toBe('');
    const { page, mended } = mendPage(PAGE, cut);
    expect(mended).toEqual(["Hen's portrait"]);
    expect(readPage(page).characters.map((c) => [c.name, Boolean(c.icon)])).toEqual([
      ['Fox', true],
      ['Hen', true],
      ['Egg Basket', true],
    ]);
    // A manifest that no longer parses: the one before stands. A page that lost nothing is left alone.
    const broken = mendPage(PAGE, PAGE.replace('"howToPlay":', '"howToPlay" '));
    expect(broken.mended).toEqual(['what the game says of itself']);
    expect(readPage(broken.page).characters).toHaveLength(2);
    expect(mendPage(PAGE, PAGE)).toEqual({ page: PAGE, mended: [] });
    // A character the change removed takes its portrait with it.
    const gone = PAGE.replace(/,\s*\{ "name": "Egg Basket"[^}]*\}/, '').replace(/<symbol data-name="Egg Basket"[\s\S]*?<\/symbol>/, '');
    expect(mendPage(PAGE, gone).mended).toEqual([]);
  });

  it('runs locked, with Three.js from Amble and its own lines still counted from its first', () => {
    const doc = pageDocument(PAGE, { origin: 'https://amble.example', base: 'https://amble.example/', run: true });
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain('"three":"https://amble.example/lib/three@0.187.0/build/three.module.js"');
    expect(doc).toContain('let running = true;');
    expect(pageDocument(PAGE, { origin: 'https://amble.example', base: 'https://amble.example/', run: false })).toContain('let running = false;');
    // The characters' models are drawn for the map only when asked (once per page).
    expect(doc).toContain('const wantModels = false;');
    expect(pageDocument(PAGE, { origin: 'https://amble.example', base: 'https://amble.example/', run: false, models: true })).toContain('const wantModels = true;');
    expect(doc).not.toContain('MODELS;');
    // It plays as fast as life, unless it is a trial.
    expect(doc).toContain('const fast = 1;');
    expect(pageDocument(PAGE, { origin: 'https://amble.example', base: 'https://amble.example/', run: true, fast: 8 })).toContain('const fast = 8;');
    // The frame's own head comes first, then the page as it is.
    expect(doc.startsWith('<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\';')).toBe(true);
    expect(doc.endsWith(`</script></head>${PAGE}`)).toBe(true);
    // The page's line 5 (its title) is that many lines further down in the frame, like every line of it, from its first.
    const lines = doc.split('\n');
    expect(lines[4 + PAGE_LINE_OFFSET]).toBe('<title>Cluck Kart</title>');
    expect(lines[PAGE_LINE_OFFSET].endsWith('</head><!doctype html>')).toBe(true);
    expect(lines.slice(PAGE_LINE_OFFSET + 1)).toEqual(PAGE.split('\n').slice(1));
    expect(standalonePage(PAGE)).toContain('cdn.jsdelivr.net/npm/three@');
    expect(standalonePage(PAGE)).not.toContain('Content-Security-Policy');
  });

  it('is locked before any of it is read, whatever it says of its own <head>', () => {
    // A page from a stranger's project: its first <head> is in a comment, and a script follows at once.
    const crafted = '<!--<head>--><script>fetch("https://elsewhere.example/")</script>\n<html><head><title>x</title></head><body></body></html>';
    const doc = pageDocument(crafted, { origin: 'https://amble.example', base: 'https://amble.example/', run: true });
    const lock = doc.indexOf('<meta http-equiv="Content-Security-Policy"');
    expect(doc.slice(0, lock)).toBe('<!doctype html><html><head>');
    expect(doc.match(/Content-Security-Policy/g)).toHaveLength(1);
    // All of the page comes after the frame's head has closed, and none of it has moved.
    expect(doc.endsWith(`</script></head>${crafted}`)).toBe(true);
    expect(doc.indexOf('<!--')).toBeGreaterThan(doc.indexOf('<script type="importmap">'));
    // No <html>, no <head>, a <header>: the same.
    for (const page of ['<script>alert(1)</script>', '<body><header>Hi</header><script>alert(1)</script></body>', '<html><script>alert(1)</script></html>']) {
      const d = pageDocument(page, { origin: 'https://amble.example', base: 'https://amble.example/', run: false });
      expect(d.startsWith('<!doctype html><html><head><meta http-equiv="Content-Security-Policy"')).toBe(true);
      expect(d.endsWith(`</head>${page}`)).toBe(true);
    }
  });

  it('leaves Amble with Three.js from a CDN in its own <head> (a <header> is not one)', () => {
    const map = '<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@';
    expect(standalonePage(PAGE)).toContain(`<html lang="en">\n<head>${map}`);
    // A page with a <header> and no <head> gets a head of its own, before its body.
    const page = '<!doctype html><html lang="en"><body><header class="top">Hi</header><script type="module">import * as THREE from "three";</script></body></html>';
    const out = standalonePage(page);
    expect(out.startsWith(`<!doctype html><html lang="en"><head>${map}`)).toBe(true);
    expect(out.endsWith('</script></head><body><header class="top">Hi</header><script type="module">import * as THREE from "three";</script></body></html>')).toBe(true);
  });

  it('goes to the player as it is, and the map shows its characters by their portraits', () => {
    const game = ideaProject('hens race karts', 'go wild', '', '3d');
    const info = readPage(PAGE);
    game.compiled = {
      createdAt: 1, model: 'm', mode: '3d', inputHash: '', summary: '', howToPlay: info.howToPlay, warnings: [], revised: [], questions: [], issues: [],
      code: [{ targetId: game.stage.id, targetName: 'Stage', className: 'Page', source: PAGE, runSource: '' }],
      sprites: [{ id: 's1', name: 'Hen', description: 'you', x: 0, y: 0, size: 100, direction: 90, visible: true, rotationStyle: 'all around' }],
      assets: [{ id: 'a1', kind: 'image', name: 'portrait', dataUrl: 'data:image/svg+xml;utf8,<svg/>', mime: 'image/svg+xml', width: 64, height: 64, resolution: 1, centerX: 32, centerY: 32, description: '', targetId: 's1', targetName: 'Hen', request: 'portrait' }],
      map: pageNotes(info),
      page: PAGE,
    };
    const pkg = buildRunPackage(game);
    expect(pkg).toMatchObject({ mode: '3d', targets: [], page: PAGE });
    expect(packageKey(game)).not.toBe(packageKey({ ...game, compiled: { ...game.compiled, page: `${PAGE} ` } }));
    const map = gameMap(game);
    expect(map.map((c) => c.name)).toEqual(['Farmyard Cup', 'Hen']);
    expect(map[1]).toMatchObject({ role: 'you', picture: 'data:image/svg+xml;utf8,<svg/>' });
  });
});

describe("a page game's sound", () => {
  it('starts on or off as the speaker button is, and the switch is in the frame before the page', async () => {
    const { pageDocument } = await import('../src/player/pageFrame');
    const page = '<!doctype html>\n<html><head><title>T</title></head><body></body></html>';
    const on = pageDocument(page, { origin: 'https://amble.example', base: 'https://amble.example/', run: true });
    const off = pageDocument(page, { origin: 'https://amble.example', base: 'https://amble.example/', run: true, sound: false });
    expect(on).toContain(')(true);');
    expect(off).toContain(')(false);');
    expect(off).not.toContain('SOUND_ON');
    expect(off.indexOf('maxChannelCount')).toBeGreaterThan(0);
    expect(off.indexOf('maxChannelCount')).toBeLessThan(off.indexOf('<title>T</title>'));
    // The frame's script still parses with the switch in it.
    const script = /<script>([\s\S]*?)<\/script>/.exec(off)![1];
    expect(() => new Function(script)).not.toThrow();
  });
});

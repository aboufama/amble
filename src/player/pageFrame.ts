/**
 * The frame a page game runs in (src/compiler/page.ts): the page as the model wrote it, after a
 * <head> of the frame's own with three things in it:
 *  - the same lock as every Amble game: a Content-Security-Policy that lets nothing reach the
 *    network (the frame is sandboxed too, with an opaque origin, so it can't read the editor);
 *  - Three.js, by an import map to Amble's own copy (/lib/three@version, or a CDN for an exported page);
 *  - a small script that speaks the player's protocol for it: hello, start and stop (it holds the
 *    page's animation frames and sound while stopped), a picture of the stage, keys sent from the
 *    editor, and what goes wrong.
 * The frame's head comes before anything of the page's, so nothing the page says (it may be a
 * stranger's, in a shared project) can move the lock or run ahead of it.
 */
import { CHANNEL } from './protocol';

const THREE_VERSION = '0.187.0';
/** Where Amble serves Three.js from (vite.config.ts copies it there). The version is in the address, so a copy can be kept for good. */
export const THREE_PATH = `lib/three@${THREE_VERSION}/`;
/** For a page that leaves Amble (Export): Three.js from a public CDN. */
export const THREE_CDN = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/`;

/** The import map: `three`, and its add-ons. */
export function importMap(base: string): string {
  return JSON.stringify({ imports: { three: `${base}build/three.module.js`, 'three/addons/': `${base}examples/jsm/`, 'three/examples/jsm/': `${base}examples/jsm/` } });
}

/**
 * What runs first in the frame. `RUN` is replaced by whether the game starts running; while it
 * doesn't, the page draws its first few frames (so the stage shows the game) and then holds still.
 */
const SHIM = `(() => {
  const CH = ${JSON.stringify(CHANNEL)};
  const post = (m) => { try { parent.postMessage(Object.assign({ channel: CH }, m), '*'); } catch (e) {} };
  // No storage in a sandboxed frame: a stand-in in memory, so a page that reaches for it doesn't stop.
  const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => void m.set(String(k), String(v)), removeItem: (k) => void m.delete(String(k)), clear: () => m.clear(), key: (i) => Array.from(m.keys())[i] ?? null, get length() { return m.size; } }; };
  for (const name of ['localStorage', 'sessionStorage']) { try { Object.defineProperty(window, name, { value: memory(), configurable: true }); } catch (e) {} }
  // A picture of the stage can be taken at any time: WebGL keeps what it drew.
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attrs) { return getContext.call(this, type, /webgl/.test(String(type)) ? Object.assign({}, attrs, { preserveDrawingBuffer: true }) : attrs); };
  // Stopped, the page's frames wait (after the first few, which draw the stage) and its sound is quiet.
  let running = RUN;
  let drawn = 0;
  let held = [];
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => { if (running || drawn++ < 6) return raf(fn); held.push(fn); return 0; };
  const audio = [];
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = window[name];
    if (!Real) continue;
    window[name] = class extends Real { constructor(...a) { super(...a); audio.push(this); if (!running) this.suspend().catch(() => {}); } };
  }
  const go = (on) => {
    running = on;
    for (const a of audio) (on ? a.resume() : a.suspend()).catch(() => {});
    if (on) { const waiting = held; held = []; for (const fn of waiting) raf(fn); }
    post({ type: 'status', state: on ? 'running' : 'stopped' });
  };
  // What goes wrong, and what the page logs.
  const say = (message, line) => post(Object.assign({ type: 'error', phase: 'run', message: String(message).slice(0, 500) }, line ? { line } : {}));
  window.addEventListener('error', (e) => say(e.message || (e.target && e.target.src ? 'A script did not load: ' + e.target.src : 'Something went wrong'), e.lineno), true);
  window.addEventListener('unhandledrejection', (e) => say((e.reason && e.reason.message) || e.reason));
  for (const level of ['log', 'warn', 'error']) {
    const real = console[level].bind(console);
    console[level] = (...a) => { real(...a); post({ type: 'log', level, message: a.map((x) => (typeof x === 'string' ? x : (x && x.message) || (() => { try { return JSON.stringify(x); } catch (e) { return String(x); } })())).join(' ').slice(0, 500) }); };
  }
  const picture = (id) => {
    let best = null;
    for (const c of document.querySelectorAll('canvas')) if (c.width * c.height > 4 && (!best || c.width * c.height > best.width * best.height)) best = c;
    let url = null;
    try {
      if (best) {
        const out = document.createElement('canvas');
        out.width = 480; out.height = 360;
        const k = Math.max(480 / best.width, 360 / best.height);
        const ctx = out.getContext('2d');
        ctx.fillStyle = getComputedStyle(document.body).backgroundColor || '#000';
        ctx.fillRect(0, 0, 480, 360);
        ctx.drawImage(best, (480 - best.width * k) / 2, (360 - best.height * k) / 2, best.width * k, best.height * k);
        url = out.toDataURL('image/jpeg', 0.78);
      }
    } catch (e) {}
    post({ type: 'snapshot', id, dataUrl: url });
  };
  const down = new Set();
  const key = (phase, k, code) => {
    if (phase === 'down') down.add(code + '|' + k); else down.delete(code + '|' + k);
    (document.body || document).dispatchEvent(new KeyboardEvent(phase === 'down' ? 'keydown' : 'keyup', { key: k, code, bubbles: true, cancelable: true }));
  };
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== parent || !m || m.channel !== CH) return;
    if (m.type === 'key') key(m.phase, m.key, m.code);
    else if (m.type === 'releaseKeys') { for (const k of Array.from(down)) { const [code, name] = k.split('|'); key('up', name, code); } }
    else if (m.type === 'snapshot') picture(m.id);
    else if (m.type === 'stop') go(false);
    else if (m.type === 'greenFlag') go(true);
  });
  post({ type: 'hello' });
  window.addEventListener('load', () => { post({ type: 'loaded' }); post({ type: 'status', state: running ? 'running' : 'idle' }); if (running) window.focus(); });
})();`;

/** How many lines the script above puts before the page's own (errors say lines of the page as it was written). */
export const PAGE_LINE_OFFSET = SHIM.split('\n').length - 1;

/** The lock: scripts from Amble's own address (Three.js) and the page's own; nothing else from anywhere. */
function policy(origin: string): string {
  return ["default-src 'none'", `script-src ${origin} 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:`, "style-src 'unsafe-inline'", 'img-src data: blob:', 'media-src data: blob:', 'connect-src data: blob:', 'font-src data:', 'worker-src blob:'].join('; ');
}

/** Puts `head` first in the page's <head> (a page without one gets it at its very start). */
function withHead(page: string, head: string): string {
  // (<head>, not <header>.)
  const at = /<head(\s[^>]*)?>/i.exec(page);
  if (at) return page.slice(0, at.index + at[0].length) + head + page.slice(at.index + at[0].length);
  const html = /<html(\s[^>]*)?>/i.exec(page);
  if (html) return `${page.slice(0, html.index + html[0].length)}<head>${head}</head>${page.slice(html.index + html[0].length)}`;
  return `<!doctype html><html><head>${head}</head>${page}</html>`;
}

/**
 * The frame's document for a page game: locked, with Three.js and Amble's controls. `run`: it starts playing at once.
 * The frame's own <head> comes first, whole, and then the page exactly as it is: the browser folds the
 * page's doctype, <html> and <head> into the ones already there. (Looking for the page's <head> to put
 * the lock in would let the page say where: `<!--<head>-->` put it in a comment.) No line break outside
 * the script, so the page's first line starts on the line the script ends on: see PAGE_LINE_OFFSET.
 */
export function pageDocument(page: string, opts: { origin: string; base: string; run: boolean }): string {
  const head = `<meta http-equiv="Content-Security-Policy" content="${policy(opts.origin)}"><script>${SHIM.replace('let running = RUN;', `let running = ${opts.run ? 'true' : 'false'};`)}</script><script type="importmap">${importMap(`${opts.base}${THREE_PATH}`)}</script>`;
  return `<!doctype html><html><head>${head}</head>${page}`;
}

/** A page game as a file of its own (Export): the page with Three.js from a CDN, and nothing of Amble's. */
export function standalonePage(page: string): string {
  return withHead(page, `<script type="importmap">${importMap(THREE_CDN)}</script>`);
}

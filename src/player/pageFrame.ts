/**
 * The frame a page game runs in (src/compiler/page.ts): the page as the model wrote it, after a
 * <head> of the frame's own with three things in it:
 *  - the same lock as every Amble game: a Content-Security-Policy that lets nothing reach the
 *    network (the frame is sandboxed too, with an opaque origin, so it can't read the editor);
 *  - Three.js, by an import map to Amble's own copy (/lib/three@version, or a CDN for an exported page);
 *  - a small script that speaks the player's protocol for it: hello, start and stop (it holds the
 *    page's animation frames and sound while stopped), a picture of the stage, keys sent from the
 *    editor, what goes wrong, and a picture of each character's own 3D model, for the map.
 * The frame's head comes before anything of the page's, so nothing the page says (it may be a
 * stranger's, in a shared project) can move the lock or run ahead of it.
 */
import { runtimeImports } from '../runtime/modules';
import { installBoxSurfaces, SURFACE_CONFLICT } from './boxSurfaces';
import { CHANNEL } from './protocol';
import { renderTitle } from './titleShot';
import { soundSwitch } from './sound';

const THREE_VERSION = '0.187.0';
/** Where Amble serves Three.js from (vite.config.ts copies it there). The version is in the address, so a copy can be kept for good. */
export const THREE_PATH = `lib/three@${THREE_VERSION}/`;
/** For a page that leaves Amble (Export): Three.js from a public CDN. */
export const THREE_CDN = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/`;

/** The import map: `three`, and its add-ons. */
export function importMap(base: string, modules: Record<string, string> = {}): string {
  return JSON.stringify({ imports: { ...modules, three: `${base}build/three.module.js`, 'three/addons/': `${base}examples/jsm/`, 'three/examples/jsm/': `${base}examples/jsm/` } });
}

/**
 * What runs first in the frame. `RUN` is replaced by whether the game starts running; while it
 * doesn't, the page draws its first few frames (so the stage shows the game) and then holds still.
 */
const SHIM = `(() => {
  window.ambleFrameTitle = (${renderTitle.toString()});
  const CH = ${JSON.stringify(CHANNEL)};
  const post = (m) => { try { parent.postMessage(Object.assign({ channel: CH }, m), '*'); } catch (e) {} };
  // No storage in a sandboxed frame: a stand-in in memory, so a page that reaches for it doesn't stop.
  const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => void m.set(String(k), String(v)), removeItem: (k) => void m.delete(String(k)), clear: () => m.clear(), key: (i) => Array.from(m.keys())[i] ?? null, get length() { return m.size; } }; };
  for (const name of ['localStorage', 'sessionStorage']) { try { Object.defineProperty(window, name, { value: memory(), configurable: true }); } catch (e) {} }
  // A picture of the stage can be taken at any time: WebGL keeps what it drew.
  const getContext = HTMLCanvasElement.prototype.getContext;
  const initialized = new WeakSet();
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    const ctx = getContext.call(this, type, /webgl/.test(String(type)) ? Object.assign({}, attrs, { preserveDrawingBuffer: true }) : attrs);
    if (ctx) initialized.add(this);
    return ctx;
  };
  // Stopped, the page's frames wait (after the first few, which draw the stage) and its sound is quiet.
  let running = RUN;
  let drawn = 0;
  let held = [];
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => { if (running || drawn++ < 6) return raf(fn); held.push(fn); return 0; };
  // A trial (src/compiler/trial.ts) plays the page faster than life, to see more of it in the time it has: each real frame
  // runs several of the page's frames, on a clock that moves a sixtieth of a second for each.
  const fast = FAST;
  if (fast > 1) {
    let clock = performance.now();
    try { performance.now = () => clock; } catch (e) {}
    let queue = [];
    let asked = false;
    let ids = 0;
    const pump = () => {
      asked = false;
      for (let i = 0; i < fast && queue.length; i++) {
        const batch = queue;
        queue = [];
        clock += 1000 / 60;
        for (const q of batch) {
          try { q.fn(clock); } catch (e) {
            const at = /srcdoc:(\d+):\d+/.exec(String(e && e.stack));
            post(Object.assign({ type: 'error', phase: 'run', message: String((e && e.message) || e).slice(0, 500) }, at ? { line: Number(at[1]) } : {}));
          }
        }
      }
      if (queue.length && !asked) { asked = true; raf(pump); }
    };
    window.requestAnimationFrame = (fn) => { const id = ++ids; queue.push({ id, fn }); if (!asked) { asked = true; raf(pump); } return id; };
    window.cancelAnimationFrame = (id) => { queue = queue.filter((q) => q.id !== id); };
  }
  // The editor's speaker button: the page's sound goes through a gain of the frame's (src/player/sound.ts).
  const setSound = (${soundSwitch.toString()})(SOUND_ON);
  const audio = [];
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = window[name];
    if (!Real) continue;
    window[name] = class extends Real { constructor(...a) { super(...a); audio.push(this); if (!running) this.suspend().catch(() => {}); } };
  }
  const go = (on) => {
    running = on;
    if (!on) {
      window.dispatchEvent(new Event('amble-stop'));
      if (document.pointerLockElement) document.exitPointerLock();
    }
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
    // Pick by area on the stage. Scratch buffers and high-DPI minimaps can
    // have many more backing pixels than the actual game.
    let best = null, area = 0;
    for (const c of document.querySelectorAll('canvas')) {
      if ((fast > 1 && !initialized.has(c)) || c.width * c.height <= 4) continue;
      const style = getComputedStyle(c);
      if (style.visibility !== 'visible' || style.opacity === '0' ||
          (c.checkVisibility && !c.checkVisibility({ checkOpacity: true }))) continue;
      const rect = c.getBoundingClientRect();
      const w = Math.min(innerWidth, rect.right) - Math.max(0, rect.left);
      const h = Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top);
      if (w > 0 && h > 0 && w * h > area) { best = c; area = w * h; }
    }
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
  // The map shows the game's own models. The page names the function that builds each character
  // (window.ambleModels); each is built here once and drawn alone, on a clear background.
  const wantModels = MODELS;
  const portraits = async () => {
    const made = window.ambleModels;
    const names = made && typeof made === 'object' ? Object.keys(made).filter((n) => typeof made[n] === 'function').slice(0, 12) : [];
    if (!names.length) return false;
    const pictures = {};
    let renderer = null;
    try {
      const T = await import('three');
      const size = 320;
      const canvas = document.createElement('canvas');
      renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
      renderer.setPixelRatio(1);
      renderer.setSize(size, size, false);
      renderer.setClearColor(0x000000, 0);
      const fov = 24;
      const t = Math.tan((fov * Math.PI) / 360);
      // Seen from the front, a little to one side and from above.
      const dir = new T.Vector3(0.6, 0.4, 1).normalize();
      for (const name of names) {
        try {
          let model = made[name]();
          if (!model || !model.isObject3D) continue;
          // (One that is already in the game stays there: its copy is drawn.)
          if (model.parent) model = model.clone(true);
          const scene = new T.Scene();
          const sun = new T.DirectionalLight(0xffffff, 2.2);
          sun.position.set(-1.5, 3, 2.5);
          scene.add(new T.HemisphereLight(0xffffff, 0xa3a8b5, 1.8), sun, model);
          scene.updateMatrixWorld(true);
          // The box around what can be seen of it.
          const box = new T.Box3();
          const part = new T.Box3();
          const grow = (o) => {
            if (!o.visible) return;
            if (o.geometry && (o.isMesh || o.isLine || o.isPoints)) {
              if (o.isInstancedMesh || o.isSkinnedMesh) { o.computeBoundingBox(); part.copy(o.boundingBox); }
              else { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); part.copy(o.geometry.boundingBox); }
              if (!part.isEmpty()) box.union(part.applyMatrix4(o.matrixWorld));
            }
            for (const c of o.children) grow(c);
          };
          grow(model);
          if (box.isEmpty()) box.setFromObject(model);
          if (box.isEmpty()) continue;
          const center = box.getCenter(new T.Vector3());
          const camera = new T.PerspectiveCamera(fov, 1, 0.01, 1000);
          camera.position.copy(center).add(dir);
          camera.lookAt(center);
          camera.updateMatrixWorld(true);
          const view = camera.matrixWorld.clone().invert();
          // As near as it can be with every corner of the box in the picture.
          let d = 0;
          for (let i = 0; i < 8; i++) {
            const v = new T.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(view);
            d = Math.max(d, Math.abs(v.x) / t + v.z + 1, Math.abs(v.y) / t + v.z + 1);
          }
          d = Math.max(d * 1.06, 0.001);
          camera.position.copy(center).addScaledVector(dir, d);
          camera.near = d / 50;
          camera.far = d * 20;
          camera.updateProjectionMatrix();
          camera.lookAt(center);
          renderer.render(scene, camera);
          pictures[name] = canvas.toDataURL('image/png');
          scene.remove(model);
        } catch (e) {}
      }
    } catch (e) {}
    if (renderer) { try { renderer.dispose(); } catch (e) {} }
    post({ type: 'models', pictures });
    return true;
  };
  // (A page may name its models a moment after it loads: asked three times, then there are none.)
  const askModels = (n) => portraits().then((ok) => { if (ok) return; if (n < 2) setTimeout(() => askModels(n + 1), n ? 2500 : 500); else post({ type: 'models', pictures: {} }); }, () => {});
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
    else if (m.type === 'sound') setSound(m.on === true);
  });
  // (Escape leaves full screen: the editor can't hear keys pressed in here, so it is told.)
  window.addEventListener('pointerdown', (e) => { if (e.isTrusted) post({ type: 'input', pointer: true }); }, true);
  window.addEventListener('keydown', (e) => { if (e.isTrusted && !e.repeat) post({ type: 'input', pointer: false }); }, true);
  document.addEventListener('pointerlockchange', () => post({ type: 'mouseLock', locked: !!document.pointerLockElement }));
  document.addEventListener('pointerlockerror', () => post({ type: 'mouseLock', denied: true }));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (document.pointerLockElement) { document.exitPointerLock(); e.stopImmediatePropagation(); }
    else post({ type: 'escape' });
  }, true);
  post({ type: 'hello' });
  window.addEventListener('load', () => { post({ type: 'loaded' }); post({ type: 'status', state: running ? 'running' : 'idle' }); if (running && fast === 1) window.focus(); if (wantModels) setTimeout(() => askModels(0), 0); });
})();`;

/** The name a character's model picture goes by. */
export const modelKey = (name: string): string => name.trim().toLowerCase();

/** The pictures a frame sent of its models, made safe: PNGs and nothing else, a few of them, by name in lower case. (What a page game's frame sends is whatever its page likes.) */
export function modelPictures(given: unknown): Record<string, string> {
  const pictures: Record<string, string> = {};
  for (const [name, url] of given && typeof given === 'object' ? Object.entries(given as Record<string, unknown>).slice(0, 12) : []) {
    if (typeof url === 'string' && url.startsWith('data:image/png;base64,') && url.length < 600_000) pictures[modelKey(name).slice(0, 80)] = url;
  }
  return pictures;
}

/** Run before the game's first module, using the same Three instance. Keep the
 * injected module on one line so errors keep pointing to the author's code. */
function surfaceModule(page: string, trial = false) {
  if (!/(BoxGeometry|PCFSoftShadowMap)/.test(page) || !/['"]three['"]/.test(page)) return '';
  return `<script type="module">import * as T from 'three';(${installBoxSurfaces.toString().replace(/\r?\n/g, ' ')})(T,${JSON.stringify(trial ? SURFACE_CONFLICT : '')});</script>`;
}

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
 * `models`: it also draws each character's model, for the map (once per page is enough: see host.ts).
 * `fast`: it plays this many times faster than life (a trial run).
 * The frame's own <head> comes first, whole, and then the page exactly as it is: the browser folds the
 * page's doctype, <html> and <head> into the ones already there. (Looking for the page's <head> to put
 * the lock in would let the page say where: `<!--<head>-->` put it in a comment.) No line break outside
 * the script, so the page's first line starts on the line the script ends on: see PAGE_LINE_OFFSET.
 */
export function pageDocument(page: string, opts: { origin: string; base: string; run: boolean; models?: boolean; fast?: number; sound?: boolean }): string {
  const shim = SHIM.replace('let running = RUN;', `let running = ${opts.run ? 'true' : 'false'};`)
    .replace(')(SOUND_ON);', `)(${opts.sound === false ? 'false' : 'true'});`)
    .replace('const wantModels = MODELS;', `const wantModels = ${opts.models ? 'true' : 'false'};`)
    .replace('const fast = FAST;', `const fast = ${Math.max(1, Math.min(16, Math.round(opts.fast ?? 1)))};`);
  const head = `<meta http-equiv="Content-Security-Policy" content="${policy(opts.origin)}"><script>${shim}</script><script type="importmap">${importMap(`${opts.base}${THREE_PATH}`, page.includes('amble/1/') ? runtimeImports(opts.base) : {})}</script>${surfaceModule(page, (opts.fast ?? 1) > 1)}`;
  return `<!doctype html><html><head>${head}</head>${page}`;
}

/** A page game as a file of its own (Export): the page with Three.js from a CDN, and any requested runtime modules embedded. */
export function standalonePage(page: string, modules: Record<string, string> = {}): string {
  const title = page.includes('ambleFrameTitle') ? `<script>window.ambleFrameTitle=(${renderTitle.toString()});</script>` : '';
  return withHead(page, `<script type="importmap">${importMap(THREE_CDN, modules)}</script>${surfaceModule(page)}${title}`);
}

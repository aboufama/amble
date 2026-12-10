/**
 * Amble's 3D player (amble-player-3d.js): runs inside the same sandboxed iframe as the 2D player
 * (or a standalone exported page), speaks the same protocol, and builds, starts and stops 3D games
 * on one Three.js renderer (one WebGL context, reused by every game).
 */
import * as THREE from 'three';
import { STAGE_HEIGHT, STAGE_WIDTH, type RunPackage, type ToPlayer } from '../player/protocol';
import { soundSwitch } from '../player/sound';
import { forwardConsole, onEditorMessage, post, reportError, resetReports } from '../engine/bridge';
import { clearGameTimers } from '../engine/sandbox';
import { UI_CSS } from '../engine/ui';
import { Game, type GameHost, type GameState } from './game';

const standalone = Boolean(document.getElementById('amble-package')) || window.parent === window;

const style = document.createElement('style');
style.textContent = `
html, body { margin: 0; height: 100%; overflow: hidden; background: #111; }
#amble-viewport { position: absolute; overflow: hidden; background: #cfe6f7; }
#amble-viewport canvas { position: absolute; left: 0; top: 0; outline: none; touch-action: none; display: block; }
#amble-ui-host { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
.amble-loading { position: absolute; inset: 0; display: grid; place-items: center; font: 600 14px system-ui, sans-serif; color: #567; }
.amble-start { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0,0,0,0.35); cursor: pointer; }
.amble-start button { font: 700 22px system-ui, sans-serif; padding: 14px 34px; border-radius: 40px; border: none; background: #4cbf56; color: white; box-shadow: 0 5px 0 #2f8a37; cursor: pointer; }
${UI_CSS}
`;
document.head.append(style);

const viewport = document.createElement('div');
viewport.id = 'amble-viewport';
const uiHost = document.createElement('div');
uiHost.id = 'amble-ui-host';
document.body.append(viewport);

let renderer: THREE.WebGLRenderer | null = null;
let canvas: HTMLCanvasElement;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  canvas = renderer.domElement;
} catch (err) {
  // No WebGL: the game still loads (and reports), it just can't be drawn.
  canvas = document.createElement('canvas');
  reportError(new Error(`3D needs WebGL, which this browser can't give: ${(err as Error).message}`), { phase: 'load' });
}
canvas.id = 'amble-canvas';
canvas.tabIndex = 0;
viewport.append(canvas, uiHost);

/** At most one pixel per CSS pixel; less while frames run slow. */
const MAX_RATIO = 1;
let ratio = Math.min(MAX_RATIO, window.devicePixelRatio || 1);
let size = { w: STAGE_WIDTH, h: STAGE_HEIGHT };

function layout(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const scale = Math.min(w / STAGE_WIDTH, h / STAGE_HEIGHT);
  const vw = Math.max(1, Math.floor(STAGE_WIDTH * scale));
  const vh = Math.max(1, Math.floor(STAGE_HEIGHT * scale));
  viewport.style.width = `${vw}px`;
  viewport.style.height = `${vh}px`;
  viewport.style.left = `${Math.floor((w - vw) / 2)}px`;
  viewport.style.top = `${Math.floor((h - vh) / 2)}px`;
  const uiRoot = uiHost.firstElementChild as HTMLElement | null;
  if (uiRoot) uiRoot.style.transform = `scale(${vw / STAGE_WIDTH})`;
  size = { w: vw, h: vh };
  renderer?.setPixelRatio(ratio);
  renderer?.setSize(vw, vh, true);
}

let game: Game | null = null;
let lastPackage: RunPackage | null = null;
let loadSeq = 0;
let starting = false;

const host: GameHost = {
  renderer,
  canvas,
  uiParent: uiHost,
  onStateChange(state: GameState) {
    post({ type: 'status', state });
  },
  requestRestart() {
    setTimeout(() => void load(lastPackage, true), 0);
  },
};

async function load(pkg: RunPackage | null, start: boolean): Promise<void> {
  if (!pkg) return;
  if (!start && (starting || game?.state === 'running' || game?.state === 'paused')) {
    lastPackage = pkg;
    return;
  }
  const seq = ++loadSeq;
  lastPackage = pkg;
  if (start) starting = true;
  const loading = document.createElement('div');
  loading.className = 'amble-loading';
  loading.textContent = 'Loading…';
  if (!game) viewport.append(loading);
  try {
    game?.dispose();
    game = null;
    clearGameTimers();
    resetReports();
    const next = await Game.create(host, pkg);
    if (seq !== loadSeq) {
      next.dispose();
      return;
    }
    game = next;
    (window as unknown as { __ambleGame?: Game }).__ambleGame = next;
    layout();
    post({ type: 'loaded' });
    post({ type: 'status', state: 'idle' });
    if (start) {
      if (document.hasFocus()) canvas.focus();
      game.start();
    }
  } catch (err) {
    reportError(err, { phase: 'load' });
  } finally {
    loading.remove();
    if (seq === loadSeq) starting = false;
  }
}

function stop(): void {
  clearGameTimers();
  game?.stop();
}

function keyNameFrom(key: string, code: string): string {
  if (code?.startsWith('Digit')) return code.slice(5);
  if (code?.startsWith('Key') && code.length === 4) return code.slice(3).toLowerCase();
  return key;
}

// The editor's speaker button (in place before the game makes any sound).
const setSound = soundSwitch(true);

function handle(msg: ToPlayer): void {
  switch (msg.type) {
    case 'sound':
      setSound(msg.on === true);
      break;
    case 'load':
      void load(msg.pkg, msg.start);
      break;
    case 'greenFlag':
      void load(lastPackage, true);
      break;
    case 'stop':
      stop();
      break;
    case 'key':
      if (msg.phase === 'down') game?.input.keyDown(msg.key === ' ' ? 'space' : keyNameFrom(msg.key, msg.code));
      else game?.input.keyUp(msg.key === ' ' ? 'space' : keyNameFrom(msg.key, msg.code));
      break;
    case 'releaseKeys':
      game?.input.releaseAll();
      break;
    case 'pointerUp':
      break;
    case 'snapshot':
      snapshot(msg.id);
      break;
  }
}

/** A small JPEG of the stage: drawn now, and read before the frame is handed to the screen. */
function snapshot(id: number): void {
  try {
    if (!renderer || !game) throw new Error('nothing to draw');
    game._render(1, 0);
    const out = document.createElement('canvas');
    out.width = 480;
    out.height = 360;
    out.getContext('2d')!.drawImage(canvas, 0, 0, 480, 360);
    post({ type: 'snapshot', id, dataUrl: out.toDataURL('image/jpeg', 0.78) });
  } catch {
    post({ type: 'snapshot', id, dataUrl: null });
  }
}

// ---------------------------------------------------------------------------
// The frame loop, with the pixel ratio dropping while frames run slow.
// ---------------------------------------------------------------------------

let last = performance.now();
let slow = 0;
let fast = 0;
const stats = { frameMs: 16.7, ratio, shadows: true };

function frame(now: number): void {
  requestAnimationFrame(frame);
  const delta = Math.min(100, now - last);
  last = now;
  stats.frameMs = stats.frameMs * 0.9 + delta * 0.1;
  if (!game) return;
  try {
    game._frame(delta);
  } catch (err) {
    reportError(err, { phase: 'run' });
  }
  if (!renderer || document.hidden) return;
  if (stats.frameMs > 24) slow++;
  else slow = 0;
  if (stats.frameMs < 17.5) fast++;
  else fast = 0;
  if (slow > 45 && ratio > 0.5) {
    ratio = Math.max(0.5, ratio * 0.85);
    slow = 0;
    layout();
  } else if (slow > 90 && game.world.sun.castShadow) {
    // Still slow with the fewest pixels: the sun stops casting shadows (the blob shadows stay).
    game.world.shadows(false);
    slow = 0;
  } else if (fast > 240 && ratio < Math.min(MAX_RATIO, window.devicePixelRatio || 1)) {
    ratio = Math.min(MAX_RATIO, window.devicePixelRatio || 1, ratio / 0.85);
    fast = 0;
    layout();
  }
  stats.ratio = ratio;
  stats.shadows = game.world.sun.castShadow;
}

/**
 * For measuring (dev and tests): draws `frames` frames back to back, waiting for the GPU each time,
 * and returns the average milliseconds per frame (game code, physics and drawing) and what it drew.
 */
function measure(frames = 120): { frameMs: number; tickMs: number; drawMs: number; calls: number; triangles: number; ratio: number; size: { w: number; h: number } } {
  const g = game;
  if (!g || !renderer) return { frameMs: 0, tickMs: 0, drawMs: 0, calls: 0, triangles: 0, ratio, size };
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  let tick = 0;
  let draw = 0;
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) {
    const a = performance.now();
    if (g.state === 'running') g.tick();
    const b = performance.now();
    g._render(1, 1 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    draw += performance.now() - b;
    tick += b - a;
  }
  const total = performance.now() - t0;
  const s = g.stats();
  return { frameMs: total / frames, tickMs: tick / frames, drawMs: draw / frames, calls: s.calls, triangles: s.triangles, ratio, size };
}

(window as unknown as { __amble3d?: unknown }).__amble3d = { stats, measure, renderer, setRatio: (r: number) => ((ratio = r), layout()) };

window.addEventListener('resize', layout);
layout();
forwardConsole();
requestAnimationFrame(frame);

if (standalone) {
  const pkgEl = document.getElementById('amble-package');
  if (pkgEl) {
    const pkg = JSON.parse(pkgEl.textContent ?? '{}') as RunPackage;
    document.title = pkg.title || 'Amble game';
    void load(pkg, false).then(() => {
      const overlay = document.createElement('div');
      overlay.className = 'amble-start';
      const button = document.createElement('button');
      button.textContent = '▶ Play';
      overlay.append(button);
      viewport.append(overlay);
      overlay.addEventListener('click', () => {
        overlay.remove();
        canvas.focus();
        game?.start();
      });
    });
  }
} else {
  onEditorMessage(handle);
  post({ type: 'hello' });
}

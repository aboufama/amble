import { track } from '../telemetry';
import { CHANNEL, type FromPlayer, type PlayerError, type RunPackage, type ToPlayer, type WorldMode } from './protocol';
import { modelPictures, PAGE_LINE_OFFSET, pageDocument } from './pageFrame';
import { hashString } from '../project/ids';
import { keepSoundSetting, soundSetting } from './sound';

export interface PlayerHandlers {
  onState?(state: 'idle' | 'running' | 'paused' | 'stopped'): void;
  onLoaded?(): void;
  onInput?(pointer: boolean): void;
  onError?(error: PlayerError): void;
  onLog?(level: 'log' | 'warn' | 'error', message: string): void;
  onSpriteMoved?(name: string, x: number, y: number): void;
  /** The pictures of the game's own 3D models, by character name in lower case ({}: it has none, or isn't a page game). */
  onModels?(pictures: Record<string, string>, page: string | null): void;
  /** Escape was pressed while the keys were in the game. */
  onEscape?(): void;
}

/** Every stage there is: the speaker button speaks to all of them. */
const hosts = new Set<PlayerHost>();
let soundOn = soundSetting();
const soundListeners = new Set<(on: boolean) => void>();

/** Is the games' sound on? */
export const gameSound = (): boolean => soundOn;

/** Turns the games' sound on or off, on every stage, now and for games opened later (kept for the next visit). */
export function setGameSound(on: boolean): void {
  soundOn = on;
  keepSoundSetting(on);
  for (const host of hosts) host.tellSound();
  for (const listener of soundListeners) listener(on);
}

export function onGameSound(listener: (on: boolean) => void): () => void {
  soundListeners.add(listener);
  return () => soundListeners.delete(listener);
}

/** Each page's models as pictures, once a frame has drawn them (by the page's hash), so they are drawn once and not on every Play. */
const modelsOf = new Map<string, Record<string, string>>();
const MODELS_KEPT = 24;


const base = (): string => new URL(import.meta.env?.BASE_URL ?? '/', window.location.href).href;

type Runtime = WorldMode | 'canvas';
export function playerScriptUrl(mode: Runtime = '2d'): string {
  return new URL(mode === 'canvas' ? 'amble-canvas.js' : mode === '3d' ? 'amble-player-3d.js' : 'amble-player.js', base()).href;
}

/**
 * The iframe document. It has an opaque origin (sandbox without allow-same-origin) and a
 * Content-Security-Policy that blocks all network access, so compiled game code can't read
 * editor data (like your API key) or send anything anywhere.
 */
export function playerSrcdoc(mode: Runtime = '2d'): string {
  const origin = window.location.origin;
  const csp = [
    "default-src 'none'",
    `script-src ${origin} 'unsafe-eval' 'wasm-unsafe-eval'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'media-src data: blob:',
    'connect-src data: blob:',
    'font-src data:',
    'worker-src blob:',
  ].join('; ');
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>Amble player</title></head><body><script src="${playerScriptUrl(mode)}"></script></body></html>`;
}

/**
 * A page game that hangs while it loads can hang the editor with it, and the editor shows the game
 * as soon as it opens: it would hang at every start. So the page being loaded is noted in storage
 * (a short hash of it) until its frame says it has loaded, and a note still there at the next visit
 * means the page never got that far: it stays off the stage until Play is pressed.
 */
const LOADING_KEY = 'amble:loading';
/** The pages this visit began to load itself: a note of one of them is its own, not one an earlier visit left. */
const begun = new Set<string>();
/** The pages an earlier visit never finished loading: they wait for Play. */
const waiting = new Set<string>();

function noted(): string | null {
  try {
    return localStorage.getItem(LOADING_KEY);
  } catch {
    return null;
  }
}

function note(hash: string | null): void {
  try {
    if (hash === null) localStorage.removeItem(LOADING_KEY);
    else localStorage.setItem(LOADING_KEY, hash);
  } catch {
    /* no storage: nothing is remembered */
  }
}

/** Owns one player iframe and speaks its message protocol. A 3D package swaps in the 3D player (and back). */
export class PlayerHost {
  iframe: HTMLIFrameElement;
  /** Which player the iframe runs. */
  mode: Runtime = '2d';
  /** A page game plays this many times faster than life (a trial run: src/compiler/trial.ts). */
  fast = 1;
  silent = false;
  /** A page game is its own player: the page the frame holds now (null: one of Amble's players). */
  private page: string | null = null;
  /** That page's hash (null with it). */
  private pageHash: string | null = null;
  /** The page the frame is still loading, as noted in storage (null: none, or it has loaded). */
  private loading: string | null = null;
  private ready = false;
  private loaded = false;
  private queue: ToPlayer[] = [];
  private readonly onPointerUp = () => {
    if (this.ready) this.post({ type: 'pointerUp' });
  };
  private readonly onMessage = (event: MessageEvent) => {
    if (event.source !== this.iframe.contentWindow) return;
    const msg = event.data as (FromPlayer & { channel?: string }) | null;
    if (!msg || msg.channel !== CHANNEL) return;
    this.handle(msg);
  };
  /** The page loaded, or its frame is going before it could (a hung editor never gets here): its note goes. */
  private readonly settle = () => {
    if (this.loading !== null && noted() === this.loading) note(null);
    this.loading = null;
  };

  constructor(
    private readonly container: HTMLElement,
    private readonly handlers: PlayerHandlers,
  ) {
    // The first package chooses the runtime. Don't boot Phaser while waiting for a 3D page.
    this.iframe = this.makeFrame('');
    window.addEventListener('message', this.onMessage);
    window.addEventListener('pointerup', this.onPointerUp, true);
    window.addEventListener('pagehide', this.settle);
    container.append(this.iframe);
    hosts.add(this);
  }

  /** Tells the frame whether its sound is on (once it is listening). */
  tellSound(): void {
    if (this.ready) this.post({ type: 'sound', on: !this.silent && this.fast === 1 && soundOn });
  }

  private makeFrame(doc: string = playerSrcdoc(this.mode)): HTMLIFrameElement {
    const iframe = document.createElement('iframe');
    iframe.className = 'player-frame';
    iframe.title = 'Game stage';
    iframe.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
    iframe.setAttribute('allow', 'autoplay; fullscreen');
    iframe.srcdoc = doc;
    return iframe;
  }

  /** Puts another document in the stage's frame; messages wait for its hello. */
  private swap(doc?: string): void {
    this.ready = false;
    this.queue = this.queue.filter((m) => m.type !== 'load');
    const next = this.makeFrame(doc);
    this.iframe.replaceWith(next);
    if (!next.isConnected) this.container.append(next);
    this.iframe = next;
  }

  /** A page game: the frame holds the page itself, from its start (`run`: playing, else showing its first frames). */
  private loadPage(page: string, run: boolean): void {
    this.page = page;
    this.mode = '3d';
    const hash = `${page.length.toString(36)}-${hashString(page)}`;
    this.pageHash = hash;
    // Its models, if a frame drew them before (the same game's last ones stay on the map until this page's come).
    const models = modelsOf.get(hash);
    if (models) this.handlers.onModels?.(models, page);
    if (noted() === hash && !begun.has(hash)) {
      // An earlier visit began to load this page and never saw it loaded. Not again by itself: Play tries once more.
      waiting.add(hash);
      note(null);
      this.handlers.onError?.({ message: 'This game stopped responding last time. Ask for a fix, or go back to an earlier version.', phase: 'load' });
      this.handlers.onState?.('stopped');
      return;
    }
    // (Still waiting for Play: the stage doesn't show it on its own, whichever stage asks.)
    if (waiting.has(hash) && !run) {
      this.handlers.onState?.('stopped');
      return;
    }
    waiting.delete(hash);
    this.settle();
    begun.add(hash);
    note(hash);
    this.loading = hash;
    this.handlers.onState?.('idle');
    this.swap(pageDocument(page, { origin: window.location.origin, base: base(), run, models: !models, fast: this.fast, sound: this.fast === 1 && soundOn }));
  }

  /** Rebuilds the iframe with the other player (2D or 3D); messages wait for its hello. */
  private switchMode(mode: Runtime): void {
    if (this.iframe.srcdoc && mode === this.mode && this.page === null) return;
    this.mode = mode;
    this.page = null;
    this.pageHash = null;
    this.settle();
    this.swap();
  }

  private handle(msg: FromPlayer): void {
    switch (msg.type) {
      case 'hello': {
        this.ready = true;
        // Before anything else: a game that starts at once starts quiet, if the sound is off.
        this.tellSound();
        const queued = this.queue;
        this.queue = [];
        queued.forEach((m) => this.post(m));
        break;
      }
      case 'input':
        this.handlers.onInput?.(msg.pointer === true);
        break;
      case 'mouseLock':
        track(msg.denied ? 'mouse-denied' : msg.locked ? 'mouse-locked' : 'mouse-released');
        break;
      case 'escape':
        this.handlers.onEscape?.();
        break;
      case 'loaded':
        this.loaded = true;
        this.settle();
        this.handlers.onLoaded?.();
        break;
      case 'status':
        this.handlers.onState?.(msg.state);
        break;
      case 'error': {
        const { type: _type, ...error } = msg;
        void _type;
        // (A page game's lines are counted from its own first line, not from what the frame adds above it.)
        if (this.page !== null && error.line) error.line = Math.max(1, error.line - PAGE_LINE_OFFSET);
        this.handlers.onError?.(error);
        break;
      }
      case 'log':
        this.handlers.onLog?.(msg.level, msg.message);
        break;
      case 'spriteMoved':
        this.handlers.onSpriteMoved?.(msg.name, msg.x, msg.y);
        break;
      case 'snapshot': {
        // A picture and nothing else: what a page game's frame sends here is whatever its page likes.
        const url: unknown = msg.dataUrl;
        this.snapshots.get(msg.id)?.(typeof url === 'string' && (url.startsWith('data:image/jpeg;base64,') || url.startsWith('data:image/png;base64,')) ? url : null);
        this.snapshots.delete(msg.id);
        break;
      }
      case 'models': {
        if (this.pageHash === null) break;
        const pictures = modelPictures(msg.pictures);
        // A failed render in the short trial must not suppress the stage's own attempt.
        if (!Object.keys(pictures).length && this.fast !== 1) break;
        modelsOf.delete(this.pageHash);
        modelsOf.set(this.pageHash, pictures);
        for (const old of modelsOf.keys()) {
          if (modelsOf.size <= MODELS_KEPT) break;
          modelsOf.delete(old);
        }
        this.handlers.onModels?.(pictures, this.page);
        break;
      }
    }
  }

  private snapshots = new Map<number, (dataUrl: string | null) => void>();
  private nextSnapshot = 1;

  /** Share may have just rebuilt the game. Wait for its first frame, with a bounded
   * fallback for games that cannot be pictured. */
  async cover(): Promise<string | null> {
    for (let i = 0; !this.loaded && i < 40 && this.iframe.isConnected; i++) {
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    if (!this.loaded || !this.iframe.isConnected) return null;
    const url = await this.snapshot();
    return url?.startsWith('data:image/jpeg;base64,') ? url : null;
  }

  /** A JPEG of the stage as it is now (null if the player can't draw one within a few seconds). */
  snapshot(): Promise<string | null> {
    if (!this.ready) return Promise.resolve(null);
    const id = this.nextSnapshot++;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.snapshots.delete(id);
        resolve(null);
      }, 4000);
      this.snapshots.set(id, (url) => {
        window.clearTimeout(timer);
        resolve(url);
      });
      this.post({ type: 'snapshot', id });
    });
  }

  private post(msg: ToPlayer): void {
    this.iframe.contentWindow?.postMessage({ channel: CHANNEL, ...msg }, '*');
  }

  private send(msg: ToPlayer): void {
    if (!this.ready) {
      if (msg.type === 'load') {
        // Only the newest package matters, but a queued "start" must not be lost.
        const queued = this.queue.find((m): m is Extract<ToPlayer, { type: 'load' }> => m.type === 'load');
        if (queued) {
          this.queue = this.queue.filter((m) => m !== queued);
          msg = { ...msg, start: msg.start || queued.start };
        }
      }
      this.queue.push(msg);
      return;
    }
    this.post(msg);
  }

  load(pkg: RunPackage, start = false, trialSeconds?: number): void {
    this.loaded = false;
    if (pkg.page) {
      this.loadPage(pkg.page, start);
      if (start && this.fast === 1) this.focus();
      return;
    }
    this.switchMode(pkg.mode === '3d' ? '3d' : pkg.runtime === 'canvas' ? 'canvas' : '2d');
    this.handlers.onModels?.({}, null);
    this.send({ type: 'load', pkg, start, ...(trialSeconds ? { trialSeconds } : {}) });
  }

  greenFlag(): void {
    // A page game starts over from its first frame.
    if (this.page !== null) this.loadPage(this.page, true);
    else this.send({ type: 'greenFlag' });
    this.focus();
  }

  stop(): void {
    this.send({ type: 'stop' });
  }

  key(phase: 'down' | 'up', key: string, code: string): void {
    if (this.ready) this.post({ type: 'key', phase, key, code });
  }

  releaseKeys(): void {
    if (this.ready) this.post({ type: 'releaseKeys' });
  }

  focus(): void {
    this.iframe.focus();
  }

  destroy(): void {
    window.removeEventListener('message', this.onMessage);
    window.removeEventListener('pointerup', this.onPointerUp, true);
    window.removeEventListener('pagehide', this.settle);
    hosts.delete(this);
    this.settle();
    this.iframe.remove();
  }
}

/**
 * A trial run (the harness's `trialRun`): the freshly built game plays for a few seconds in a
 * hidden player, with a few keys pressed the way a player would, and every error or warning it
 * reports is returned, so the code can be fixed before anyone presses the green flag.
 */
import { gameCheck, runGameCheck } from './gameCheck';
import { checkTitleMenu } from './menuTrial';
import { track } from '../telemetry';
import { PlayerHost } from '../player/host';
import { buildRunPackage } from '../player/package';
import type { Project } from '../project/types';

const KEYS: Array<[string, string]> = [
  ['Enter', 'Enter'],
  [' ', 'Space'],
  ['ArrowRight', 'ArrowRight'],
  ['d', 'KeyD'],
  ['ArrowLeft', 'ArrowLeft'],
  ['ArrowUp', 'ArrowUp'],
  ['ArrowDown', 'ArrowDown'],
  ['w', 'KeyW'],
];

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A page game's trial plays this many times faster than life. */
const TRIAL_SPEED = 8;

export const TRIAL_TIMEOUT = 'The 2D preview timed out before loading. Press Play to check this version.';

/** Plays `project` (with its compiled game) for `seconds`, and returns what went wrong, as "Target (script): message". */
export async function trialRun(project: Project, seconds: number, signal?: AbortSignal): Promise<string[]> {
  // (Not where there is no real browser to run the player in, like the unit tests' jsdom.)
  if (typeof document === 'undefined' || /jsdom/i.test(navigator.userAgent)) return [];
  const started = performance.now();
  const box = document.createElement('div');
  // Offscreen cross-origin frames can be throttled before their first animation tick.
  box.inert = true;
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:0;top:0;opacity:0.001;z-index:1;width:480px;height:360px;overflow:hidden;pointer-events:none;';
  document.body.append(box);
  const problems = new Set<string>();
  let loaded = false;
  const host = new PlayerHost(box, {
    onLoaded: () => (loaded = true),
    onError: (e) => problems.add(`${e.target ?? 'Game'}${e.script ? ` (${e.script})` : ''}: ${e.message}`),
    onLog: (level, message) => {
      if (level !== 'log' && problems.size < 20) problems.add(message);
    },
  });
  try {
    host.silent = true;
    const pkg = buildRunPackage(project);
    const simulated = pkg.runtime === 'canvas';
    host.load(pkg, true, simulated ? seconds : undefined);
    // Wait for the engine to load the game (at most a few seconds), then play.
    const deadline = performance.now() + 8000;
    while (!loaded && !problems.size && performance.now() < deadline && !signal?.aborted) await pause(100);
    if (!loaded && !signal?.aborted && !problems.size) {
      track('trial-timeout', Math.round(performance.now() - started));
      problems.add(TRIAL_TIMEOUT);
    }
    const end = performance.now() + seconds * 1000;
    for (let i = 0; !simulated && loaded && performance.now() < end && !signal?.aborted; i++) {
      const [key, code] = KEYS[i % KEYS.length];
      host.key('down', key, code);
      await pause(220);
      host.key('up', key, code);
      await pause(110);
    }
  } finally {
    host.destroy();
    box.remove();
  }
  track('trial-2d', Math.round(performance.now() - started));
  track('trial-errors', problems.size);
  return [...problems].slice(0, 20);
}

/**
 * A page game's trial (a 3D game: page.ts): the page plays hidden for a few seconds, several times
 * faster than life (about twenty seconds of the game), with the keys that start it, steer it and
 * fire held, and what it reports as wrong is returned, each with its line ("[line 12]") when it has
 * one. Errors only: a warning is not a reason to hold a game back.
 */
export async function pageTrial(page: string, signal?: AbortSignal, ms = 2600, warnings?: Set<string>, newMenu = false): Promise<string[]> {
  if (typeof document === 'undefined' || /jsdom/i.test(navigator.userAgent)) return [];
  const started = performance.now();
  const box = document.createElement('div');
  // Offscreen cross-origin frames can be throttled before their first animation tick.
  box.inert = true;
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:0;top:0;opacity:0;z-index:-1;width:480px;height:360px;overflow:hidden;pointer-events:none;';
  document.body.append(box);
  const problems: string[] = [];
  let loaded = false;
  const host = new PlayerHost(box, {
    onLoaded: () => (loaded = true),
    onError: (e) => problems.push(`${e.message}${e.line ? ` [line ${e.line}]` : ''}`),
    onLog: (level, message) => {
      if (level === 'error') problems.push(message);
      if (level === 'warn' && message.includes('PCFSoftShadowMap')) track('shadow-fallback');
      if (level === 'warn' && warnings && warnings.size < 10) warnings.add(message);
    },
  });
  host.fast = TRIAL_SPEED;
  try {
    if (newMenu || /<[a-z][^>]*\sdata-amble-menu(?=[\s=>])/i.test(page)) {
      page += `<script>window.addEventListener("load", (${checkTitleMenu.toString()}));</script>`;
    }
    if (gameCheck(page)) {
      page += `<script>window.addEventListener("load", (${runGameCheck.toString()}), {once:true});</script>`;
    }
    host.load({ mode: '3d', title: '', targets: [], page }, true);
    for (let waited = 0; !loaded && !problems.length && waited < 8000 && !signal?.aborted; waited += 100) await pause(100);
    if (!loaded && !problems.length && !signal?.aborted) problems.push('The page never finished loading.');
    // Enter and Space start a game from its title card; then Space is held (whatever fires, fires) while the arrows steer.
    const keys: Array<[string, string]> = [['Enter', 'Enter'], ['ArrowUp', 'ArrowUp'], ['ArrowRight', 'ArrowRight'], ['ArrowLeft', 'ArrowLeft'], ['ArrowDown', 'ArrowDown'], ['ArrowLeft', 'ArrowLeft'], ['ArrowRight', 'ArrowRight']];
    const end = performance.now() + ms;
    for (let i = 0; loaded && !problems.length && performance.now() < end && !signal?.aborted; i++) {
      const [key, code] = keys[i % keys.length];
      host.key('down', ' ', 'Space');
      host.key('down', key, code);
      await pause(170);
      host.key('up', key, code);
      host.key('up', ' ', 'Space');
      await pause(60);
    }
    // A load event alone also fires on a page whose renderer was never put on screen.
    if (loaded && !problems.length && !signal?.aborted && !(await host.snapshot()) && !signal?.aborted) {
      problems.push('No visible game canvas could be captured. Initialize the renderer, attach its canvas and give it a visible size.');
    }
  } finally {
    track('trial-3d', Math.round(performance.now() - started));
    track('trial-errors', problems.length);
    track('trial-warnings', warnings?.size ?? 0);
    host.destroy();
    box.remove();
  }
  return [...new Set(problems)].slice(0, 8);
}

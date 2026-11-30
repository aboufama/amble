/**
 * A trial run (the harness's `trialRun`): the freshly built game plays for a few seconds in a
 * hidden player, with a few keys pressed the way a player would, and every error or warning it
 * reports is returned, so the code can be fixed before anyone presses the green flag.
 */
import { PlayerHost } from '../player/host';
import { buildRunPackage } from '../player/package';
import type { Project } from '../project/types';

const KEYS: Array<[string, string]> = [
  ['ArrowRight', 'ArrowRight'],
  [' ', 'Space'],
  ['ArrowLeft', 'ArrowLeft'],
  ['ArrowUp', 'ArrowUp'],
  ['ArrowDown', 'ArrowDown'],
  ['Enter', 'Enter'],
];

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Plays `project` (with its compiled game) for `seconds`, and returns what went wrong, as "Target (script): message". */
export async function trialRun(project: Project, seconds: number, signal?: AbortSignal): Promise<string[]> {
  // (Not where there is no real browser to run the player in, like the unit tests' jsdom.)
  if (typeof document === 'undefined' || /jsdom/i.test(navigator.userAgent)) return [];
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:-10000px;top:0;width:480px;height:360px;overflow:hidden;pointer-events:none;';
  document.body.append(box);
  const problems: string[] = [];
  let loaded = false;
  const host = new PlayerHost(box, {
    onLoaded: () => (loaded = true),
    onError: (e) => problems.push(`${e.target ?? 'Game'}${e.script ? ` (${e.script})` : ''}: ${e.message}`),
    onLog: (level, message) => {
      if (level !== 'log') problems.push(message);
    },
  });
  try {
    host.load(buildRunPackage(project), true);
    // Wait for the engine to load the game (at most a few seconds), then play.
    for (let waited = 0; !loaded && waited < 8000 && !signal?.aborted; waited += 100) await pause(100);
    const end = performance.now() + seconds * 1000;
    for (let i = 0; performance.now() < end && !signal?.aborted; i++) {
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
  return [...new Set(problems)];
}

/**
 * A page game's trial (a 3D game: page.ts): the page plays hidden for a moment, with the keys that
 * start and steer a game pressed, and what it reports as wrong is returned, each with its line
 * ("[line 12]") when it has one. Errors only: a warning is not a reason to hold a game back.
 */
export async function pageTrial(page: string, signal?: AbortSignal, ms = 1600): Promise<string[]> {
  if (typeof document === 'undefined' || /jsdom/i.test(navigator.userAgent)) return [];
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:-10000px;top:0;width:480px;height:360px;overflow:hidden;pointer-events:none;';
  document.body.append(box);
  const problems: string[] = [];
  let loaded = false;
  const host = new PlayerHost(box, {
    onLoaded: () => (loaded = true),
    onError: (e) => problems.push(`${e.message}${e.line ? ` [line ${e.line}]` : ''}`),
    onLog: (level, message) => {
      if (level === 'error') problems.push(message);
    },
  });
  try {
    host.load({ mode: '3d', title: '', targets: [], page }, true);
    for (let waited = 0; !loaded && !problems.length && waited < 8000 && !signal?.aborted; waited += 100) await pause(100);
    if (!loaded && !problems.length && !signal?.aborted) problems.push('The page never finished loading.');
    // Enter and Space start a game from its title card; the arrows steer it.
    const keys: Array<[string, string]> = [['Enter', 'Enter'], [' ', 'Space'], ['ArrowUp', 'ArrowUp'], ['ArrowRight', 'ArrowRight'], ['ArrowLeft', 'ArrowLeft'], [' ', 'Space']];
    const end = performance.now() + ms;
    for (let i = 0; loaded && performance.now() < end && !signal?.aborted; i++) {
      const [key, code] = keys[i % keys.length];
      host.key('down', key, code);
      await pause(160);
      host.key('up', key, code);
      await pause(90);
    }
  } finally {
    host.destroy();
    box.remove();
  }
  return [...new Set(problems)].slice(0, 8);
}

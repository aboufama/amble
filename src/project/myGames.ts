/**
 * My games: every game made in this browser, each saved on its own as it changes, like files in a
 * cloud app. Opening a game, a demo or a shared game never replaces another: the one in the editor
 * is already saved, and the list keeps them all.
 *
 * In IndexedDB (big data URLs fit there): the list ("amble:games"), each game ("amble:game:<id>"),
 * and each game's picture ("amble:thumb:<id>"). The open game's id is in localStorage.
 */
import { createStore, del, get, getMany, set, type UseStore } from 'idb-keyval';
import { uid } from './ids';
import { isProject } from './persistence';
import { migrateProject } from './migrate';
import { hasBuild } from './world';
import type { Project } from './types';

/** What the list knows about a game, without loading it. */
export interface GameInfo {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Older library entries are checked when the user opens them. */
  playable?: boolean;
  revision?: string;
}

const LIST = 'amble:games';
const gameKey = (id: string) => `amble:game:${id}`;
const thumbKey = (id: string) => `amble:thumb:${id}`;
/** Where Amble used to keep its one game, before there was a list. */
const OLD_SAVE = 'amble:project';
const OPEN = 'amble:open';

let store: UseStore | undefined;
/** Tests use their own store; the page uses idb-keyval's own (where the old save is). */
export function useGameStore(s: UseStore | undefined): void {
  store = s;
  revisions.clear();
}
/** The store games are kept in (versions.ts keeps each game's versions beside them). */
export function gameStore(): UseStore | undefined {
  return store;
}
export { createStore };

// The revision is local storage metadata. Never take it from a file or public game.
// A list refresh must not advance the revision of an open editor in this tab.
const revisions = new Map<string, string>();
const revisionOf = (info?: GameInfo) => info && (info.revision ?? 'legacy-' + info.updatedAt);
export class GameConflict extends Error {
  constructor() { super('Another tab changed or deleted this project. Save a separate copy to keep your edits.'); }
}

export async function listGames(): Promise<GameInfo[]> {
  const all = (await get<GameInfo[]>(LIST, store)) ?? [];
  return [...all].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function hasGame(id: string): Promise<boolean> {
  return (await listGames()).some((g) => g.id === id);
}

export async function loadGame(id: string): Promise<Project | null> {
  try {
    const [p, all] = await getMany([gameKey(id), LIST], store) as [Project | undefined, GameInfo[] | undefined];
    if (!p || !isProject(p)) return null;
    const rev = revisionOf(all?.find(info => info.id === id));
    if (rev) revisions.set(id, rev);
    return migrateProject(p);
  } catch {
    return null;
  }
}

// Use the same store as idb-keyval. Check and commit the index and payload together.
let defaultStore: UseStore | undefined;
function mutate(id: string, expected: string | undefined, project?: Project, now = Date.now()) {
  const use = store ?? (defaultStore ??= createStore('keyval-store', 'keyval'));
  const revision = uid('r');
  return use('readwrite', db => new Promise<void>((resolve, reject) => {
    const tx = db.transaction;
    tx.oncomplete = () => {
      if (project) revisions.set(id, revision);
      else revisions.delete(id);
      resolve();
    };
    tx.onabort = () => reject(tx.error ?? new Error('Storage write aborted.'));
    const getList = db.get(LIST);
    getList.onsuccess = () => {
      try {
        const list: GameInfo[] = getList.result ?? [];
        const at = list.findIndex(g => g.id === id);
        if (revisionOf(list[at]) !== expected) throw new GameConflict();
        if (project) {
          const info: GameInfo = { id, title: project.title.trim() || 'Untitled game', playable: hasBuild(project),
            createdAt: list[at]?.createdAt ?? now, updatedAt: now, revision };
          db.put(project, gameKey(id));
          list[at < 0 ? list.length : at] = info;
        } else {
          if (at >= 0) list.splice(at, 1);
          db.delete(gameKey(id));
          db.delete(thumbKey(id));
        }
        db.put(list, LIST);
      } catch (error) { tx.abort(); reject(error); }
    };
  }));
}

export function saveGame(project: Project, now = Date.now()): Promise<void> {
  return mutate(project.id, revisions.get(project.id), project, now);
}

export function deleteGame(id: string, card?: GameInfo): Promise<void> {
  return mutate(id, card ? revisionOf(card) : revisions.get(id));
}

export async function saveThumb(id: string, dataUrl: string): Promise<void> {
  try {
    await set(thumbKey(id), dataUrl, store);
  } catch {
    /* the card shows its name instead */
  }
}

/** The pictures of these games (null where there is none yet). */
export async function thumbsOf(ids: string[]): Promise<Record<string, string | null>> {
  try {
    const got = await getMany<string | undefined>(ids.map(thumbKey), store);
    return Object.fromEntries(ids.map((id, i) => [id, got[i] ?? null]));
  } catch {
    return {};
  }
}

export function openGameId(): string | null {
  try {
    return localStorage.getItem(OPEN);
  } catch {
    return null;
  }
}

export function setOpenGameId(id: string): void {
  try {
    localStorage.setItem(OPEN, id);
  } catch {
    /* ignore */
  }
}

/**
 * The game to open when the page loads: the one open last time, else the newest. The one game
 * saved by earlier versions of Amble becomes the first game in the list.
 */
export async function loadStartingGame(): Promise<Project | null> {
  try {
    const old = await get<Project>(OLD_SAVE, store);
    if (old && isProject(old)) {
      const game = migrateProject(old);
      if (!(await hasGame(game.id))) await saveGame(game, Date.now());
      setOpenGameId(game.id);
      await del(OLD_SAVE, store);
    }
  } catch {
    /* nothing to move */
  }
  const open = openGameId();
  const game = open ? await loadGame(open) : null;
  if (game) return game;
  for (const g of await listGames().catch(() => [])) {
    const newest = await loadGame(g.id);
    if (newest) {
      setOpenGameId(newest.id);
      return newest;
    }
  }
  return null;
}

/**
 * The game, leaving out how the editor writes blocks back: the places of scripts on the canvas, and
 * numbers in fields as numbers or words. A demo's scripts get places (and its "0" becomes 0) the
 * first time the editor writes them, which isn't a change anyone made.
 */
export function gameLike(project: Project): string {
  return JSON.stringify(project, function (this: Record<string, unknown>, key: string, value: unknown) {
    if ((key === 'x' || key === 'y') && typeof this?.type === 'string' && typeof this?.id === 'string') return undefined;
    if (typeof value === 'number' && /^[A-Z][A-Z0-9_]*$/.test(key)) return String(value);
    return value;
  });
}

/** "just now", "5 minutes ago", "yesterday", "Mar 3". */
export function whenChanged(at: number, now = Date.now()): string {
  const minutes = Math.round((now - at) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' });
}

/** Asks the browser to keep the games even when the disk is getting full. */
export function keepGamesSafe(): void {
  void navigator.storage?.persist?.().catch(() => undefined);
}

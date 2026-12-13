import type { Project } from './types';
import { accept, cloud, index, pictures, readGame, revisionOf } from './cloud';
export { GameConflict } from './cloud';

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

const OPEN = 'amble:open';

export async function listGames(): Promise<GameInfo[]> {
  return index();
}

export async function hasGame(id: string) {
  return !!revisionOf(id) || (await listGames()).some(g => g.id === id);
}

export const loadGame = (id: string) => readGame(id);

// Reuse the operation id across retries, including a lost HTTP acknowledgement.
const writes = new WeakMap<Project, string>();
export async function saveGame(project: Project) {
  const token = writes.get(project) ?? crypto.randomUUID();
  writes.set(project, token);
  const res = await cloud('save', project.id, { game: project }, '', revisionOf(project.id), token);
  const card = await res.json();
  if (card.revision !== token || card.id !== project.id) throw new Error('Unconfirmed save.');
  writes.delete(project);
  accept(project.id, token);
}

export async function deleteGame(id: string, card?: GameInfo) {
  await cloud('delete', id, undefined, '', card?.revision ?? revisionOf(id));
  accept(id);
  pictures.delete(id);
}

export async function saveThumb(id: string, thumb: string) {
  if (!revisionOf(id)) return;
  await cloud('picture', id, { thumb });
  pictures.set(id, thumb);
}

export async function thumbsOf(ids: string[]): Promise<Record<string, string | null>> {
  return Object.fromEntries(ids.map(id => [id, pictures.get(id) ?? null]));
}

export function openGameId(): string | null {
  try {
    return sessionStorage.getItem(OPEN);
  } catch {
    return null;
  }
}

export function setOpenGameId(id: string): void {
  try {
    sessionStorage.setItem(OPEN, id);
  } catch {
    /* ignore */
  }
}

export async function loadStartingGame(): Promise<Project | null> {
  const games = await listGames().catch(() => []);
  const item = games.find(g => g.id === openGameId()) ?? games[0];
  if (!item) return null;
  const game = await loadGame(item.id).catch(() => null);
  if (game) setOpenGameId(item.id);
  return game;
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

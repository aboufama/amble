import { track, record } from '../telemetry';
/**
 * Versions: every change that builds becomes a version of the game, with a picture of its stage and
 * the words that made it. Going back to one never loses the others: the list keeps them all, and
 * the next change is a new version on top.
 *
 * A game is a couple of megabytes, nearly all of it drawings and sounds as data URLs, and most of
 * them don't change from one version to the next. So a version keeps the game with each big data
 * URL swapped for a reference, and each data URL is kept once, by its content ("amble:blob:<hash>").
 *
 * In IndexedDB, beside My games: each game's list ("amble:versions:<game id>") and each version's
 * game ("amble:version:<version id>").
 */
import { delMany, get, getMany, keys, set, setMany, update } from 'idb-keyval';
import { gameStore } from './myGames';
import { migrateProject } from './migrate';
import { uid } from './ids';
import type { Project } from './types';

export interface VersionInfo {
  id: string;
  at: number;
  /** What made it, in the author's words ("Make the fox faster"), or what it was made from. */
  words: string;
  /** The character the change was aimed at, if any. */
  aim?: string;
  /** A small JPEG of its stage. */
  thumb?: string;
  /** The trace of the build that made it (src/project/traces.ts). */
  trace?: string;
  /** The data URLs it refers to (so the ones no version uses can go). */
  blobs: string[];
}

/** At most this many versions per game: the oldest go first. */
export const MAX_VERSIONS = 40;
/** Data URLs shorter than this stay in the version itself. */
const BIG = 2000;
const REF = 'amble-blob:';

const listKey = (gameId: string) => `amble:versions:${gameId}`;
const versionKey = (id: string) => `amble:version:${id}`;
const blobKey = (hash: string) => `amble:blob:${hash}`;
const atKey = (gameId: string) => `amble:version-at:${gameId}`;

/** A quick content hash (FNV-1a, two seeds, plus the length): a couple of milliseconds for a big drawing. */
export function hashText(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${text.length.toString(36)}`;
}

/** The game with each big data URL swapped for a reference, and those data URLs by their hash. */
export function stripBlobs(project: Project): { lean: Project; blobs: Map<string, string> } {
  const blobs = new Map<string, string>();
  const json = JSON.stringify(project, (key, value) => {
    if (key === 'dataUrl' && typeof value === 'string' && value.length >= BIG) {
      const hash = hashText(value);
      blobs.set(hash, value);
      return `${REF}${hash}`;
    }
    return value;
  });
  return { lean: JSON.parse(json) as Project, blobs };
}

/** The references in a stripped game. */
export function blobRefs(lean: Project): string[] {
  const refs = new Set<string>();
  JSON.stringify(lean, (key, value) => {
    if (key === 'dataUrl' && typeof value === 'string' && value.startsWith(REF)) refs.add(value.slice(REF.length));
    return value;
  });
  return [...refs];
}

/** The stripped game with its data URLs back (a missing one leaves the asset empty, never broken JSON). */
export function fillBlobs(lean: Project, blobs: ReadonlyMap<string, string>): Project {
  return JSON.parse(
    JSON.stringify(lean, (key, value) => {
      if (key === 'dataUrl' && typeof value === 'string' && value.startsWith(REF)) return blobs.get(value.slice(REF.length)) ?? '';
      return value;
    }),
  ) as Project;
}

/** The game's versions, newest first. */
export async function listVersions(gameId: string): Promise<VersionInfo[]> {
  try {
    const all = (await get<VersionInfo[]>(listKey(gameId), gameStore())) ?? [];
    return [...all].sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

/**
 * Keeps the game as a new version. Nothing is kept when it is the same game as the newest version
 * (that version is returned). The oldest versions past MAX_VERSIONS go.
 */
export async function addVersion(project: Project, words: string, opts: { aim?: string; thumb?: string; now?: number; trace?: string } = {}): Promise<VersionInfo> {
  const store = gameStore();
  const { lean, blobs } = stripBlobs(project);
  const leanJson = JSON.stringify(lean);
  const before = await listVersions(project.id);
  if (before[0]) {
    const newest = await get<Project>(versionKey(before[0].id), store);
    if (newest && JSON.stringify(newest) === leanJson) return before[0];
  }
  const hashes = [...blobs.keys()];
  const have = hashes.length ? await getMany<string | undefined>(hashes.map(blobKey), store) : [];
  const missing = hashes.filter((_, i) => have[i] === undefined);
  if (missing.length) await setMany(missing.map((h) => [blobKey(h), blobs.get(h)!] as [string, string]), store);
  const info: VersionInfo = { id: uid('v'), at: opts.now ?? Date.now(), words: words.trim() || 'A change', blobs: hashes, ...(opts.aim ? { aim: opts.aim } : {}), ...(opts.thumb ? { thumb: opts.thumb } : {}), ...(opts.trace ? { trace: opts.trace } : {}) };
  await set(versionKey(info.id), lean, store);
  let dropped: VersionInfo[] = [];
  await update<VersionInfo[]>(
    listKey(project.id),
    (all = []) => {
      const next = [...all, info].sort((a, b) => b.at - a.at);
      dropped = next.slice(MAX_VERSIONS);
      return next.slice(0, MAX_VERSIONS);
    },
    store,
  );
  if (dropped.length) {
    await delMany(dropped.map((v) => versionKey(v.id)), store);
    void sweepBlobs().catch(() => undefined);
  }
  track('version', leanJson.length, true, info.id, opts.trace);
  record('version', { words, project: lean }, opts.trace, info.id);
  return info;
}

/** Puts a picture of its stage on a version. */
export async function setVersionThumb(gameId: string, versionId: string, thumb: string): Promise<void> {
  await update<VersionInfo[]>(listKey(gameId), (all = []) => all.map((v) => (v.id === versionId ? { ...v, thumb } : v)), gameStore());
}

/** The game as it was in this version (null if it is gone). */
export async function loadVersion(versionId: string): Promise<Project | null> {
  const store = gameStore();
  const lean = await get<Project>(versionKey(versionId), store);
  if (!lean) return null;
  const refs = blobRefs(lean);
  const got = refs.length ? await getMany<string | undefined>(refs.map(blobKey), store) : [];
  const blobs = new Map<string, string>();
  refs.forEach((h, i) => got[i] !== undefined && blobs.set(h, got[i]!));
  return migrateProject(fillBlobs(lean, blobs));
}

/** The version the game is at (gone back to one), if it isn't the newest. */
export async function versionAtOf(gameId: string): Promise<string | null> {
  try {
    return (await get<string>(atKey(gameId), gameStore())) ?? null;
  } catch {
    return null;
  }
}

export async function setVersionAt(gameId: string, versionId: string | null): Promise<void> {
  try {
    if (versionId) await set(atKey(gameId), versionId, gameStore());
    else await delMany([atKey(gameId)], gameStore());
  } catch {
    /* the newest shows as current */
  }
}

/** Forgets a game's versions (the game was deleted). */
export async function deleteVersions(gameId: string): Promise<void> {
  const store = gameStore();
  const all = await listVersions(gameId);
  await delMany([listKey(gameId), atKey(gameId), ...all.map((v) => versionKey(v.id))], store);
  await sweepBlobs();
}

/** Deletes the kept data URLs no version refers to any more. */
export async function sweepBlobs(): Promise<void> {
  const store = gameStore();
  const all = (await keys(store)).map(String);
  const lists = all.filter((k) => k.startsWith('amble:versions:'));
  const used = new Set<string>();
  for (const list of lists.length ? await getMany<VersionInfo[] | undefined>(lists, store) : []) for (const v of list ?? []) for (const h of v.blobs ?? []) used.add(h);
  const unused = all.filter((k) => k.startsWith('amble:blob:') && !used.has(k.slice('amble:blob:'.length)));
  if (unused.length) await delMany(unused, store);
}

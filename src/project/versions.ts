import { track, record } from '../telemetry';
import { cloud, readGame, revisionOf } from './cloud';
import { saveGame } from './myGames';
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

export async function history(gameId: string): Promise<{ versions: VersionInfo[]; at: string | null }> {
  if (!revisionOf(gameId)) return { versions: [], at: null };
  return (await cloud('history', gameId)).json();
}

export async function listVersions(gameId: string): Promise<VersionInfo[]> {
  return (await history(gameId)).versions;
}

export async function addVersion(project: Project, words: string, opts: { aim?: string; thumb?: string; now?: number; trace?: string } = {}): Promise<VersionInfo> {
  if (!revisionOf(project.id)) await saveGame(project);
  const data = { game: project, words: words.trim(), ...opts };
  const info = await (await cloud('version', project.id, data, '', revisionOf(project.id), crypto.randomUUID())).json();
  const { lean } = stripBlobs(project);
  track('version', JSON.stringify(lean).length, true, info.id, opts.trace);
  record('version', { words, project: lean }, opts.trace, info.id);
  return info;
}

export async function setVersionThumb(gameId: string, versionId: string, thumb: string) {
  await cloud('picture', gameId, { thumb }, versionId);
}

export const loadVersion = (gameId: string, versionId: string) => readGame(gameId, versionId);

export async function setVersionAt(gameId: string, versionId: string | null) {
  await cloud('at', gameId, undefined, versionId ?? '');
}

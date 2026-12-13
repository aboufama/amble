import { apiFetch } from '../telemetry';
/**
 * The hub, from the page: the games people shared (api/hub.ts), sharing one, opening one, and the
 * links that open a game straight away (#play/<id>, or #play/demo-<id> for a demo).
 */
import { isProject } from '../project/persistence';
import { compileNeedsRequest, inputHash } from '../compiler/plan';
import { migrateProject } from '../project/migrate';
import type { Project } from '../project/types';

export interface HubEntry {
  id: string;
  title: string;
  author: string;
  about: string;
  createdAt: number;
  updatedAt: number;
}

/** The hub's games, or why there are none to show ("off": this site has no hub). */
export type HubList = { ok: true; projects: HubEntry[]; likes: Record<string, number> } | { ok: false; reason: 'off' | 'offline' };

/** Bust caches held by older deployments after a change. */
let changedAt = 0;

export async function listHub(refresh = false): Promise<HubList> {
  try {
    const fresh = refresh ? `?after=${Date.now()}` : Date.now() - changedAt < 60_000 ? `?after=${changedAt}` : '';
    const res = await apiFetch(`/api/hub${fresh}`, { cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return { ok: false, reason: res.status === 404 || res.headers.get('x-amble-gallery') === 'disabled' ? 'off' : 'offline' };
    const body = (await res.json()) as { projects?: HubEntry[]; likes?: Record<string, number> };
    const gone = new Set(reported());
    const projects = (Array.isArray(body.projects) ? body.projects : []).filter((p) => p && typeof p.id === 'string' && !gone.has(p.id));
    return { ok: true, projects, likes: body.likes && typeof body.likes === 'object' ? body.likes : {} };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}

async function errorOf(res: Response, fallback: string): Promise<Error> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    return new Error(body.error?.message || fallback);
  } catch {
    return new Error(fallback);
  }
}

/** A game from the hub, ready for the editor. */
export async function openHubProject(id: string, revision?: number): Promise<Project> {
  const res = await apiFetch(`/api/hub/${encodeURIComponent(id)}${revision ? `?v=${revision}` : ''}`);
  if (!res.ok) throw await errorOf(res, "That game couldn't be opened.");
  const text = await new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).text();
  const data = JSON.parse(text) as unknown;
  if (!isProject(data)) throw new Error("That game couldn't be opened.");
  // (Games shared before had their notes taken out altogether: none is the same as empty.)
  const game = migrateProject({ ...data, remixOf: id, notes: typeof data.notes === 'string' ? data.notes : '' });
  // Its build stands for the game as it arrives: nothing is built again just for opening it.
  if (game.compiled && (game.compiled.code.length || game.compiled.page)) game.compiled = { ...game.compiled, inputHash: inputHash(game) };
  return game;
}

const SHARED = 'amble:shared';

/** The games this browser shared: hub id → its key (to update or remove it) and the project it came from. */
export interface MyShare {
  key: string;
  projectId: string;
  title: string;
  unconfirmed?: boolean;
}

export function myShares(): Record<string, MyShare> {
  try {
    const v = JSON.parse(localStorage.getItem(SHARED) ?? '{}') as Record<string, MyShare>;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function saveShares(all: Record<string, MyShare>): void {
  localStorage.setItem(SHARED, JSON.stringify(all));
  window.dispatchEvent(new Event('amble-visibility'));
  window.dispatchEvent(new Event('amble-shares'));
}

/** This project's game in the hub, if this browser shared it. */
export function shareOf(projectId: string): { id: string; share: MyShare } | null {
  const hit = Object.entries(myShares()).find(([, s]) => s.projectId === projectId);
  return hit ? { id: hit[0], share: hit[1] } : null;
}

export interface ShareDetails {
  title: string;
  author: string;
  about: string;
  /** A JPEG of the stage, as a data URL. */
  thumb: string | null;
}

/** Shares the game (or updates the copy this browser shared before). Returns its hub id. */
export async function shareToHub(project: Project, details: ShareDetails, update?: string): Promise<string> {
  if (!project.compiled || (!project.compiled.page && !project.compiled.code.length) ||
      project.compiled.inputHash !== inputHash(project) || compileNeedsRequest(project)) {
    throw new Error('Finish building this game before sharing it.');
  }
  const mine = update ? myShares()[update] : undefined;
  if (update && !mine) throw new Error('That game is private now. Reopen Share to publish again.');
  if (mine && mine.projectId !== project.id) throw new Error('A remix must be shared as a new game.');
  // Publishing without durable management keys would strand a public copy.
  try {
    localStorage.setItem('amble:storage-check', '1');
    localStorage.removeItem('amble:storage-check');
  } catch { throw new Error('Enable browser storage before sharing a game.'); }
  const form = new FormData();
  // The remixable source includes the idea. Private notes and the questionnaire stay here.
  // It goes by the name typed when sharing. Its build is stamped as the build of exactly this copy, so that
  // opening it finds nothing to build again (a copy that "needed building" was built and saved as a new game
  // of the opener's, every time it was opened).
  const shared: Project = { ...project, title: details.title, notes: '' };
  delete shared.asked;
  if (shared.compiled) shared.compiled = { ...shared.compiled, inputHash: inputHash(shared) };
  const gz = await new Response(new Blob([JSON.stringify(shared)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  form.append('project', gz, 'game.amble.gz');
  if (details.thumb) form.append('thumb', await (await fetch(details.thumb)).blob(), 'thumb.jpg');
  form.append('title', details.title);
  form.append('author', details.author);
  form.append('about', details.about);
  // Persist the removal capability BEFORE uploading. Losing the response (closing
  // the tab or a connection loss) must not strand a public game without its key.
  let reserved = '';
  const headers: Record<string, string> = { 'x-amble-hub': '1' };
  if (mine) headers['x-amble-key'] = mine.key;
  else {
    const key = crypto.randomUUID();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('share:' + key));
    reserved = Array.from(new Uint8Array(digest).slice(0, 8), x => x.toString(16).padStart(2, '0')).join('');
    headers['x-amble-create'] = key;
    saveShares({ ...myShares(), [reserved]: { key, projectId: project.id, title: details.title, unconfirmed: true } });
  }
  let res = await apiFetch(mine ? `/api/hub/${encodeURIComponent(update!)}` : '/api/hub', {
    method: mine ? 'PUT' : 'POST',
    headers,
    body: form,
  });
  // The first request may have failed before the index was written, or
  // succeeded but lost its reply. Only retry creation on a confirmed miss.
  // The original creation key makes both attempts refer to the same game.
  if (res.status === 404 && mine?.unconfirmed && update) {
    reserved = update;
    res = await apiFetch('/api/hub', {
      method: 'POST', headers: { 'x-amble-hub': '1', 'x-amble-create': mine.key }, body: form,
    });
  }
  if (reserved && res.status !== 409 && res.status >= 400 && res.status < 500) {
    const shares = myShares();
    delete shares[reserved];
    saveShares(shares);
  }
  if (!res.ok) throw await errorOf(res, res.status === 503 || res.status === 404 ? "This site doesn't have a hub yet." : "The game couldn't be shared. Try again in a moment.");
  const body = (await res.json()) as { id: string; key?: string };
  changedAt = Date.now();
  const all = myShares();
  if (reserved) delete all[reserved];
  all[body.id] = { key: body.key ?? mine?.key ?? headers['x-amble-create'], projectId: project.id, title: details.title };
  saveShares(all);
  return body.id;
}

export async function removeFromHub(id: string): Promise<void> {
  const mine = myShares()[id];
  if (!mine) throw new Error('Only the browser that shared this game can remove it.');
  const res = await apiFetch(`/api/hub/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'x-amble-hub': '1', 'x-amble-key': mine.key } });
  if (!res.ok) throw await errorOf(res, "The game couldn't be removed.");
  changedAt = Date.now();
  const all = myShares();
  delete all[id];
  saveShares(all);
}

/** A name for this browser that says nothing about who uses it: reports are counted by it (a class shares one address). */
function browserId(): string {
  const KEY = 'amble:who';
  try {
    let id = localStorage.getItem(KEY);
    if (!id) localStorage.setItem(KEY, (id = crypto.randomUUID()));
    return id;
  } catch {
    return '';
  }
}

const REPORTED = 'amble:reported';

/** The games this browser reported: they stay off its list, whatever others decide. */
function reported(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(REPORTED) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function reportHub(id: string): Promise<void> {
  const res = await apiFetch(`/api/hub/${encodeURIComponent(id)}/report`, { method: 'POST', headers: { 'x-amble-hub': '1', 'x-amble-who': browserId() } });
  if (!res.ok) throw await errorOf(res, "The report didn't go through.");
  try {
    localStorage.setItem(REPORTED, JSON.stringify([...new Set([...reported(), id])].slice(-200)));
  } catch {
    /* it is off the list for this visit at least */
  }
}

const LIKED = 'amble:liked';

/** The games this browser liked (hub ids, and "demo-<id>" for Amble's own). */
export function myLikes(): Record<string, true> {
  try {
    const all = JSON.parse(localStorage.getItem(LIKED) ?? '{}') as Record<string, true>;
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}

/**
 * Likes a game, or takes the like back. The hub is told first, and this browser remembers the like
 * only once the hub has counted it (returns the game's count now). When the hub couldn't be told,
 * or turned it down, returns null and nothing is remembered: the like is as it was.
 */
export async function likeGame(id: string, on: boolean): Promise<number | null> {
  try {
    const res = await apiFetch(`/api/hub/like/${encodeURIComponent(id)}`, { method: on ? 'POST' : 'DELETE', headers: { 'x-amble-hub': '1' } });
    if (!res.ok) return null;
    const body = (await res.json()) as { likes?: number };
    // A site without a hub may answer with a page instead of a count: that isn't a like either.
    if (typeof body?.likes !== 'number') return null;
    changedAt = Date.now();
    const mine = myLikes();
    if (on) mine[id] = true;
    else delete mine[id];
    try {
      localStorage.setItem(LIKED, JSON.stringify(mine));
    } catch {
      /* private mode: the like lasts until the page closes */
    }
    return body.likes;
  } catch {
    return null;
  }
}

/** Shares a game's link the way the device does (its share sheet), or copies it. Says which happened. */
export async function shareLink(id: string, title: string): Promise<'shared' | 'copied' | 'failed' | 'cancelled'> {
  const url = playLink(id);
  // The share sheet is for phones and tablets: on a computer, a copied link is what people expect.
  if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title, url });
      return 'shared';
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(url)) ? 'copied' : 'failed';
}

export const thumbUrl = (id: string, revision?: number) => `/api/hub/${encodeURIComponent(id)}/thumb${revision ? `?v=${revision}` : ''}`;

/** The link that opens a hub game (or a demo: "demo-<id>") in Amble and plays it. */
export function playLink(id: string): string {
  return `${window.location.origin}${window.location.pathname}#play/${encodeURIComponent(id)}`;
}

/** What a page address asks to open: a hub game or a demo. */
export function linkTarget(hash: string): { kind: 'hub' | 'demo'; id: string } | null {
  const m = /^#play\/([\w-]{1,64})$/.exec(hash);
  if (!m) return null;
  return m[1].startsWith('demo-') ? { kind: 'demo', id: m[1].slice(5) } : { kind: 'hub', id: m[1] };
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A picture for a game whose stage can't be pictured: its name on Amble's purple card. */
export function titleCard(title: string): string | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 360;
    const g = canvas.getContext('2d');
    if (!g) return null;
    const grad = g.createLinearGradient(0, 0, 480, 360);
    grad.addColorStop(0, 'hsl(250, 55%, 40%)');
    grad.addColorStop(1, 'hsl(300, 50%, 48%)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 480, 360);
    g.fillStyle = 'white';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 40px "Trebuchet MS", "Helvetica Neue", Arial, sans-serif';
    // Wrap the name onto up to three lines.
    const lines: string[] = [];
    let current = '';
    for (const word of (title || 'My game').split(/\s+/)) {
      const next = current ? `${current} ${word}` : word;
      if (g.measureText(next).width > 400 && current) {
        lines.push(current);
        current = word;
      } else current = next;
    }
    if (current) lines.push(current);
    const shown = lines.slice(0, 3);
    shown.forEach((l, i) => g.fillText(l, 240, 180 + (i - (shown.length - 1) / 2) * 48, 440));
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  }
}

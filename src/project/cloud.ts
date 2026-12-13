import { apiFetch } from '../telemetry';
import { isProject } from './persistence';
import { migrateProject } from './migrate';
import type { GameInfo } from './myGames';

type Card = GameInfo & { thumb?: string };
type Index = { owner: string; games: Card[] };
export class GameConflict extends Error {
  constructor() { super('Another tab changed or deleted this project. Save a separate copy to keep your edits.'); }
}
export class CloudError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const staticSite = typeof location !== 'undefined' && location.hostname === 'aboufama.github.io';
let owner = '';
let epoch = 0;
let opening: Promise<Card[]> | undefined;
// Only reads or successful writes advance the revision known by this editor.
// Refreshing a list while another tab edits a game must never authorize overwriting it.
const revisions = new Map<string, string>();
export const pictures = new Map<string, string>();
export const revisionOf = (id: string) => revisions.get(id);
export function accept(id: string, revision?: string) {
  if (revision) revisions.set(id, revision);
  else revisions.delete(id);
}
export function resetLibrary() {
  epoch++;
  owner = '';
  opening = undefined;
  revisions.clear();
  pictures.clear();
}
async function request(op: string, id = '', body?: unknown, version = '', expected = revisionOf(id), token?: string) {
  if (staticSite) throw new Error('Open the live Amble site to save online.');
  const params = new URLSearchParams({ action: 'library', op });
  if (id) params.set('id', id);
  if (version) params.set('version', version);
  const session = epoch;
  const headers = new Headers({ 'x-amble-account': '1', 'x-amble-revision': expected ?? 'new' });
  if (owner) headers.set('x-amble-library', owner);
  if (token) headers.set('x-amble-write', token);
  const file = body ? await new Response(new Blob([JSON.stringify(body)]).stream().pipeThrough(new CompressionStream('gzip'))).blob() : undefined;
  async function post(body?: Blob) {
    const res = await apiFetch('/api/account?' + params, {
      method: 'POST', headers, body, cache: 'no-store', signal: AbortSignal.timeout(30_000),
    });
    if (session !== epoch) throw new CloudError(401, 'Your account changed.');
    if (res.status === 409) throw new GameConflict();
    if (!res.ok) throw new CloudError(res.status, (await res.json().catch(() => null))?.error || 'Could not reach your projects.');
    return res;
  }
  // Keep ordinary saves to a single request. Larger projects use private
  // encrypted staging slots, with one final revision check for the whole edit.
  const chunk = 4_000_000;
  if (!file || file.size <= chunk) return post(file);
  if (file.size > 8 * chunk || !token) throw new CloudError(413, 'Project too large for an online save.');
  const upload = async () => {
    const last = Math.ceil(file.size / chunk) - 1;
    params.set('op', 'part');
    for (let i = 0; i < last; i++) {
      params.set('part', String(i));
      await post(file.slice(i * chunk, (i + 1) * chunk));
    }
    params.set('op', op);
    params.set('part', String(last));
    return post(file.slice(last * chunk));
  };
  return navigator.locks ? navigator.locks.request('amble-large-save', upload) : upload();
}
async function fetchIndex() {
  const session = epoch;
  const { games, owner: identity } = await (await request('list')).json() as Index;
  if (session !== epoch || !identity || !Array.isArray(games)) throw new Error('Library unavailable.');
  owner = identity;
  pictures.clear();
  for (const g of games) if (g.thumb) pictures.set(g.id, g.thumb);
  return games;
}
export async function index() {
  if (staticSite) return [];
  if (owner) return fetchIndex();
  // Serialize first use in two new tabs so they share one guest cookie.
  return opening ??= (navigator.locks ? navigator.locks.request('amble-library', fetchIndex) : fetchIndex())
    .finally(() => { opening = undefined; });
}
export async function cloud(op: string, id: string, body?: unknown, version?: string, expected?: string, token?: string) {
  if (!owner) await index();
  return request(op, id, body, version, expected, token);
}
export async function readGame(id: string, version?: string) {
  try {
    const res = await cloud('read', id, undefined, version);
    const p = await new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).json();
    const revision = res.headers.get('x-amble-revision');
    if (!revision || !isProject(p) || p.id !== id) throw new Error('Invalid saved project.');
    if (!version) accept(id, revision);
    return migrateProject(p);
  } catch (e) {
    if (e instanceof CloudError && e.status === 404) return null;
    throw e;
  }
}

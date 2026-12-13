import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { StaleError, type HubStore } from '../api/hub.js';
import { boundedBytes } from './observability.js';
import { WindowLimit } from './windowLimit.js';

// An encrypted per-owner catalog is the commit point. A staged snapshot has no
// readers until the catalog CAS succeeds. No mutable path comes from the client.
type Snapshot = { key: string; digest: string };
type Version = { id: string; words: string; aim?: string; trace?: string; at: number; thumb?: string; file: Snapshot };
type Entry = {
  id: string; title: string; createdAt: number; updatedAt: number; playable: boolean;
  revision: string; file: Snapshot; thumb?: string; versions: Version[]; at?: string;
};
type Codec = (scope: string, bytes: Uint8Array) => Buffer;
const type = 'application/octet-stream';
const requests = new WindowLimit(60_000);
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('base64url');
const card = (g: Entry) => ({ id: g.id, title: g.title, playable: g.playable, createdAt: g.createdAt, updatedAt: g.updatedAt, revision: g.revision, thumb: g.thumb });
const version = (v: Version) => ({ id: v.id, words: v.words, aim: v.aim, trace: v.trace, at: v.at, thumb: v.thumb, blobs: [] });
const files = (g?: Entry) => g ? [g.file, ...g.versions.map(v => v.file)] : [];
const image = (s: unknown) => typeof s === 'string' && s.length < 90_000 && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(s) ? s : undefined;
const text = (s: unknown, n: number) => typeof s === 'string' ? s.slice(0, n) : '';

export async function library(req: Request, store: HubStore, dir: string, headers: Headers, seal: Codec, unseal: Codec) {
  const params = new URL(req.url).searchParams;
  const op = params.get('op');
  const owner = hash(dir);
  const reply = (data: unknown, status = 200) => Response.json(data, { headers, status });
  const fail = (status: number, error: string) => reply({ error }, status);
  const expected = req.headers.get('x-amble-library');
  if (expected !== owner && (op !== 'list' || expected)) return fail(401, 'Your session changed. Reconnect to the same account to save.');
  if (requests.exceeded(owner, 240, Date.now())) return fail(429, 'Please retry in a minute.');
  const path = dir + 'catalog';
  const id = params.get('id') || '';
  const rev = req.headers.get('x-amble-revision') || '';
  const token = req.headers.get('x-amble-write') || '';
  const vid = params.get('version') || '';
  if (op !== 'list' && !/^[\w-]{1,100}$/.test(id)) return fail(400, 'Invalid project id.');
  const upload = op === 'save' || op === 'version';
  // Fixed slots bound abandoned uploads. Bind each part to its owner, edit
  // and position so a simultaneous transfer can never splice two projects.
  const part = Number(params.get('part') || 0);
  const slot = (i: number) => dir + 'pending/' + i;
  const context = (i: number) => slot(i) + '/' + id + '/' + token;
  if ((upload || op === 'part') && (!/^[\w-]{10,64}$/.test(token) || !Number.isInteger(part) || part < 0 || part > 7)) {
    return fail(400, 'Invalid upload.');
  }
  let data;
  if (upload || op === 'picture' || op === 'part') {
    let bytes = await boundedBytes(req, op === 'picture' ? 100_000 : 4_000_000);
    if (!bytes) return fail(413, 'Project too large.');
    if (op === 'part') {
      if (part > 6 || !bytes.length) return fail(400, 'Invalid part.');
      await store.write(slot(part), seal(context(part), bytes), type);
      return reply(null);
    }
    if (upload && part) {
      const keys = Array.from({ length: part }, (_, i) => slot(i));
      const chunks = await Promise.all(keys.map(async (key, i) => {
        const v = await store.read(key);
        if (!v) throw new Error('Incomplete upload');
        return unseal(context(i), v.body);
      }));
      bytes = Buffer.concat([...chunks, bytes]);
      await store.remove(keys).catch(() => undefined);
    }
    try {
      data = JSON.parse(gunzipSync(bytes, { maxOutputLength: 60_000_000 }).toString());
    } catch { return fail(400, 'Invalid project data.'); }
    if (!data || typeof data !== 'object') return fail(400, 'Invalid data.');
  }
  const game = data?.game;
  if (upload && (game?.id !== id || game.format !== 'amble' ||
      !['2d','3d'].includes(game.mode) || typeof game.title !== 'string' || !game.stage || !Array.isArray(game.sprites))) {
    return fail(400, 'Invalid project.');
  }
  const payload = upload ? Buffer.from(JSON.stringify(game)) : undefined;
  const digest = payload && hash(payload);
  let staged: Snapshot | undefined;
  const clean = async (keys: string[]) => {
    if (keys.length) await store.remove([...new Set(keys)].map(k => dir + k)).catch(() => undefined);
  };
  for (let attempt = 0; attempt < 6; attempt++) {
    const record = await store.read(path);
    const all: Entry[] = record ? JSON.parse(gunzipSync(unseal(path, record.body), { maxOutputLength: 32_000_000 }).toString()) : [];
    if (op === 'list') return reply({ owner, games: all.map(card) });
    let g = all.find(item => item.id === id);
    if (op === 'history') return reply({ versions: g?.versions.map(version) ?? [], at: g?.at ?? null });
    if (op === 'read') {
      const file = vid ? g?.versions.find(v => v.id === vid)?.file : g?.file;
      if (!g || !file) return fail(404, 'Project unavailable.');
      const key = dir + file.key;
      const saved = await store.read(key);
      if (!saved) return fail(503, 'Project temporarily unavailable.');
      headers.set('content-type', 'application/gzip');
      headers.set('x-amble-revision', g.revision);
      return new Response(new Blob([new Uint8Array(unseal(key, saved.body))]).stream(), { headers });
    }
    // A lost acknowledgement can safely replay the identical request.
    if (op === 'save' && g?.revision === token && g.file.digest === digest) return reply(card(g));
    if ((g?.revision ?? 'new') !== rev) {
      if (staged) await clean([staged.key]);
      return fail(409, 'This project changed in another tab.');
    }
    const old = files(g);
    let result: unknown = null;
    if (upload && payload && digest) {
      if (!g && op !== 'save') return fail(409, 'Cannot add this version.');
      if (!g && all.length >= 200) return fail(413, 'Library full.');
      if (op === 'version' && g?.versions[0]?.file.digest === digest) return reply(version(g.versions[0]));
      let file = old.find(f => f.digest === digest) ?? staged;
      if (!file) {
        file = staged = { key: randomUUID(), digest };
        const name = dir + file.key;
        await store.write(name, seal(name, gzipSync(payload, { level: 2 })), type, 'new');
      }
      const now = Date.now();
      if (op === 'save') {
        const entry: Entry = {
          createdAt: now, versions: [], ...g, id, revision: token, updatedAt: now, file,
          title: game.title.trim().slice(0, 120) || 'Untitled game', playable: !!(game.compiled?.page || game.compiled?.code?.length),
        };
        if (g) all.splice(all.indexOf(g), 1);
        all.unshift(entry);
        g = entry;
        result = card(entry);
      } else if (g) {
        const v: Version = { id: randomUUID(), at: now, file, words: text(data.words, 4096) || 'A change',
          aim: text(data.aim, 120) || undefined, trace: text(data.trace, 128) || undefined, thumb: image(data.thumb) };
        g.versions.unshift(v);
        g.versions.length = Math.min(40, g.versions.length);
        delete g.at;
        result = version(v);
      }
    } else if (!g) return fail(404, 'Project unavailable.');
    else if (op === 'delete') {
      all.splice(all.indexOf(g), 1);
      g = undefined;
    } else if (op === 'picture' && image(data.thumb)) {
      const target = vid ? g.versions.find(v => v.id === vid) : g;
      if (!target) return fail(404, 'Version unavailable.');
      target.thumb = data.thumb;
    } else if (op === 'at' && (!vid || g.versions.some(v => v.id === vid))) g.at = vid || undefined;
    else return fail(400, 'Invalid library request.');
    const json = Buffer.from(JSON.stringify(all));
    if (json.length > 31_000_000) {
      if (staged) await clean([staged.key]);
      return fail(413, 'Library full.');
    }
    try {
      await store.write(path, seal(path, gzipSync(json, { level: 1 })), type, record?.etag ?? 'new');
    } catch (error) {
      // On an ambiguous failure the commit may have landed. Never delete its file.
      if (!(error instanceof StaleError)) throw error;
      continue;
    }
    const live = new Set(files(g).map(f => f.key));
    await clean([...old, ...(staged ? [staged] : [])].map(f => f.key).filter(k => !live.has(k)));
    return reply(result);
  }
  if (staged) await clean([staged.key]);
  return fail(503, 'Library busy. Try again.');
}

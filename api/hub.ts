import { observe, boundedBytes, emit, identifiers } from '../server/observability.js';
import { WindowLimit } from '../server/windowLimit.js';
/**
 * The hub: games people share, for everyone to open, play and remix.
 *
 *   GET    /api/hub                 the shared games, newest first ({ projects: HubEntry[] })
 *   POST   /api/hub                 share a game (multipart: project = the .amble file gzipped,
 *                                   thumb = a JPEG of its stage, title, author, about); answers
 *                                   { id, key }: the key lets this browser update or remove it
 *   GET    /api/hub/<id>            the game (gzipped .amble)
 *   GET    /api/hub/<id>/thumb      its picture
 *   PUT    /api/hub/<id>            update it (same form as sharing; header x-amble-key)
 *   DELETE /api/hub/<id>            remove it (header x-amble-key, or the hub's admin key)
 *   POST   /api/hub/<id>/report     someone says it shouldn't be here: three reports hide it
 *
 * On Vercel the files live in Vercel Blob (BLOB_READ_WRITE_TOKEN, set by connecting a Blob store
 * to the project); on your computer, in the `.hub` folder. Without either there is no hub, and
 * GET /api/hub says so (503).
 *
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

/** What the hub lists for each game. */
export interface HubEntry {
  id: string;
  title: string;
  /** A nickname, or "". */
  author: string;
  /** Always "": the hub no longer publishes this line. */
  about: string;
  createdAt: number;
  updatedAt: number;
}

/** What the index keeps besides (never sent to the page). */
interface IndexEntry extends HubEntry {
  keyHash: string;
  reports: string[];
  hidden: boolean;
}

interface HubIndex {
  projects: IndexEntry[];
  /** Likes per game: a hub game's id, or "demo-<id>" for one of Amble's own. */
  likes?: Record<string, number>;
}

/** Where the hub keeps its files. */
export interface HubStore {
  read(name: string): Promise<{ body: Uint8Array; etag: string } | null>;
  /**
   * With `ifMatch`, writes only if the file is still that version (else throws a StaleError); with
   * `ifMatch` "new", only if there is no such file yet. Answers with the file's new version when the store says.
   */
  write(name: string, body: Uint8Array, contentType: string, ifMatch?: string): Promise<string | void>;
  remove(names: string[]): Promise<void>;
}

export class StaleError extends Error {}
class MissingVersionError extends Error {}
/** `ifMatch` for a file that must not be there yet. */
const NEW = 'new';

export interface HubOptions {
  store: HubStore | null;
  /** A public site: shares only from its own page, and a limit per visitor. */
  hosted: boolean;
  /** Largest gzipped game, in bytes (Vercel takes request bodies up to 4.5 MB). */
  maxProjectBytes: number;
  maxThumbBytes: number;
  /** Shares per visitor (by IP) per hour, and as many reports (counted on their own), hosted mode; 0 turns it off. */
  shareLimit: number;
  /** Likes and un-likes per visitor per hour, hosted mode; 0 or missing turns it off. */
  likeLimit?: number;
  /** AMBLE_HUB_ADMIN_KEY: removes any game (to take down one that shouldn't be there). */
  adminKey: string;
  now?: () => number;
}

const INDEX = 'hub/index.json';
const projectFile = (id: string) => `hub/projects/${id}.amble.gz`;
const thumbFile = (id: string) => `hub/thumbs/${id}.jpg`;
const REPORTS_TO_HIDE = 3;
const MAX_LISTED = 300;

/** The hub's files in Vercel Blob. */
export function blobStore(token: string, access: 'public' | 'private' = 'public'): HubStore {
  const blob = () => import('@vercel/blob');
  return {
    async read(name) {
      const { get } = await blob();
      // A compressed GET can return a weak ETag that never matches Blob's
      // conditional PUT. Read the stored representation, including on retries.
      const r = await get(name, { access, token, useCache: false, headers: { 'Accept-Encoding': 'identity' } }).catch((err: Error) => {
        if (err?.name === 'BlobNotFoundError') return null;
        throw err;
      });
      if (!r) return null;
      if (r.statusCode !== 200) throw new Error('Unexpected Blob read status');
      if (!r.blob.etag || r.blob.etag.startsWith('W/')) {
        await r.stream.cancel();
        throw new MissingVersionError();
      }
      return { body: new Uint8Array(await new Response(r.stream).arrayBuffer()), etag: r.blob.etag };
    },
    async write(name, body, contentType, ifMatch) {
      const { put, BlobPreconditionFailedError } = await blob();
      const fresh = ifMatch === NEW;
      try {
        const made = await put(name, Buffer.from(body), { access, token, contentType, addRandomSuffix: false, allowOverwrite: !fresh, cacheControlMaxAge: 60, ...(ifMatch && !fresh ? { ifMatch } : {}) });
        return made.etag;
      } catch (err) {
        if (err instanceof BlobPreconditionFailedError) throw new StaleError(name);
        // (A file that must be new and is there already: someone else made it first.)
        if (fresh && /already exists/i.test(String((err as Error)?.message))) throw new StaleError(name);
        throw err;
      }
    },
    async remove(names) {
      const { del } = await blob();
      await del(names, { token }).catch(() => undefined);
    },
  };
}

/** The hub's files in a folder (the dev server on your computer). */
export function folderStore(dir: string): HubStore {
  const file = (name: string) => path.join(dir, ...name.split('/'));
  const tag = (body: Uint8Array) => createHash('sha1').update(body).digest('hex');
  return {
    async read(name) {
      try {
        const body = new Uint8Array(await readFile(file(name)));
        return { body, etag: tag(body) };
      } catch {
        return null;
      }
    },
    async write(name, body, _type, ifMatch) {
      if (ifMatch) {
        const now = await this.read(name);
        if (now && now.etag !== ifMatch) throw new StaleError(name);
      }
      await mkdir(path.dirname(file(name)), { recursive: true });
      await writeFile(file(name), body);
      return tag(body);
    },
    async remove(names) {
      await Promise.all(names.map((n) => rm(file(n), { force: true })));
    },
  };
}

/** A store that keeps everything in memory (tests). */
export function memoryStore(): HubStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  let version = 0;
  const tags = new Map<string, string>();
  return {
    files,
    async read(name) {
      const body = files.get(name);
      return body ? { body, etag: tags.get(name)! } : null;
    },
    async write(name, body, _type, ifMatch) {
      if (ifMatch && files.has(name) && tags.get(name) !== ifMatch) throw new StaleError(name);
      files.set(name, body);
      tags.set(name, `v${++version}`);
      return tags.get(name);
    },
    async remove(names) {
      for (const n of names) files.delete(n);
    },
  };
}

/** Hub options from the environment: Vercel Blob when BLOB_READ_WRITE_TOKEN is set, else a folder when `folder` is given (the dev server), else no hub. */
export function hubOptions(env: Record<string, string | undefined>, hosted: boolean, folder?: string): HubOptions {
  const token = (env.BLOB_READ_WRITE_TOKEN ?? '').trim();
  const access = env.AMBLE_HUB_ACCESS === 'private' ? 'private' : 'public';
  return {
    store: token ? blobStore(token, access) : folder ? folderStore(folder) : null,
    hosted,
    maxProjectBytes: 4_000_000,
    maxThumbBytes: 200_000,
    // A whole classroom can be behind one IP: 40 children who each share a game and update it a few
    // times in the hour (an update counts as a share), and like each other's.
    shareLimit: hosted ? 240 : 0,
    likeLimit: hosted ? 2400 : 0,
    adminKey: (env.AMBLE_HUB_ADMIN_KEY ?? '').trim(),
  };
}

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
}

const fail = (status: number, message: string) => json(status, { error: { message } });

/** The request came from the site's own page (same origin, from a browser). */
function isOwnPage(request: Request): boolean {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== host) return false;
    } catch {
      return false;
    }
  }
  return Boolean(site || origin);
}

const visitorOf = (request: Request) => (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown';
const hits = new WindowLimit(3_600_000);

/** Too many of this kind from this visitor in this hour-long window? Shares, likes and reports are each counted on their own. */
function limited(request: Request, opts: HubOptions, kind: 'share' | 'like' | 'report' = 'share'): boolean {
  const max = kind === 'like' ? (opts.likeLimit ?? 0) : opts.shareLimit;
  if (max <= 0) return false;
  const who = `${kind === 'share' ? '' : `${kind}:`}${visitorOf(request)}`;
  const now = (opts.now ?? Date.now)();
  return hits.exceeded(who, max, now);
}

/** For tests: forget who shared what when. */
export function resetHubLimits(): void {
  hits.clear();
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const newId = () => randomBytes(6).toString('base64url').replace(/[-_]/g, 'x').slice(0, 8);

/** One line of plain text: no control characters, trimmed, at most `max` characters. */
function line(v: FormDataEntryValue | null, max: number): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

async function readIndex(store: HubStore): Promise<{ index: HubIndex; etag?: string }> {
  const r = await store.read(INDEX);
  if (!r) return { index: { projects: [] } };
  // (An index that is there but can't be read is an error, never an empty hub: the next write would replace every game with none.)
  const index = JSON.parse(new TextDecoder().decode(r.body)) as HubIndex;
  if (!index || !Array.isArray(index.projects)) throw new Error("the hub's list can't be read");
  return { index, etag: r.etag };
}

// Only share pending reads. A completed request must never serve yesterday's
// visibility decision, and writers must never mutate another reader's snapshot.
const pending = new WeakMap<HubStore, Map<string, Promise<unknown>>>();
function sharedRead<T>(store: HubStore, name: string, read: () => Promise<T>): Promise<T> {
  let reads = pending.get(store);
  if (!reads) pending.set(store, (reads = new Map()));
  const current = reads.get(name);
  if (current) return current as Promise<T>;
  const result = read().finally(() => {
    if (reads.get(name) === result) reads.delete(name);
  });
  reads.set(name, result);
  return result;
}

async function publicList(store: HubStore) {
  const { index } = await sharedRead(store, INDEX, () => readIndex(store));
  const projects = index.projects.filter(p => !p.hidden).slice(0, MAX_LISTED).map(listed);
  const shown = new Set(projects.map(p => p.id));
  const likes = Object.fromEntries(Object.entries(index.likes ?? {}).filter(([k, n]) => n > 0 && (k.startsWith('demo-') || shown.has(k))));
  return JSON.stringify({ projects, likes });
}

/**
 * The list as this server last wrote it, for a while after. Storage may hand back an older copy for
 * up to a minute after a write (its cache): read just then, the list would be a version behind, and
 * every write based on it refused. So this server's next change starts from its own last write.
 */
const lastWritten = new WeakMap<HubStore, { json: string; etag: string; at: number }>();
const TRUST_OWN_MS = 90_000;

/** The list as it is now, as far as this server can tell: its own last write if that is recent, else what storage holds. */
async function latestIndex(store: HubStore, now = Date.now()): Promise<{ index: HubIndex; etag?: string }> {
  const own = lastWritten.get(store);
  if (own && now - own.at < TRUST_OWN_MS) return { index: JSON.parse(own.json) as HubIndex, etag: own.etag };
  return readIndex(store);
}

/** Reads the index, changes it and writes it, again on a fresh copy if another server changed it meanwhile. */
async function writeIndex<T>(store: HubStore, change: (index: HubIndex) => T, signal: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const { index, etag } = await latestIndex(store);
    // A batch may have timed out during the read or a contention backoff.
    // Don't start another write after the caller has removed an unlisted project's files.
    signal.throwIfAborted();
    const out = change(index);
    const json = JSON.stringify(index);
    try {
      // (No list yet: it is made only if there is still none. A list that merely couldn't be found must never be replaced by a new, empty one.)
      const made = await store.write(INDEX, new TextEncoder().encode(json), 'application/json', etag ?? NEW);
      signal.throwIfAborted();
      pending.delete(store);
      if (typeof made === 'string') lastWritten.set(store, { json, etag: made, at: Date.now() });
      else lastWritten.delete(store);
      return out;
    } catch (err) {
      // (Whatever went wrong, this server's own copy is no longer to be trusted.)
      lastWritten.delete(store);
      if (!(err instanceof StaleError) || attempt >= 19) throw err;
      await new Promise((r) => setTimeout(r, 30 + Math.random() * (120 + attempt * 60)));
    }
  }
}

/** How long one batch of changes may take before those waiting on it are told it failed (storage that hangs would hold every later change behind it). */
const BATCH_MS = 12_000;

interface IndexJob {
  change: (index: HubIndex) => unknown;
  resolve: (out: unknown) => void;
  reject: (err: unknown) => void;
}
/** Changes waiting for a store's index while it is being written. */
const waiting = new WeakMap<HubStore, { jobs: IndexJob[]; writing: boolean }>();

/**
 * Changes the index. A class sharing and liking in the same seconds would each read the list, change
 * it and find it changed by someone else, over and over; so the changes that arrive on this server
 * while the list is being written wait for it, and then go in together, as one read and one write.
 * (Another server instance writing at the same moment is what writeIndex's fresh copy is for.)
 */
function updateIndex<T>(store: HubStore, change: (index: HubIndex) => T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let line = waiting.get(store);
    if (!line) waiting.set(store, (line = { jobs: [], writing: false }));
    line.jobs.push({ change, resolve: resolve as (out: unknown) => void, reject });
    if (line.writing) return;
    line.writing = true;
    const mine = line;
    void (async () => {
      while (mine.jobs.length) {
        const jobs = mine.jobs;
        mine.jobs = [];
        try {
          // (On a fresh copy every change is made again: the results of the last try are the ones that count.)
          let late: ReturnType<typeof setTimeout> | undefined;
          const timeout = new AbortController();
          const outs = await Promise.race([
            writeIndex(store, (index) =>
              jobs.map((job) => {
                try {
                  return { out: job.change(index) };
                } catch (err) {
                  return { err };
                }
              }),
              timeout.signal,
            ),
            new Promise<never>((_resolve, reject) => {
              late = setTimeout(() => {
                timeout.abort();
                reject(new Error('it took too long'));
              }, BATCH_MS);
            }),
          ]).finally(() => clearTimeout(late));
          jobs.forEach((job, i) => ('err' in outs[i] ? job.reject(outs[i].err) : job.resolve(outs[i].out)));
        } catch (err) {
          for (const job of jobs) job.reject(err);
        }
      }
      mine.writing = false;
    })();
  });
}

// Games shared before may still have an "about" line in the index: it isn't sent either.
const listed = (e: IndexEntry): HubEntry => ({ id: e.id, title: e.title, author: e.author, about: '', createdAt: e.createdAt, updatedAt: e.updatedAt });

/** What a title or a nickname can't have, since everyone sees them: a long number (a phone), an address, a link. */
const PERSONAL = /\d{5,}|@|https?:|www\./i;
/** Swear words and slurs. A short list on purpose: what gets past it, people report. */
const RUDE_WORDS = [
  'fuck', 'fucker', 'fucking', 'fucked', 'motherfucker', 'shit', 'shitty', 'bullshit', 'bitch', 'ass', 'arse', 'asshole', 'arsehole', 'bastard', 'cunt',
  'dick', 'dickhead', 'cock', 'prick', 'piss', 'pussy', 'slut', 'whore', 'wank', 'wanker', 'twat', 'bollocks', 'crap', 'damn',
  'nigger', 'nigga', 'faggot', 'fag', 'retard', 'retarded', 'spic', 'chink', 'kike', 'dyke', 'tranny', 'paki', 'gook', 'wetback',
];
/** Whole words only (and their plurals), in any case: "class" and "Scunthorpe" are fine. */
const RUDE = new RegExp(`(?<![a-z])(?:${RUDE_WORDS.join('|')})(?:e?s)?(?![a-z])`, 'i');
/** Words that are never part of an innocent one: found anywhere, however they are joined to others ("fuckface", "bullshit"). */
const RUDE_ANYWHERE = /fuck|shit|bitch|nigg|faggot|porn|whore|slut|dumbass|jackass|badass|asshat/i;
/** More whole words children's titles don't need. */
const MORE_RUDE = /(?<![a-z])(?:sex|sexy|rape|rapist|nazi|hitler|kys|kill ?yourself|suicide|nude|nudes|boob|boobs|penis|vagina)(?![a-z])/i;
/** A web address without its "www" ("bit.ly/x", "site.com"), or a handle to be found by ("snap: name", "insta name"). */
const ADDRESS = /[a-z0-9]\.(?:com|net|org|io|ly|gg|tv|me|co|uk|app|xyz)(?![a-z])|(?<![a-z])(?:snap|snapchat|insta|instagram|tiktok|discord|whatsapp|telegram)(?![a-z])/i;
/**
 * A name as a filter should read it: look-alike letters made plain (full-width, accents), invisible
 * characters gone, the digits and signs that stand in for letters turned back ("sh1t", "@ss"), and
 * letters spaced or dotted apart joined up ("f u c k", "f.u.c.k").
 */
function plain(s: string): string {
  const t = s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '')
    .toLowerCase();
  const leet = t.replace(/[1!|]/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/0/g, 'o').replace(/5|\$/g, 's').replace(/7/g, 't').replace(/@/g, 'a');
  // Single letters set apart ("f u c k"): joined, so the word shows.
  return leet.replace(/(?<![a-z])([a-z])(?:[\s._*-]+(?=[a-z](?![a-z])))/g, '$1');
}
/** Seven digits or more in all, however they are spaced ("555 1234"): a phone number. */
const manyDigits = (s: string) => (s.match(/\d/g) ?? []).length >= 7;
const unfit = (s: string) => {
  const p = plain(s);
  return PERSONAL.test(s) || manyDigits(s) || ADDRESS.test(s) || RUDE.test(s) || RUDE.test(p) || RUDE_ANYWHERE.test(p) || MORE_RUDE.test(p);
};

/** Reads and checks a shared game: a gzipped .amble file. */
async function readForm(request: Request, opts: HubOptions): Promise<{ project: Uint8Array; thumb: Uint8Array | null; title: string; author: string; about: string } | Response> {
  let form: FormData;
  try {
    const bytes = await boundedBytes(request, opts.maxProjectBytes + opts.maxThumbBytes + 64_000);
    if (!bytes) return fail(413, 'This upload is too big to share.');
    form = await new Response(bytes, { headers: { 'content-type': request.headers.get('content-type') ?? '' } }).formData();
  } catch {
    return fail(400, 'Send the game as a form.');
  }
  const file = form.get('project');
  if (!file || typeof file === 'string') return fail(400, 'The game is missing.');
  if (file.size > opts.maxProjectBytes) return fail(413, 'This game is too big to share (its pictures and sounds take up too much room).');
  const project = new Uint8Array(await file.arrayBuffer());
  let parsed: { format?: unknown; stage?: unknown; sprites?: unknown; title?: unknown };
  try {
    parsed = JSON.parse(new TextDecoder().decode(gunzipSync(project, { maxOutputLength: 60_000_000 })));
  } catch {
    return fail(400, "That isn't an Amble game.");
  }
  if (!parsed || parsed.format !== 'amble' || !parsed.stage || !Array.isArray(parsed.sprites)) return fail(400, "That isn't an Amble game.");
  const t = form.get('thumb');
  let thumb: Uint8Array | null = null;
  if (t && typeof t !== 'string' && t.size > 0) {
    if (t.size > opts.maxThumbBytes) return fail(413, 'The picture is too big.');
    thumb = new Uint8Array(await t.arrayBuffer());
    if (thumb[0] !== 0xff || thumb[1] !== 0xd8) return fail(400, 'The picture must be a JPEG.');
  }
  const title = line(form.get('title'), 60) || line(typeof parsed.title === 'string' ? parsed.title : null, 60) || 'Untitled game';
  const author = line(form.get('author'), 24);
  if (unfit(title) || unfit(author)) return fail(400, 'Take out numbers, links and rude words.');
  // The form's "about" line is no longer kept (pages loaded before this still send it).
  return { project, thumb, title, author, about: '' };
}

async function share(request: Request, opts: HubOptions, store: HubStore): Promise<Response> {
  const form = await readForm(request, opts);
  if (form instanceof Response) return form;
  const proposed = request.headers.get('x-amble-create');
  if (proposed && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(proposed)) return fail(400, 'Invalid creation key.');
  const key = proposed || randomBytes(18).toString('base64url');
  const id = proposed ? hash('share:' + key).slice(0, 16) : newId();
  try {
    await store.write(projectFile(id), form.project, 'application/gzip', NEW);
  } catch (err) {
    if (err instanceof StaleError) return fail(409, 'That share already exists.');
    throw err;
  }
  const now = (opts.now ?? Date.now)();
  try {
    if (form.thumb) await store.write(thumbFile(id), form.thumb, 'image/jpeg');
    await updateIndex(store, (index) => {
      index.projects.unshift({ id, title: form.title, author: form.author, about: form.about, createdAt: now, updatedAt: now, keyHash: hash(key), reports: [], hidden: false });
    });
  } catch (err) {
    // It isn't listed: its files don't stay behind.
    await store.remove([projectFile(id), thumbFile(id)]).catch(() => undefined);
    throw err;
  }
  return json(201, { id, key });
}

async function update(request: Request, id: string, opts: HubOptions, store: HubStore): Promise<Response> {
  const key = request.headers.get('x-amble-key') ?? '';
  const { index } = await latestIndex(store);
  const entry = index.projects.find((p) => p.id === id);
  if (!entry) return fail(404, 'That game is no longer in the hub.');
  if (!key || hash(key) !== entry.keyHash) return fail(403, 'Only the browser that shared this game can change it.');
  const form = await readForm(request, opts);
  if (form instanceof Response) return form;
  await store.write(projectFile(id), form.project, 'application/gzip');
  if (form.thumb) await store.write(thumbFile(id), form.thumb, 'image/jpeg');
  const now = (opts.now ?? Date.now)();
  await updateIndex(store, (ix) => {
    const e = ix.projects.find((p) => p.id === id);
    // (The nickname box starts empty every time, so the last child's name is never shown: left empty, the name it has stays.)
    if (e) Object.assign(e, { title: form.title, author: form.author || e.author, about: form.about, updatedAt: now });
  });
  return json(200, { id });
}

async function remove(request: Request, id: string, opts: HubOptions, store: HubStore): Promise<Response> {
  const key = request.headers.get('x-amble-key') ?? '';
  const admin = Boolean(opts.adminKey) && request.headers.get('x-amble-admin') === opts.adminKey;
  // Another instance may have just created the game.
  const { index } = await readIndex(store);
  const entry = index.projects.find((p) => p.id === id);
  if (!entry) return json(200, { removed: false });
  if (!admin && (!key || hash(key) !== entry.keyHash)) return fail(403, 'Only the browser that shared this game can remove it.');
  await updateIndex(store, (ix) => {
    ix.projects = ix.projects.filter((p) => p.id !== id);
    if (ix.likes) delete ix.likes[id];
  });
  await store.remove([projectFile(id), thumbFile(id)]);
  return json(200, { removed: true });
}

async function report(request: Request, id: string, opts: HubOptions, store: HubStore): Promise<Response> {
  // Who reports: a browser at an address. (By address alone, a whole class behind one school address was a single
  // reporter, and could never hide anything.) How many reports an address may send in an hour is limited above.
  const browser = (request.headers.get('x-amble-who') ?? '').replace(/[^\w-]/g, '').slice(0, 64);
  const who = hash(`report:${visitorOf(request)}:${browser}`).slice(0, 16);
  const hidden = await updateIndex(store, (ix) => {
    const e = ix.projects.find((p) => p.id === id);
    if (!e) return false;
    if (e.hidden) return true;
    if (!e.reports.includes(who)) e.reports.push(who);
    if (e.reports.length >= REPORTS_TO_HIDE) e.hidden = true;
    return e.hidden;
  });
  return json(200, { hidden });
}

/** What can be liked: a hub game (its id) or one of Amble's own demos ("demo-<id>"). */
const LIKEABLE = /^(?:[A-Za-z0-9]{6,16}|demo-[a-z0-9-]{1,40})$/;
/** At most this many demos keep a count (their ids aren't in the index to check against). */
const MAX_DEMO_LIKES = 64;

/** One more like for a game, or one fewer. Answers with its count now. */
async function like(target: string, by: 1 | -1, store: HubStore): Promise<Response> {
  const count = await updateIndex(store, (ix) => {
    const likes = (ix.likes ??= {});
    const demo = target.startsWith('demo-');
    if (!demo && !ix.projects.some((p) => p.id === target && !p.hidden)) return null;
    if (demo && !(target in likes) && Object.keys(likes).filter((k) => k.startsWith('demo-')).length >= MAX_DEMO_LIKES) return null;
    const next = Math.max(0, (likes[target] ?? 0) + by);
    if (next) likes[target] = next;
    else delete likes[target];
    return next;
  });
  if (count === null) return fail(404, 'That game is no longer in the hub.');
  return json(200, { likes: count });
}

/** The part of the address after /api/hub ("", "<id>", "<id>/thumb", "<id>/report"), or null if it isn't the hub's. */
export function hubPath(request: Request): string | null {
  const url = new URL(request.url);
  const q = url.searchParams.get('path');
  if (q !== null && url.pathname.replace(/\/+$/, '') === '/api/hub') return q.replace(/^\/+|\/+$/g, '');
  const m = /^\/api\/hub(?:\/(.*))?$/.exec(url.pathname);
  return m ? (m[1] ?? '').replace(/\/+$/, '') : null;
}

export async function handleHubApi(request: Request, opts: HubOptions, requestId?: string): Promise<Response> {
  const route = hubPath(request);
  if (route === null) return fail(404, 'Not found.');
  const store = opts.store;
  if (!store) return json(503, { error: { message: "This site doesn't have a hub yet." } }, { 'x-amble-gallery': 'disabled' });
  const [id, part, ...rest] = route ? route.split('/') : [];
  // "like/<game>": a like (POST) or taking it back (DELETE).
  const liking = id === 'like' && part !== undefined && !rest.length && LIKEABLE.test(part);
  if (!liking && (rest.length || (id !== undefined && !/^[A-Za-z0-9]{6,16}$/.test(id)))) return fail(404, 'Not found.');
  const method = request.method;
  const writes = method !== 'GET' && method !== 'HEAD';
  // Writes come from the site's own page: a header another site can't send without asking first, and (hosted) the page's own origin.
  // The admin (taking a game down with curl) has the hub's admin key instead of a page.
  const admin = Boolean(opts.adminKey) && request.headers.get('x-amble-admin') === opts.adminKey;
  if (writes && (request.headers.get('x-amble-hub') !== '1' || (opts.hosted && !isOwnPage(request) && !admin))) return fail(403, 'Not allowed.');
  try {
    if (liking) {
      if (method !== 'POST' && method !== 'DELETE') return fail(405, 'Use POST or DELETE.');
      if (limited(request, opts, 'like')) return fail(429, 'Lots of likes from here in the last hour. Try again later.');
      return await like(part!, method === 'POST' ? 1 : -1, store);
    }
    if (!id) {
      if (method === 'GET') {
        // A different function instance can have published or removed a game since our last write.
        // The write retry cache is private to one instance. Public reads use the shared index.
        const body = await sharedRead(store, 'list', () => publicList(store));
        return new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
      }
      if (method === 'POST') {
        if (limited(request, opts)) return fail(429, 'Lots of games shared from here in the last hour. Try again later.');
        return await share(request, opts, store);
      }
      return fail(405, 'Use GET or POST.');
    }
    if (part === 'thumb' && method === 'GET') {
      const { index } = await sharedRead(store, INDEX, () => readIndex(store));
      if (!index.projects.some((p) => p.id === id && !p.hidden)) return fail(404, 'No picture.');
      const r = await sharedRead(store, thumbFile(id), () => store.read(thumbFile(id)));
      if (!r) return fail(404, 'No picture.');
      return new Response(Buffer.from(r.body), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } });
    }
    if (part === 'report' && method === 'POST') {
      if (limited(request, opts, 'report')) return fail(429, 'Lots of reports from here in the last hour. Try again later.');
      return await report(request, id, opts, store);
    }
    if (part) return fail(404, 'Not found.');
    if (method === 'GET') {
      const { index } = await sharedRead(store, INDEX, () => readIndex(store));
      if (!index.projects.some((p) => p.id === id && !p.hidden)) return fail(404, 'That game is no longer in the hub.');
      const r = await sharedRead(store, projectFile(id), () => store.read(projectFile(id)));
      if (!r) return fail(404, 'That game is no longer in the hub.');
      return new Response(Buffer.from(r.body), { headers: { 'content-type': 'application/gzip', 'cache-control': 'no-store' } });
    }
    if (method === 'PUT') {
      if (limited(request, opts)) return fail(429, 'Lots of games shared from here in the last hour. Try again later.');
      return await update(request, id, opts, store);
    }
    if (method === 'DELETE') return await remove(request, id, opts, store);
    return fail(405, 'Use GET, PUT or DELETE.');
  } catch (err) {
    const reason = err instanceof StaleError ? 'write-conflict' : err instanceof MissingVersionError ? 'bad-version'
      : err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'storage';
    if (requestId) emit({ amble: 'hub-failure', requestId, reason, ...identifiers(request) });
    return fail(502, 'The gallery could not save the change. Please try again.');
  }
}

// The Vercel function (Web standard `fetch` export, Node.js runtime). One store for the instance's
// whole life, so the requests it serves at the same time share one line for the index (updateIndex).
let hostedHub: HubOptions | undefined;
export default {
  fetch(request: Request): Promise<Response> {
    const route = hubPath(request);
    const operation = route === null ? 'unknown' : !route ? 'gallery' : route.startsWith('like/') ? 'like'
      : route.endsWith('/thumb') ? 'thumbnail' : route.endsWith('/report') ? 'report' : 'game';
    return observe(request, 'hub', operation, id => handleHubApi(request, (hostedHub ??= hubOptions(process.env, true)), id));
  },
};

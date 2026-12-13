import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaleError, handleHubApi, hubPath, memoryStore, resetHubLimits, type HubOptions } from '../api/hub.ts';

const SITE = 'https://amble.example';
const game = (title = 'Slime Towers') => gzipSync(JSON.stringify({ format: 'amble', version: 1, id: 'p1', title, mode: '2d', stage: {}, sprites: [], compiled: null }));
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function options(over: Partial<HubOptions> = {}) {
  const store = memoryStore();
  const opts: HubOptions = { store, hosted: true, maxProjectBytes: 4_000_000, maxThumbBytes: 200_000, shareLimit: 12, adminKey: 'admin-secret', ...over };
  return { store, opts };
}

function form(fields: Record<string, string | Uint8Array>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string') f.append(k, v);
    else f.append(k, new Blob([v as Uint8Array<ArrayBuffer>]), k);
  }
  return f;
}

/** A request from the site's own page. */
const own = (route: string, init: RequestInit = {}) => new Request(`${SITE}/api/hub${route}`, { ...init, headers: { origin: SITE, 'sec-fetch-site': 'same-origin', 'x-amble-hub': '1', 'x-forwarded-for': '1.2.3.4', ...(init.headers as Record<string, string>) } });

beforeEach(() => resetHubLimits());

describe('the hub', () => {
  it('shares a game, lists it, and hands it and its picture back', async () => {
    const { store, opts } = options();
    const res = await handleHubApi(own('', { method: 'POST', body: form({ project: game(), thumb: JPEG, title: '  Slime\nTowers ', author: 'Andre', about: 'Place towers, stop slimes' }) }), opts);
    expect(res.status).toBe(201);
    const { id, key } = await res.json();
    expect(id).toMatch(/^[A-Za-z0-9]{8}$/);
    expect(key.length).toBeGreaterThan(16);

    const list = await (await handleHubApi(new Request(`${SITE}/api/hub`), opts)).json();
    // The "about" line is taken (older pages send it) and not kept.
    expect(list.projects).toEqual([expect.objectContaining({ id, title: 'Slime Towers', author: 'Andre', about: '' })]);
    expect(new TextDecoder().decode(store.files.get('hub/index.json'))).not.toContain('Place towers');
    // The key's hash stays on the server.
    expect(JSON.stringify(list)).not.toMatch(/keyHash|reports/);

    const got = await handleHubApi(new Request(`${SITE}/api/hub/${id}`), opts);
    expect(got.headers.get('content-type')).toBe('application/gzip');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(new Uint8Array(game()));
    const thumb = await handleHubApi(new Request(`${SITE}/api/hub/${id}/thumb`), opts);
    expect(new Uint8Array(await thumb.arrayBuffer())).toEqual(JPEG);
  });

  it('reads other instances’ shares and removals even after a recent local write', async () => {
    const { store, opts } = options();
    const other = { ...opts, store: { ...store } };
    const publish = (owner: HubOptions, title: string) =>
      handleHubApi(own('', { method: 'POST', body: form({ project: game(title), title }) }), owner);
    await publish(opts, 'Sun');
    const { id, key } = await (await publish(other, 'Moon')).json();
    const listing = await handleHubApi(own('?after=42'), opts);
    expect(listing.headers.get('cache-control')).toBe('no-store');
    expect((await listing.json()).projects).toHaveLength(2);
    expect((await handleHubApi(own('/' + id), opts)).status).toBe(200);
    await handleHubApi(own('/' + id, { method: 'DELETE', headers: { 'x-amble-key': key } }), other);
    expect((await (await handleHubApi(own(''), opts)).json()).projects).toHaveLength(1);
  });

  it('lets only the browser that shared a game change or remove it (or the admin)', async () => {
    const { opts } = options();
    const { id, key } = await (await handleHubApi(own('', { method: 'POST', body: form({ project: game() }) }), opts)).json();
    const put = (k: string, title: string) => handleHubApi(own(`/${id}`, { method: 'PUT', headers: { 'x-amble-key': k }, body: form({ project: game(title), title }) }), opts);
    expect((await put('wrong', 'Mine now')).status).toBe(403);
    expect((await put(key, 'Slime Towers 2')).status).toBe(200);
    const list = await (await handleHubApi(new Request(`${SITE}/api/hub`), opts)).json();
    expect(list.projects[0].title).toBe('Slime Towers 2');

    expect((await handleHubApi(own(`/${id}`, { method: 'DELETE', headers: { 'x-amble-key': 'wrong' } }), opts)).status).toBe(403);
    expect((await handleHubApi(own(`/${id}`, { method: 'DELETE', headers: { 'x-amble-key': key } }), opts)).status).toBe(200);
    expect((await (await handleHubApi(new Request(`${SITE}/api/hub`), opts)).json()).projects).toEqual([]);
    expect((await handleHubApi(new Request(`${SITE}/api/hub/${id}`), opts)).status).toBe(404);

    const other = await (await handleHubApi(own('', { method: 'POST', body: form({ project: game() }) }), opts)).json();
    // The admin takes one down from outside the page (curl): no origin, just the header and the key.
    const curl = new Request(`${SITE}/api/hub/${other.id}`, { method: 'DELETE', headers: { 'x-amble-hub': '1', 'x-amble-admin': 'admin-secret' } });
    expect((await handleHubApi(curl, opts)).status).toBe(200);
    expect((await (await handleHubApi(new Request(`${SITE}/api/hub`), opts)).json()).projects).toEqual([]);
  });

  it('hides a game three people report', async () => {
    const { opts } = options();
    const { id } = await (await handleHubApi(own('', { method: 'POST', body: form({ project: game() }) }), opts)).json();
    const report = (ip: string) => handleHubApi(own(`/${id}/report`, { method: 'POST', headers: { 'x-forwarded-for': ip } }), opts).then((r) => r.json());
    expect(await report('9.9.9.1')).toEqual({ hidden: false });
    expect(await report('9.9.9.1')).toEqual({ hidden: false }); // the same person twice counts once
    expect(await report('9.9.9.2')).toEqual({ hidden: false });
    expect(await report('9.9.9.3')).toEqual({ hidden: true });
    expect((await (await handleHubApi(new Request(`${SITE}/api/hub`), opts)).json()).projects).toEqual([]);
    expect((await handleHubApi(new Request(`${SITE}/api/hub/${id}`), opts)).status).toBe(404);
  });

  it("turns down what isn't a game, a picture that isn't a JPEG, other sites, and too many shares", async () => {
    const { opts } = options();
    const post = (body: FormData, headers: Record<string, string> = {}) => handleHubApi(own('', { method: 'POST', body, headers }), opts);
    expect((await post(form({ project: gzipSync('{"format":"other"}') }))).status).toBe(400);
    expect((await post(form({ project: new TextEncoder().encode('not gzip') }))).status).toBe(400);
    expect((await post(form({ project: game(), thumb: new Uint8Array([1, 2, 3]) }))).status).toBe(400);
    resetHubLimits();
    opts.shareLimit = 2;
    const elsewhere = new Request(`${SITE}/api/hub`, { method: 'POST', body: form({ project: game() }), headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } });
    expect((await handleHubApi(elsewhere, opts)).status).toBe(403);
    // A form posted without the page's header (another site's form) is turned down too.
    const noHeader = new Request(`${SITE}/api/hub`, { method: 'POST', body: form({ project: game() }), headers: { origin: SITE, 'sec-fetch-site': 'same-origin' } });
    expect((await handleHubApi(noHeader, { ...opts, hosted: false })).status).toBe(403);
    expect((await post(form({ project: game() }))).status).toBe(201);
    expect((await post(form({ project: game() }))).status).toBe(201);
    expect((await post(form({ project: game() }))).status).toBe(429);
    expect((await handleHubApi(own('', { method: 'POST', body: form({ project: game() }) }), { ...options({ maxProjectBytes: 10 }).opts })).status).toBe(413);
  });

  it('turns down a title or a nickname with a long number, an address, a link or a rude word', async () => {
    const { opts } = options({ shareLimit: 0 });
    const post = (fields: Record<string, string>, title?: string) => handleHubApi(own('', { method: 'POST', body: form({ project: game(title), ...fields }) }), opts);
    const turnedDown = async (fields: Record<string, string>, title?: string) => {
      const res = await post(fields, title);
      expect(res.status, JSON.stringify(fields)).toBe(400);
      expect((await res.json()).error.message).toBe('Take out numbers, links and rude words.');
    };
    await turnedDown({ title: 'Call me 5551234567' });
    await turnedDown({ author: '07700 900123' });
    await turnedDown({ author: 'sam@school.org' });
    await turnedDown({ title: 'More at https://games.example' });
    await turnedDown({ title: 'WWW.games.example' });
    await turnedDown({ title: 'My SHIT game' });
    await turnedDown({ title: 'Slime Towers', author: 'xX_Bitches_Xx' });
    // The game's own name, when the form gives none.
    await turnedDown({}, 'Damn slimes');
    // Whole words only, and short numbers are fine.
    expect((await post({ title: 'Grass Assassin 2026', author: 'Scunthorpe Class 4' })).status).toBe(201);
    expect((await post({ title: 'Slime Towers', author: '' })).status).toBe(201);

    // Changing a shared game is checked the same way.
    const { id, key } = await (await post({ title: 'Slime Towers' })).json();
    const put = await handleHubApi(own(`/${id}`, { method: 'PUT', headers: { 'x-amble-key': key }, body: form({ project: game(), title: 'Slime Towers', author: 'sam@school.org' }) }), opts);
    expect(put.status).toBe(400);
  });

  it('no longer sends the "about" line of a game shared before', async () => {
    const { store, opts } = options();
    const { id } = await (await handleHubApi(own('', { method: 'POST', body: form({ project: game() }) }), opts)).json();
    const index = JSON.parse(new TextDecoder().decode(store.files.get('hub/index.json')));
    index.projects[0].about = 'I am Sam from Hill Road School';
    await store.write('hub/index.json', new TextEncoder().encode(JSON.stringify(index)), 'application/json');
    const list = await (await handleHubApi(new Request(`${SITE}/api/hub`), opts)).json();
    expect(list.projects).toEqual([expect.objectContaining({ id, about: '' })]);
  });

  it('counts reports apart from shares, each up to the share limit', async () => {
    const { opts } = options({ shareLimit: 2 });
    const share = () => handleHubApi(own('', { method: 'POST', body: form({ project: game() }) }), opts);
    const { id } = await (await share()).json();
    expect((await share()).status).toBe(201);
    expect((await share()).status).toBe(429);
    // The same visitor can still report, as often as they could share.
    const report = () => handleHubApi(own(`/${id}/report`, { method: 'POST' }), opts);
    expect((await report()).status).toBe(200);
    expect((await report()).status).toBe(200);
    expect((await report()).status).toBe(429);
  });

  it('counts likes for a shared game and for a demo, and takes one back', async () => {
    const { opts } = options({ likeLimit: 3 });
    const res = await handleHubApi(own('', { method: 'POST', body: form({ project: game(), title: 'Slime Towers', author: '', about: '' }) }), opts);
    const { id } = await res.json();
    const like = (target: string, method = 'POST', ip = '1.2.3.4') => handleHubApi(own(`/like/${target}`, { method, headers: { 'x-forwarded-for': ip } }), opts);
    expect(await (await like(id)).json()).toEqual({ likes: 1 });
    expect(await (await like(id, 'POST', '5.6.7.8')).json()).toEqual({ likes: 2 });
    expect(await (await like('demo-disco-rex')).json()).toEqual({ likes: 1 });
    expect(await (await like(id, 'DELETE')).json()).toEqual({ likes: 1 });
    const list = await (await handleHubApi(new Request(`${SITE}/api/hub`), opts)).json();
    expect(list.likes).toEqual({ [id]: 1, 'demo-disco-rex': 1 });
    // Never below none; not for a game that isn't there; not from another site; not without end.
    expect(await (await like('demo-sky-whale', 'DELETE', '9.9.9.9')).json()).toEqual({ likes: 0 });
    expect((await like('nosuchgame', 'POST', '9.9.9.9')).status).toBe(404);
    expect((await handleHubApi(new Request(`${SITE}/api/hub/like/${id}`, { method: 'POST', headers: { origin: 'https://evil.example', 'x-amble-hub': '1' } }), opts)).status).toBe(403);
    expect((await like(id)).status).toBe(429);
  });

  it('takes a class of 40 sharing and liking in the same second, in a few writes of the list', async () => {
    const { store, opts } = options({ shareLimit: 240, likeLimit: 2400 });
    // Storage that takes a moment, as real storage does, and counts how often the list is written.
    const wait = () => new Promise((r) => setTimeout(r, 3));
    let listWrites = 0;
    const slow: typeof store = {
      ...store,
      read: async (name) => (await wait(), store.read(name)),
      write: async (name, body, type, ifMatch) => {
        await wait();
        if (name === 'hub/index.json') listWrites++;
        return store.write(name, body, type, ifMatch);
      },
    };
    const o = { ...opts, store: slow };
    const first = await (await handleHubApi(own('', { method: 'POST', body: form({ project: game(), title: 'Slime Towers' }) }), o)).json();
    listWrites = 0;
    const shares = Array.from({ length: 40 }, (_, i) => handleHubApi(own('', { method: 'POST', body: form({ project: game(`Game ${'abcdefghij'[i % 10]}${'abcd'[Math.floor(i / 10)]}`) }) }), o));
    const likes = Array.from({ length: 40 }, () => handleHubApi(own(`/like/${first.id}`, { method: 'POST' }), o));
    const answers = await Promise.all([...shares, ...likes]);
    expect(answers.map((r) => r.status).filter((st) => st !== 201 && st !== 200)).toEqual([]);
    const list = await (await handleHubApi(new Request(`${SITE}/api/hub`), o)).json();
    expect(list.projects).toHaveLength(41);
    expect(list.likes[first.id]).toBe(40);
    // 80 changes, each of which used to be a read and a write of its own (and again whenever two crossed).
    expect(listWrites).toBeLessThan(12);
  });

  it('reads names the way a child would write around a filter', async () => {
    const { opts } = options({ shareLimit: 100 });
    const post = (title: string, author = '') => handleHubApi(own('', { method: 'POST', body: form({ project: game(), title, author }) }), opts);
    for (const title of ['fuckface run', 'sh1t storm', 'f u c k', 'f.u.c.k', 'B\u200bitch quest', 'ｆｕｃｋ', 'call 555 123 4567', 'bit.ly/abc', 'snap: coolkid', 'kill yourself', 'sexy dance']) {
      expect([title, (await post(title)).status]).toEqual([title, 400]);
    }
    for (const title of ['Grass Assassin 2026', 'Class 4 Space Race', 'Essex Grape Escape', 'Peacock Cockpit', 'Level 3 Boss', 'Dr. Dog saves 100 cats']) {
      expect([title, (await post(title, 'Scunthorpe Class 4')).status]).toEqual([title, 201]);
    }
  });

  it('counts reports by browser, so a class behind one address can hide a game', async () => {
    const { opts } = options();
    const { id } = await (await handleHubApi(own('', { method: 'POST', body: form({ project: game() }) }), opts)).json();
    const report = (who: string) => handleHubApi(own(`/${id}/report`, { method: 'POST', headers: { 'x-amble-who': who } }), opts);
    expect(await (await report('browser-a')).json()).toEqual({ hidden: false });
    // The same browser again counts once.
    expect(await (await report('browser-a')).json()).toEqual({ hidden: false });
    expect(await (await report('browser-b')).json()).toEqual({ hidden: false });
    expect(await (await report('browser-c')).json()).toEqual({ hidden: true });
  });

  it('never replaces a list it could not find with a new one', async () => {
    const { store, opts } = options();
    await handleHubApi(own('', { method: 'POST', body: form({ project: game(), title: 'First' }) }), opts);
    // Storage that says "no list" although there is one (a read that failed, a stale answer), from a server that has not written yet.
    let conflict!: () => void;
    const started = new Promise<void>(resolve => { conflict = resolve; });
    const blind: typeof store = { ...store, read: async (name) => (name === 'hub/index.json' ? null : store.read(name)), write: async (name, body, type, ifMatch) => {
      if (ifMatch === 'new' && store.files.has(name)) { conflict(); throw new StaleError(name); }
      return store.write(name, body, type, ifMatch === 'new' ? undefined : ifMatch);
    } };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const result = handleHubApi(own('', { method: 'POST', body: form({ project: game(), title: 'Second' }) }), { ...opts, store: blind });
      await started;
      await vi.advanceTimersByTimeAsync(12_001);
      expect((await result).status).toBe(502);
    } finally { vi.useRealTimers(); }
    const list = await (await handleHubApi(new Request(`${SITE}/api/hub`), opts)).json();
    expect(list.projects.map((p: { title: string }) => p.title)).toEqual(['First']);
  });

  it('does not start a late index write after a timed out share was cleaned up', async () => {
    const { store, opts } = options();
    let resume!: () => void;
    const original = store.read;
    const slow = new Promise<void>(resolve => { resume = resolve; });
    let reading!: () => void;
    const started = new Promise<void>(resolve => { reading = resolve; });
    store.read = async name => {
      if (name === 'hub/index.json') { reading(); await slow; }
      return original(name);
    };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const result = handleHubApi(own('', { method: 'POST', body: form({ project: game() }) }), opts);
      await started;
      await vi.advanceTimersByTimeAsync(12_001);
      expect((await result).status).toBe(502);
      resume();
      await vi.advanceTimersByTimeAsync(1);
      expect(store.files.size).toBe(0);
    } finally { resume(); vi.useRealTimers(); }
  });

  it('says when the site has no hub', async () => {
    const res = await handleHubApi(new Request(`${SITE}/api/hub`), { ...options().opts, store: null });
    expect(res.status).toBe(503);
  });

  it("reads its route from the address or Vercel's rewrite", () => {
    expect(hubPath(new Request(`${SITE}/api/hub`))).toBe('');
    expect(hubPath(new Request(`${SITE}/api/hub/abc12345/thumb`))).toBe('abc12345/thumb');
    expect(hubPath(new Request(`${SITE}/api/hub?path=abc12345`))).toBe('abc12345');
    expect(hubPath(new Request(`${SITE}/api/other`))).toBeNull();
  });
});

it('a creator can remove a publication even if its upload response was lost', async () => {
  const { opts } = options();
  const key = crypto.randomUUID();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('share:' + key));
  const id = Buffer.from(digest).toString('hex').slice(0,16);
  const send = () => handleHubApi(own('', { method: 'POST', headers: { 'x-amble-create': key }, body: form({ project: game() }) }), opts);
  expect((await send()).status).toBe(201);
  expect((await send()).status).toBe(409);
  expect((await handleHubApi(own('/' + id),opts)).status).toBe(200);
  expect((await handleHubApi(own('/' + id, { method: 'DELETE', headers: { 'x-amble-key': key } }),opts)).status).toBe(200);
  expect((await handleHubApi(own('/' + id),opts)).status).toBe(404);
});

it('uses the strong version from an identity read for conditional writes and never strips a weak validator', async () => {
  const { blobStore } = await import('../api/hub.ts');
  const store = blobStore('vercel_blob_rw_abcdefghijklmnop_FAKE', 'private');
  const calls: string[] = [];
  let weakOnly = false;
  vi.doMock('@vercel/blob', () => ({
    get: async (_path: string, opts: { headers: HeadersInit }) => {
      const encoding = new Headers(opts.headers).get('accept-encoding') ?? 'default';
      calls.push(encoding);
      return { statusCode: 200, stream: new Response('{"projects":[]}').body,
        blob: { etag: encoding === 'identity' && !weakOnly ? '"v7"' : 'W/"v7"' } };
    },
  }));
  try {
    expect((await store.read('hub/index.json'))?.etag).toBe('"v7"');
    weakOnly = true;
    await expect(store.read('hub/index.json')).rejects.toThrow();
    expect(calls).toEqual(['identity', 'identity']);
  } finally { vi.doUnmock('@vercel/blob'); }
});

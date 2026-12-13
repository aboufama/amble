import { gzipSync, gunzipSync } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { handleAccount } from '../api/account.js';
import { memoryStore } from '../api/hub.js';

const site = 'https://amble.example';
function fixture() {
  const store = memoryStore();
  const opts = { store, secret: 'a private key for local tests only' };
  const call = (op: string, headers: Record<string, string> = {}, data?: object) =>
    handleAccount(new Request(site + '/api/account?action=library&op=' + op, {
      method: 'POST', headers: { origin: site, 'x-amble-account': '1', ...headers },
      body: data ? new Uint8Array(gzipSync(JSON.stringify(data))) : undefined,
    }), opts);
  const guest = async () => {
    const res = await call('list');
    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toContain('HttpOnly');
    const headers = { cookie: cookie.split(';')[0], 'x-amble-library': (await res.json()).owner };
    return {
      headers,
      run(op: string, id: string, revision = 'new', data?: object, token = randomUUID()) {
        return call(op + '&id=' + id, { ...headers, 'x-amble-revision': revision, 'x-amble-write': token }, data);
      },
    };
  };
  return { store, guest, call };
}
const body = (id = 'p1', title = 'Private racing game') => ({ game: {
  id, title, format: 'amble', mode: '2d', stage: {}, sprites: [], compiled: { code: [{}] },
} });
const read = async (r: Response) => JSON.parse(gunzipSync(new Uint8Array(await r.arrayBuffer())).toString());

it('keeps saves private, checks session continuity and supports guest reload without any browser files', async () => {
  const { guest, store, call } = fixture();
  const a = await guest(), b = await guest();
  expect((await call('save&id=p1', {}, body())).status).toBe(401);
  expect((await call('list', { origin: 'https://another.example' })).status).toBe(403);
  expect((await call('save&id=p1', { ...a.headers, cookie: b.headers.cookie }, body())).status).toBe(401);
  const saved = await a.run('save', 'p1', 'new', body());
  expect(saved.status).toBe(200);
  expect((await b.run('read', 'p1')).status).toBe(404);
  expect((await (await call('list', a.headers)).json()).games).toHaveLength(1);
  expect(await read(await a.run('read', 'p1'))).toEqual(body().game);
  expect([...store.files.keys()].every(k => k.startsWith('guests/v1/'))).toBe(true);
  for (const bytes of store.files.values()) expect(Buffer.from(bytes).toString()).not.toContain('Private racing game');
});

it('replays a lost acknowledgement, retains version history, and removes only unreferenced snapshots', async () => {
  const { guest, store } = fixture();
  const a = await guest();
  const rev = randomUUID();
  for (let i = 0; i < 2; i++) expect((await a.run('save', 'p1', 'new', body(), rev)).status).toBe(200);
  const v = await (await a.run('version', 'p1', rev, { ...body(), words: 'keep it' })).json();
  expect(store.files.size).toBe(2);
  const second = await (await a.run('save', 'p1', rev, body('p1', 'Edited'))).json();
  expect(store.files.size).toBe(3);
  expect(await read(await a.run('read', 'p1&version=' + v.id))).toEqual(body().game);
  expect((await a.run('save', 'p1', rev, body())).status).toBe(409);
  expect((await a.run('delete', 'p1', rev)).status).toBe(409);
  expect((await a.run('delete', 'p1', second.revision)).status).toBe(200);
  expect(store.files.size).toBe(1);
  expect((await a.run('save', 'p1', second.revision, body())).status).toBe(409);
});

it('serializes two different games while rejecting simultaneous writes to the same revision', async () => {
  const { guest, store } = fixture();
  const a = await guest();
  const both = await Promise.all(['p1','p2'].map(id => a.run('save', id, 'new', body(id))));
  expect(both.map(r => r.status)).toEqual([200, 200]);
  const rev = (await both[0].json()).revision;
  const race = await Promise.all(['one','two'].map(title => a.run('save', 'p1', rev, body('p1', title))));
  expect(race.map(r => r.status).sort()).toEqual([200, 409]);
  expect(store.files.size).toBe(3);
  expect((await read(await a.run('read', 'p2'))).id).toBe('p2');
});
